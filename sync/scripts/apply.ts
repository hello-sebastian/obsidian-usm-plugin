#!/usr/bin/env node
/**
 * `sync/scripts/apply.ts` — deterministic apply CLI (US2, FR-013).
 *
 *   node sync/scripts/apply.ts --plan <file> --confirm <plan-hash>
 *   node sync/scripts/apply.ts --baseline-only --manifest <path> --state <path>
 *   node sync/scripts/apply.ts --audit-only --record <file>
 *
 * Confirmed apply: hash-verifies the plan on disk, gates on --confirm,
 * refuses if the manifest changed since the plan was computed, applies
 * mechanical code-side ops (css-class-insert, manifest-entry-append), and
 * updates manifest syncStatus/lastSyncedAt + sync-state.json. NEVER writes
 * audit — the session does that via --audit-only (L2). The plan file's runId
 * is the idempotency anchor (E-24): a run already applied is refused.
 * Baseline-only: resets state to unknown/null + manifest to unknown, appends
 * one audit record (scope []). Audit-only: append-only evidence trail.
 * stdout is machine-readable JSON; logs go to stderr. exit 0 success /
 * 1 refusal (confirmation gate, fresh-baseline, already-applied, mechanical
 * op failure — never a half-apply) / 2 input error / 3 unexpected. `--help`.
 */
import { randomBytes } from 'node:crypto';
import { isAbsolute, sep } from 'node:path';
import {
	buildAuditRecord,
	buildBaselineState,
	buildState,
	setAppliedInManifest,
	setBaselineInManifest,
	type AuditDecision,
	type AuditOpType,
	type AuditRunDirection,
	type AuditOutcome,
} from '../domain/audit.ts';
import { isErr } from '../domain/errors.ts';
import { hashManifest, isSyncStatus, validateManifest, type Manifest, type ComponentEntry } from '../domain/manifest.ts';
import { computePlanHash, type EditPlan, type PlannedOp } from '../domain/plan.ts';
import { checkBaselineFresh, checkConfirmationGate, type EditOp } from '../domain/safety.ts';
import { checkStylesCss } from '../domain/tokens.ts';
import { emitJson, parseCliArgs } from '../lib/cli.ts';
import { listFiles, loadJsonFile, resolveRepoRoot, resolveRepoPath, readRawFile, readTextFile, writeRawFile, removeFile, saveJsonFile, appendAuditRecord } from '../lib/io.ts';
import type { SyncState } from '../domain/drift.ts';

const AUDIT_PATH = 'sync-audit.json';

function usage(): string {
	return [
		'usage: node sync/scripts/apply.ts --plan <file> --confirm <plan-hash>',
		'       node sync/scripts/apply.ts --baseline-only --manifest <path> --state <path>',
		'       node sync/scripts/apply.ts --audit-only --record <file>',
	].join('\n');
}

function runIdFor(now: string): string {
	const compact = now.replace(/[^0-9A-Za-z]/g, '').slice(0, 15);
	return `run-${compact}-${randomBytes(3).toString('hex')}`;
}

function failInput(detail: string, code: 'missing-input' | 'invalid-intent' = 'missing-input'): number {
	emitJson({ ok: false, error: { code, detail } });
	return 2;
}

function refusedOutput(runId: string, status: 'refused' | 'failed', refused: Array<{ opId: string; reason: string }>, extra: Record<string, unknown> = {}): never {
	emitJson({ version: '1', runId, status, operations: [], refused, stateFile: 'sync-state.json', ...extra });
	process.exit(1);
}

// ---------------------------------------------------------------------------
// Mechanical op application (narrow, deterministic — reviewable in one diff)
// ---------------------------------------------------------------------------

type MechanicalOp =
	| { kind: 'css-class-insert'; file: string; selector: string; declarations: string }
	| { kind: 'manifest-entry-append'; entry: Record<string, unknown> };

type CssAccum = Map<string, { raw: string; rules: string[] }>;

