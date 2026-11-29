#!/usr/bin/env node
/**
 * `sync/scripts/plan.ts` — deterministic edit-plan CLI (US2, FR-013).
 *
 *   node sync/scripts/plan.ts --manifest <path> --state <path> --figma <file> --intent <file>
 *
 * Prints the contract stdout plan JSON (`runId`, `planHash`, `ops[]`,
 * `safetyVerdict`, `risk`, `intent` + `manifestHash` — the manifest hash the
 * plan was built against, carried as the fresh-baseline-required anchor).
 * Exit 0 pass / 1 safety-refused (unusable plan) / 2 missing-malformed input
 * (E-18) / 3 unexpected. `--help`. Never reads Figma itself; intent is
 * user-supplied via the intent file, never invented here.
 */
import { buildPlan, type EditIntent } from '../domain/plan.ts';
import type { EditOp, OpType } from '../domain/safety.ts';
import { isErr, syncError } from '../domain/errors.ts';
import { validateManifest, type Manifest } from '../domain/manifest.ts';
import { emitJson, parseCliArgs } from '../lib/cli.ts';
import { listFiles, loadJsonFile, resolveRepoRoot } from '../lib/io.ts';

function usage(): string {
	return 'usage: node sync/scripts/plan.ts --manifest <path> --state <path> --figma <file> --intent <file>';
}

function failInput(detail: string, code: 'missing-input' | 'invalid-intent' = 'missing-input'): number {
	emitJson({ ok: false, error: syncError(code, detail) });
	return 2;
}

const OP_TYPES = new Set(['mechanical', 'judgment', 'figma-mutation', 'manifest-update', 'audit-only']);

function validateIntentFile(raw: unknown): { intent: EditIntent; ops: EditOp[] } | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const i = raw as Record<string, unknown>;
	if (typeof i.direction !== 'string' || typeof i.summary !== 'string' || i.summary.trim() === '') return null;
	if (!Array.isArray(i.ops)) return null;
	const ops: EditOp[] = [];
	for (const o of i.ops) {
		if (typeof o !== 'object' || o === null) return null;
		const op = o as Record<string, unknown>;
		if (typeof op.id !== 'string' || op.id === '') return null;
		if (typeof op.type !== 'string' || !OP_TYPES.has(op.type)) return null;
		if (typeof op.component !== 'string' || op.component === '') return null;
		if (typeof op.description !== 'string') return null;
		const details = op.details;
		if (details !== undefined && (typeof details !== 'object' || details === null || Array.isArray(details))) return null;
		ops.push({ id: op.id, type: op.type as OpType, component: op.component, description: op.description, details: details as Record<string, unknown> | undefined });
	}
	return { intent: { direction: i.direction as EditIntent['direction'], summary: i.summary }, ops };
}

function validateFigmaMetadata(raw: unknown): boolean {
	if (typeof raw !== 'object' || raw === null) return false;
	const m = raw as Record<string, unknown>;
	if (typeof m.fileKey !== 'string' || typeof m.nodeId !== 'string') return false;
	if (!Array.isArray(m.components) || m.components.length === 0) return false; // E-18
	for (const c of m.components) {
		if (typeof c !== 'object' || c === null) return false;
		const comp = c as Record<string, unknown>;
		if (typeof comp.nodeId !== 'string' || comp.nodeId === '') return false;
		if (typeof comp.name !== 'string') return false;
	}
	return true;
}

function validateSyncState(raw: unknown): boolean {
	if (typeof raw !== 'object' || raw === null) return false;
	const s = raw as Record<string, unknown>;
	if (s.version !== '1') return false;
	if (s.lastSyncRunId !== null && typeof s.lastSyncRunId !== 'string') return false;
	if (s.lastSyncAt !== null && typeof s.lastSyncAt !== 'string') return false;
	if (typeof s.manifestHash !== 'string') return false;
	if (typeof s.components !== 'object' || s.components === null || Array.isArray(s.components)) return false;
	return true;
}

function main(): number {
	const { values, help } = parseCliArgs(process.argv.slice(2), ['--manifest', '--state', '--figma', '--intent']);
	if (help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (!values.manifest || !values.state || !values.figma || !values.intent) {
		return failInput(usage());
	}

	const repoRoot = resolveRepoRoot(undefined);

	// manifest
	const manifestInput = loadJsonFile(values.manifest);
	if (isErr(manifestInput)) return failInput(manifestInput.error.detail);
	const existingFiles = listFiles(repoRoot);
	const mv = validateManifest(manifestInput.value, { repoRoot, existingFiles });
	if (!mv.ok || !mv.manifest) {
		return failInput(`invalid manifest: ${mv.errors.map((e) => e.detail).join('; ')}`);
	}
	const manifest: Manifest = mv.manifest;

	// sync-state (shape validated; plan does not read its freshness — that is report/apply's rule)
	const stateInput = loadJsonFile(values.state);
	if (isErr(stateInput)) return failInput(stateInput.error.detail);
	if (!validateSyncState(stateInput.value)) return failInput(`invalid sync-state (invalid-state): ${values.state}`);

	// Figma metadata (session-supplied file; E-18)
	const figmaInput = loadJsonFile(values.figma);
	if (isErr(figmaInput)) return failInput(figmaInput.error.detail);
	if (!validateFigmaMetadata(figmaInput.value)) return failInput(`missing/empty Figma metadata (missing-metadata E-18): ${values.figma}`);

	// intent file (user-supplied; the layer never invents an intent)
	const intentInput = loadJsonFile(values.intent);
	if (isErr(intentInput)) return failInput(intentInput.error.detail);
	const parsed = validateIntentFile(intentInput.value);
	if (!parsed) return failInput(`invalid intent (direction must be code-to-figma|figma-to-code|read-only with non-empty summary, ops array with well-formed entries): ${values.intent}`, 'invalid-intent');

	const planResult = buildPlan({
		intent: parsed.intent,
		ops: parsed.ops,
		manifest,
	});
	if (isErr(planResult)) {
		emitJson({ ok: false, error: planResult.error });
		return 2;
	}
	const plan = planResult.value;
	emitJson(plan);
	return plan.safetyVerdict === 'pass' ? 0 : 1;
}

try {
	process.exit(main());
} catch (e) {
	const msg = e instanceof Error ? e.message : 'unexpected error';
	process.stderr.write(`${msg}\n`);
	emitJson({ ok: false, error: { code: 'internal', detail: 'unexpected error' } });
	process.exit(3);
}