function refuseOp(reason: string): { ok: false; reason: string } {
	return { ok: false, reason };
}

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function validateMechanicalOp(op: EditOp, cwd: string): { ok: true; op: MechanicalOp } | { ok: false; reason: string } {
	const details = op.details;
	if (typeof details !== 'object' || details === null) return refuseOp('missing details');
	const kind = details.kind;
	if (kind === 'css-class-insert') {
		const file = details.file;
		const selector = details.selector;
		const declarations = details.declarations;
		if (typeof file !== 'string' || file === '' || isAbsolute(file) || /^[a-zA-Z]:/.test(file) || file.includes('..') || file.includes('\\')) return refuseOp('invalid file path (must be repo-relative .css)');
		if (!file.endsWith('.css')) return refuseOp('file must be a .css file');
		const abs = resolveRepoPath(cwd, file);
		if (abs === cwd || !abs.startsWith(cwd + sep)) return refuseOp('invalid file path (must stay inside the repo)');
		if (typeof selector !== 'string' || !/^\.[A-Za-z][\w-]*$/.test(selector)) return refuseOp('selector must be a single CSS class starting with "."');
		if (typeof declarations !== 'string' || declarations.trim() === '' || declarations.includes('{') || declarations.includes('}') || /[\n\r]/.test(declarations)) return refuseOp('declarations must be a single non-empty statement without braces');
		const rule = `${selector} {\n\t${declarations.trim()}\n}`;
		const violations = checkStylesCss(rule);
		if (violations.length > 0) return refuseOp(`token contract violation: ${violations.map((v) => v.detail).join('; ')}`);
		return { ok: true, op: { kind: 'css-class-insert', file, selector, declarations: declarations.trim() } };
	}
	if (kind === 'manifest-entry-append') {
		const entry = details.entry;
		if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return refuseOp('entry must be an object');
		const e = entry as Record<string, unknown>;
		if (typeof e.id !== 'string' || e.id === '' || /[^a-z0-9-]/.test(e.id)) return refuseOp('entry.id must be a non-empty slug (lowercase, digits, hyphens)');
		if (typeof e.name !== 'string' || e.name === '') return refuseOp('entry.name is required');
		if (e.figmaNodeId !== null && e.figmaNodeId !== undefined && typeof e.figmaNodeId !== 'string') return refuseOp('entry.figmaNodeId must be a string or null');
		if (!Array.isArray(e.codePaths) || e.codePaths.some((p) => typeof p !== 'string')) return refuseOp('entry.codePaths must be an array of strings');
		if (e.variantCoverage !== undefined && (typeof e.variantCoverage !== 'string' || !['full', 'partial', 'none'].includes(e.variantCoverage))) return refuseOp('entry.variantCoverage must be full|partial|none');
		if (e.variants !== undefined) {
			if (!Array.isArray(e.variants)) return refuseOp('entry.variants must be an array');
			for (const v of e.variants) {
				if (typeof v !== 'object' || v === null) return refuseOp('entry.variants[] must be an object');
				const vv = v as Record<string, unknown>;
				if (typeof vv.kind !== 'string' || typeof vv.axis !== 'string' || !Array.isArray(vv.values) || vv.values.some((x) => typeof x !== 'string')) return refuseOp('entry.variants[] must carry kind/axis/values (string[])');
			}
		}
		if (e.notes !== undefined && e.notes !== null && typeof e.notes !== 'string') return refuseOp('entry.notes must be a string or null');
		if (e.duplicates !== undefined) {
			if (!Array.isArray(e.duplicates)) return refuseOp('entry.duplicates must be an array');
			for (const d of e.duplicates) {
				if (typeof d !== 'object' || d === null) return refuseOp('entry.duplicates[] must be an object');
				const dd = d as Record<string, unknown>;
				if (typeof dd.nodeId !== 'string' || dd.nodeId === '') return refuseOp('entry.duplicates[].nodeId is required');
			}
		}
		return { ok: true, op: { kind: 'manifest-entry-append', entry: e } };
	}
	return refuseOp(`unsupported mechanical kind: ${typeof kind === 'string' ? kind : 'missing'}`);
}

function applyMechanicalOp(
	opVal: MechanicalOp,
	working: Manifest,
	cssWrites: CssAccum,
	cwd: string,
): { ok: true; working?: Manifest } | { ok: false; reason: string } {
	if (opVal.kind === 'css-class-insert') {
		const abs = resolveRepoPath(cwd, opVal.file);
		let acc = cssWrites.get(abs);
		if (!acc) {
			const text = readTextFile(abs);
			if (!text.ok) return { ok: false, reason: `cannot read ${opVal.file}` };
			acc = { raw: text.value, rules: [] };
			cssWrites.set(abs, acc);
		}
		const re = new RegExp(`^${escapeRegex(opVal.selector)}\\s*\\{`);
		const exists = acc.raw.split('\n').some((line) => re.test(line.trim())) || acc.rules.some((r) => re.test(r));
		if (exists) return { ok: false, reason: `selector "${opVal.selector}" already exists in ${opVal.file}` };
		acc.rules.push(`${opVal.selector} {\n\t${opVal.declarations}\n}\n`);
		return { ok: true };
	}
	// manifest-entry-append
	const entry = opVal.entry;
	const existing = working.components.find((c) => c.id === entry.id);
	if (existing) return { ok: false, reason: `already-applied: manifest entry "${String(entry.id)}" exists` };
	const newEntry: ComponentEntry = {
		id: entry.id as string,
		name: entry.name as string,
		figmaNodeId: (entry.figmaNodeId as string | null | undefined) ?? null,
		codePaths: entry.codePaths as readonly string[],
		variants: Array.isArray(entry.variants) ? (entry.variants as ComponentEntry['variants']) : [],
		variantCoverage: (entry.variantCoverage as ComponentEntry['variantCoverage'] | undefined) ?? 'none',
		syncStatus: 'unknown',
		lastSyncedAt: null,
		...(entry.notes !== undefined ? { notes: entry.notes as string | null } : {}),
		...(entry.duplicates !== undefined ? { duplicates: entry.duplicates as ComponentEntry['duplicates'] } : {}),
	};
	return { ok: true, working: { ...working, components: [...working.components, newEntry] } };
}

function validateSyncState(raw: unknown): raw is Record<string, unknown> & { manifestHash: string; components: Record<string, { lastSyncedAt: string | null; status: string }> } {
	if (typeof raw !== 'object' || raw === null) return false;
	const s = raw as Record<string, unknown>;
	if (s.version !== '1') return false;
	if (s.lastSyncRunId !== null && typeof s.lastSyncRunId !== 'string') return false;
	if (s.lastSyncAt !== null && typeof s.lastSyncAt !== 'string') return false;
	if (typeof s.manifestHash !== 'string') return false;
	if (typeof s.components !== 'object' || s.components === null || Array.isArray(s.components)) return false;
	for (const c of Object.values(s.components as Record<string, unknown>)) {
		if (typeof c !== 'object' || c === null) return false;
		const cc = c as Record<string, unknown>;
		if (cc.lastSyncedAt !== null && typeof cc.lastSyncedAt !== 'string') return false;
		if (!isSyncStatus(cc.status)) return false;
	}
	return true;
}

function emitFailed(runId: string, reason: string, rollbackFailures: string[] = []): void {
	const detail = rollbackFailures.length > 0 ? `${reason} — rollback failed: ${rollbackFailures.join('; ')}` : reason;
	emitJson({ version: '1', runId, status: 'failed', operations: [], refused: [{ opId: 'run', reason: detail }], stateFile: 'sync-state.json' });
}

// ---------------------------------------------------------------------------
// Confirmed apply
// ---------------------------------------------------------------------------

function runConfirmedApply(values: Record<string, string | undefined>, cwd: string): number {
	if (!values.plan) return failInput(usage());

	const planInput = loadJsonFile(values.plan);
	if (isErr(planInput)) return failInput(planInput.error.detail);
	const plan = planInput.value as EditPlan;
	if (typeof plan?.planHash !== 'string' || !Array.isArray(plan?.ops)) {
		return failInput(`invalid plan (missing planHash/ops): ${values.plan}`);
	}
	// Array.isArray narrows readonly PlannedOp[] to any[] — keep our own honest type.
	const planOps = plan.ops as readonly PlannedOp[];

	// Confirmation gate: re-hash the plan as it exists on disk and require the
	// --confirm flag to equal it (the anchor of the user's review, E-13).
	const rehashed = computePlanHash(plan);
	if (rehashed !== plan.planHash) {
		refusedOutput(plan.runId, 'refused', [{ opId: 'run', reason: 'plan hash mismatch — plan file was tampered or is malformed' }]);
	}
	const gate = checkConfirmationGate(values.confirm, rehashed);
	if (gate.refused) {
		refusedOutput(plan.runId, 'refused', [{ opId: 'run', reason: `confirmation-gate: ${gate.detail}` }]);
	}
	// A safety-refused (or undeclared) plan is unusable — nothing may be applied,
	// even if the hash matches.
	if (plan.safetyVerdict !== 'pass') {
		refusedOutput(plan.runId, 'refused', [{ opId: 'run', reason: 'safety-refused plan — the deterministic layer refused one or more ops; nothing may be applied' }]);
	}

	// Manifest freshness: the plan was built against this exact manifest.
	const manifestPath = resolveRepoPath(cwd, 'design-system.map.json');
	const manifestInput = loadJsonFile(manifestPath);
	if (isErr(manifestInput)) return failInput(manifestInput.error.detail);
	const existingFiles = listFiles(cwd);
	const mv = validateManifest(manifestInput.value, { repoRoot: cwd, existingFiles });
	if (!mv.ok || !mv.manifest) return failInput(`invalid manifest: ${mv.errors.map((e) => e.detail).join('; ')}`);
	const manifest = mv.manifest;

	const fresh = checkBaselineFresh(hashManifest(manifest), plan.manifestHash);
	if (fresh.refused) {
		refusedOutput(plan.runId, 'refused', [{ opId: 'run', reason: `fresh-baseline-required: ${fresh.detail}` }]);
	}

	// Prior state (missing → null; malformed or schema-incomplete → input error).
	const statePath = resolveRepoPath(cwd, 'sync-state.json');
	const stateInput = loadJsonFile(statePath);
	let priorState: SyncState | null = null;
	if (stateInput.ok) {
		if (!validateSyncState(stateInput.value)) {
			return failInput(`invalid sync-state (invalid version/runId/components): ${statePath}`);
		}
		priorState = stateInput.value as unknown as SyncState;
	} else if (stateInput.error.code !== 'missing-file') {
		return failInput(stateInput.error.detail);
	}

	// Idempotency (E-24): same run applied before → refuse, never a double-apply.
	if (priorState?.lastSyncRunId === plan.runId) {
		refusedOutput(plan.runId, 'refused', [{ opId: 'run', reason: `already-applied: runId "${plan.runId}" was applied before` }]);
	}

	// Apply mechanical ops (validated) — no writes until every op passes.
	let working: Manifest = manifest;
	const cssWrites: CssAccum = new Map();
	const refused: Array<{ opId: string; reason: string }> = [];
	const appliedOps: Array<{ opId: string }> = [];
	const scopeSet = new Set<string>();
	for (const op of planOps) {
		const type = (op as { type?: string }).type;
		if (type !== 'mechanical' && type !== 'manifest-update') continue; // judgment/figma-mutation/audit-only: session-side, never auto-applied
		const validated = validateMechanicalOp(op, cwd);
		if (!validated.ok) {
			refused.push({ opId: op.id, reason: validated.reason });
			continue;
		}
		// Mechanical ops must reference a component the manifest knows (or the
		// manifest-entry-append that creates it) — never a silent mis-scope.
		if (validated.op.kind === 'css-class-insert' && !working.components.some((c) => c.id === op.component)) {
			refused.push({ opId: op.id, reason: `component "${op.component}" is not in the manifest` });
			continue;
		}
		if (validated.op.kind === 'manifest-entry-append' && op.component !== String(validated.op.entry.id)) {
			refused.push({ opId: op.id, reason: `op.component "${op.component}" does not match manifest entry id "${String(validated.op.entry.id)}"` });
			continue;
		}
		const result = applyMechanicalOp(validated.op, working, cssWrites, cwd);
		if (!result.ok) {
			refused.push({ opId: op.id, reason: result.reason });
			continue;
		}
		if (result.working !== undefined) working = result.working;
		scopeSet.add(op.component);
		appliedOps.push({ opId: op.id });
	}

	if (refused.length > 0) {
		emitJson({ version: '1', runId: plan.runId, status: 'failed', operations: [], refused, stateFile: 'sync-state.json' });
		return 1;
	}

	const now = new Date().toISOString();
	const scope = [...scopeSet];
	const newManifest = setAppliedInManifest(working, scope, now);
	const newState = buildState(priorState, newManifest, plan.runId, now, scope);

	// Capture prior file contents before writing — the write phase must never
	// leave the repo half-updated. CSS files, manifest and state are all
	// restored (never deleted) if any save fails.
	const manifestRaw = readRawFile(manifestPath);
	const stateRaw = readRawFile(statePath);

	const rollbackFailures: string[] = [];
	const rollback = (): void => {
		for (const [file, { raw }] of cssWrites) {
			const res = writeRawFile(file, raw);
			if (isErr(res)) rollbackFailures.push(`restore ${file}: ${res.error.detail}`);
		}
		if (typeof manifestRaw === 'string') {
			const res = writeRawFile(manifestPath, manifestRaw);
			if (isErr(res)) rollbackFailures.push(`restore manifest: ${res.error.detail}`);
		} else if (manifestRaw === undefined) {
			rollbackFailures.push('restore manifest: pre-existing manifest unreadable — cannot restore');
		}
		if (typeof stateRaw === 'string') {
			const res = writeRawFile(statePath, stateRaw);
			if (isErr(res)) rollbackFailures.push(`restore state: ${res.error.detail}`);
		} else if (stateRaw === null) {
			const res = removeFile(statePath);
			if (isErr(res)) rollbackFailures.push(`remove state: ${res.error.detail}`);
		} else if (stateRaw === undefined) {
			rollbackFailures.push('restore state: pre-existing state unreadable — cannot restore');
		}
	};

	try {
		for (const [file, { raw, rules }] of cssWrites) {
			const separator = raw.endsWith('\n') || raw.trim() === '' ? '' : '\n';
			const res = writeRawFile(file, `${raw}${separator}${rules.join('')}`);
			if (isErr(res)) { rollback(); emitFailed(plan.runId, res.error.detail, rollbackFailures); return 1; }
		}
		const manifestSave = saveJsonFile(manifestPath, newManifest);
		if (isErr(manifestSave)) { rollback(); emitFailed(plan.runId, manifestSave.error.detail, rollbackFailures); return 1; }
		const stateSave = saveJsonFile(statePath, newState);
		if (isErr(stateSave)) { rollback(); emitFailed(plan.runId, stateSave.error.detail, rollbackFailures); return 1; }
	} catch (e) {
		const msg = e instanceof Error ? e.message : 'write failed';
		rollback();
		emitFailed(plan.runId, `write failed: ${msg}`, rollbackFailures);
		return 1;
	}

	emitJson({
		version: '1',
		runId: plan.runId,
		status: 'applied',
		operations: appliedOps.map((o) => ({ opId: o.opId, status: 'applied' })),
		refused: [],
		stateFile: 'sync-state.json',
	});
	return 0;
}

// ---------------------------------------------------------------------------
// Baseline-only
// ---------------------------------------------------------------------------

function runBaselineOnly(values: Record<string, string | undefined>, cwd: string): number {
	if (!values.manifest || !values.state) return failInput(usage());

	const manifestPath = resolveRepoPath(cwd, values.manifest);
	const statePath = resolveRepoPath(cwd, values.state);

	const manifestInput = loadJsonFile(manifestPath);
	if (isErr(manifestInput)) return failInput(manifestInput.error.detail);
	const existingFiles = listFiles(cwd);
	const mv = validateManifest(manifestInput.value, { repoRoot: cwd, existingFiles });
	if (!mv.ok || !mv.manifest) return failInput(`invalid manifest: ${mv.errors.map((e) => e.detail).join('; ')}`);
	const manifest = mv.manifest;

	// Preflight the audit file before any writes (E-21) — never overwrite history.
	const auditPath = resolveRepoPath(cwd, AUDIT_PATH);
	const auditPreflight = readTextFile(auditPath);
	if (auditPreflight.ok && !isWellFormedAuditFile(auditPreflight.value)) {
		refusedOutput('run-baseline', 'refused', [{ opId: 'run', reason: `audit file corrupt or malformed — refusing to baseline: ${auditPath}` }], { auditFile: AUDIT_PATH });
	}

	const now = new Date().toISOString();
	const runId = runIdFor(now);
	const newManifest = setBaselineInManifest(manifest);
	const newState = buildBaselineState(newManifest, runId, now);
	const record = buildAuditRecord({
		runId,
		timestamp: now,
		direction: 'read-only',
		outcome: 'applied',
		scope: [],
		ops: [],
	});

	const stateSave = saveJsonFile(statePath, newState);
	if (isErr(stateSave)) return failInput(stateSave.error.detail);
	const manifestSave = saveJsonFile(manifestPath, newManifest);
	if (isErr(manifestSave)) return failInput(manifestSave.error.detail);
	const auditAppend = appendAuditRecord(auditPath, record);
	if (isErr(auditAppend)) {
		emitJson({ version: '1', runId, status: 'failed', operations: [], refused: [{ opId: 'run', reason: auditAppend.error.detail }], stateFile: values.state, auditFile: AUDIT_PATH });
		return 1;
	}

	emitJson({ version: '1', runId, status: 'applied', operations: [], refused: [], stateFile: values.state, auditFile: AUDIT_PATH });
	return 0;
}

function isWellFormedAuditFile(raw: string): boolean {
	if (raw.trim() === '') return true;
	try {
		const parsed = JSON.parse(raw) as { runs?: unknown } | null;
		return typeof parsed === 'object' && parsed !== null && Array.isArray(parsed.runs);
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------------------
// Audit-only
// ---------------------------------------------------------------------------

const AUDIT_DIRECTIONS = new Set(['code-to-figma', 'figma-to-code', 'read-only']);
const AUDIT_OUTCOMES = new Set(['applied', 'pending-user-decision', 'rejected', 'failed']);
const AUDIT_DECISIONS = new Set(['confirmed', 'rejected', 'pending', 'not-proposed']);
const AUDIT_OP_TYPES = new Set(['mechanical', 'judgment', 'figma-mutation', 'manifest-update', 'audit-only']);

function validateAuditRecord(raw: unknown): { runId: string; timestamp: string; direction: AuditRunDirection; outcome: AuditOutcome; scope: string[]; ops: Array<{ opId: string; type: AuditOpType; component: string; description: string; decision: AuditDecision; refusedBySafety: boolean; details?: Record<string, unknown> }> } | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.runId !== 'string' || r.runId === '') return null;
	if (typeof r.timestamp !== 'string' || r.timestamp === '') return null;
	if (typeof r.direction !== 'string' || !AUDIT_DIRECTIONS.has(r.direction)) return null;
	if (typeof r.outcome !== 'string' || !AUDIT_OUTCOMES.has(r.outcome)) return null;
	if (!Array.isArray(r.scope) || r.scope.some((s) => typeof s !== 'string')) return null;
	if (!Array.isArray(r.ops)) return null;
	const ops: Array<{ opId: string; type: AuditOpType; component: string; description: string; decision: AuditDecision; refusedBySafety: boolean; details?: Record<string, unknown> }> = [];
	for (const o of r.ops) {
		if (typeof o !== 'object' || o === null) return null;
		const op = o as Record<string, unknown>;
		if (typeof op.opId !== 'string' || op.opId === '') return null;
		if (typeof op.type !== 'string' || !AUDIT_OP_TYPES.has(op.type)) return null;
		if (typeof op.component !== 'string' || op.component === '') return null;
		if (typeof op.description !== 'string') return null;
		if (typeof op.decision !== 'string' || !AUDIT_DECISIONS.has(op.decision)) return null;
		if (typeof op.refusedBySafety !== 'boolean') return null;
		if (op.details !== undefined && (typeof op.details !== 'object' || op.details === null || Array.isArray(op.details))) return null;
		ops.push({
			opId: op.opId,
			type: op.type as AuditOpType,
			component: op.component,
			description: op.description,
			decision: op.decision as AuditDecision,
			refusedBySafety: op.refusedBySafety,
			...(op.details !== undefined ? { details: op.details as Record<string, unknown> } : {}),
		});
	}
	return {
		runId: r.runId,
		timestamp: r.timestamp,
		direction: r.direction as AuditRunDirection,
		outcome: r.outcome as AuditOutcome,
		scope: r.scope as string[],
		ops,
	};
}

function runAuditOnly(values: Record<string, string | undefined>, cwd: string): number {
	if (!values.record) return failInput(usage());

	const recordInput = loadJsonFile(values.record);
	if (isErr(recordInput)) return failInput(recordInput.error.detail);
	const record = validateAuditRecord(recordInput.value);
	if (!record) return failInput(`invalid audit record (runId, timestamp, direction, outcome, scope[], ops[] with opId/type/component/description/decision/refusedBySafety): ${values.record}`);

	const auditPath = resolveRepoPath(cwd, AUDIT_PATH);
	const audit = buildAuditRecord({
		runId: record.runId,
		timestamp: record.timestamp,
		direction: record.direction,
		outcome: record.outcome,
		scope: record.scope,
		ops: record.ops,
	});
	const append = appendAuditRecord(auditPath, audit);
	if (isErr(append)) {
		emitJson({ version: '1', runId: record.runId, status: 'refused', operations: [], refused: [{ opId: 'run', reason: append.error.detail }], auditFile: AUDIT_PATH });
		return 1;
	}
	emitJson({ version: '1', runId: record.runId, status: 'applied', operations: [], refused: [], auditFile: AUDIT_PATH });
	return 0;
}

// ---------------------------------------------------------------------------

function main(): number {
	const argv = process.argv.slice(2);
	const { values, help } = parseCliArgs(argv, ['--plan', '--confirm', '--manifest', '--state', '--record']);
	if (help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	const cwd = resolveRepoRoot(undefined);
	const baselineOnly = argv.includes('--baseline-only');
	const auditOnly = argv.includes('--audit-only');

	if (baselineOnly) return runBaselineOnly(values, cwd);
	if (auditOnly) return runAuditOnly(values, cwd);
	if (values.plan !== undefined) return runConfirmedApply(values, cwd);

	return failInput(usage());
}

try {
	process.exit(main());
} catch (e) {
	const msg = e instanceof Error ? e.message : 'unexpected error';
	process.stderr.write(`${msg}\n`);
	emitJson({ ok: false, error: { code: 'internal', detail: 'unexpected error' } });
	process.exit(3);
}
