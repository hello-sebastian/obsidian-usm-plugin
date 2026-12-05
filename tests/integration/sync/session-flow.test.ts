/**
 * Session-flow rehearsal (US4, FR-010/FR-011, SC-006).
 *
 * Drives the full deterministic flow end-to-end in a temp directory — never
 * the repo: report.ts → plan.ts → apply.ts --plan --confirm →
 * apply.ts --audit-only. Asserts the evidence trail is real:
 *   (a) the audit file appends without overwriting (E-21)
 *   (b) every confirmed-applied op carries decision:"confirmed" + hash = sha256
 *       of the exact op JSON shown
 *   (c) a rejected/pending op is recorded with its decision and never applied
 *   (d) a refused-by-safety op appears with refusedBySafety:true and is never applied
 *   (e) the whole rehearsal is impossible against the real repo (all files in temp dirs)
 *
 * This is the SC-006 gate — a regression in apply.ts/audit.ts/plan.ts turns it red.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildAuditRecord } from '../../../sync/domain/audit.ts';
import type { AuditRecord } from '../../../sync/domain/audit.ts';
import { computePlanHash } from '../../../sync/domain/plan.ts';
import type { EditPlan } from '../../../sync/domain/plan.ts';
import type { Manifest } from '../../../sync/domain/manifest.ts';
import type { DriftReport, SyncState } from '../../../sync/domain/drift.ts';

const REPO = process.cwd();
const FIXTURES = join(REPO, 'tests/helpers/sync');

const FIXTURE_OPENS = ['design-system.map.json', 'sync-state.json', 'sync-audit.json'] as const;

let dir: string;

function run(script: string, args: string[]): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [join(REPO, 'sync/scripts', script), ...args], { cwd: dir, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

/** stdout envelope of apply.ts (not exported by the layer — the test asserts only these). */
interface ApplyOutput {
	readonly version: string;
	readonly status: string;
	readonly operations: readonly { readonly opId: string; readonly status: string }[];
}

/** sync-audit.json shape (not exported by the layer — see io.ts appendAuditRecord). */
interface AuditFile {
	readonly version: string;
	readonly runs: readonly AuditRecord[];
}

function readJson<T>(p: string): T {
	return JSON.parse(readFileSync(p, 'utf8')) as T;
}

const readStdout = <T>(stdout: string): T => JSON.parse(stdout) as T;

function readRepoFile(name: string): string | null {
	try {
		return readFileSync(join(REPO, name), 'utf8');
	} catch {
		return null;
	}
}

function repoSnapshot(): Record<string, string | null> {
	return Object.fromEntries(FIXTURE_OPENS.map((n) => [n, readRepoFile(n)]));
}

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-session-'));
	cpSync(join(FIXTURES, 'manifest-valid.json'), join(dir, 'design-system.map.json'));
	cpSync(join(FIXTURES, 'sync-state-stale.json'), join(dir, 'sync-state.json'));
	cpSync(join(FIXTURES, 'metadata-sample.json'), join(dir, 'figma-metadata.json'));
	cpSync(join(FIXTURES, 'styles-tokens.css'), join(dir, 'styles.css'));
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function runRehearsalLead(): { planRunId: string } {
	// 1. report.ts — fixture inputs; exit 0 (fresh:false is a warning, never a failure)
	const report = run('report.ts', ['--manifest', 'design-system.map.json', '--state', 'sync-state.json', '--figma', 'figma-metadata.json']);
	expect(report.code).toBe(0);
	const reportOut = readStdout<DriftReport>(report.stdout);
	expect(reportOut.fresh).toBe(false);
	expect(reportOut.components).toHaveLength(8);

	// 2. plan.ts — user-supplied intent file (judgment is session-side, never invented)
	writeFileSync(
		join(dir, 'intent.json'),
		JSON.stringify({
			direction: 'code-to-figma',
			summary: 'Add .usm-rehearsal class to styles.css',
			ops: [
				{
					id: 'op-1',
					type: 'mechanical',
					component: 'icon-frame',
					description: 'Add .usm-rehearsal class to styles.css',
					details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-rehearsal', declarations: 'color: var(--text-normal);' },
				},
			],
		}),
	);
	const plan = run('plan.ts', ['--manifest', 'design-system.map.json', '--state', 'sync-state.json', '--figma', 'figma-metadata.json', '--intent', 'intent.json']);
	expect(plan.code).toBe(0);
	const planOut = readStdout<EditPlan>(plan.stdout);
	expect(planOut.safetyVerdict).toBe('pass');
	expect(planOut.planHash).toMatch(/^sha256:/);
	expect(planOut.runId).toMatch(/^run-/);
	writeFileSync(join(dir, 'plan.json'), plan.stdout);

	// 3. apply.ts --plan --confirm <hash> — only the user-confirmed mechanical op lands
	const apply = run('apply.ts', ['--plan', 'plan.json', '--confirm', planOut.planHash]);
	expect(apply.code).toBe(0);
	const applyOut = readStdout<ApplyOutput>(apply.stdout);
	expect(applyOut.status).toBe('applied');
	expect(applyOut.operations).toContainEqual({ opId: 'op-1', status: 'applied' });

	return { planRunId: planOut.runId };
}

describe('session-flow rehearsal', () => {
	it('report → plan → apply → audit leaves a tamper-evident trail (SC-006)', () => {
		const repoBefore = repoSnapshot();

		const { planRunId } = runRehearsalLead();

		// the mechanical edit landed, state updated, audit NOT written by the apply
		expect(readFileSync(join(dir, 'styles.css'), 'utf8')).toContain('.usm-rehearsal {');
		const state = readJson<SyncState>(join(dir, 'sync-state.json'));
		expect(state.lastSyncRunId).toBe(planRunId);
		expect(state.components['icon-frame']?.status).toBe('in-sync');
		const manifest = readJson<Manifest>(join(dir, 'design-system.map.json'));
		expect(manifest.components.find((c) => c.id === 'icon-frame')?.syncStatus).toBe('in-sync');
		expect(existsSync(join(dir, 'sync-audit.json'))).toBe(false);

		// 4. run record — one op per proposal, refused/pending/rejected recorded but never applied
		const recordOps = [
			{ opId: 'op-1', type: 'mechanical' as const, component: 'icon-frame', description: 'Add .usm-rehearsal class to styles.css', decision: 'confirmed' as const, refusedBySafety: false, details: { file: 'styles.css', figmaNodeId: '25:1995', devModeUrl: 'https://www.figma.com/design/EXAMPLE-FILE-KEY?node-id=25-1995' } },
			{ opId: 'op-2', type: 'judgment' as const, component: 'icon-frame', description: 'Confirm follow-up icon crop intent', decision: 'pending' as const, refusedBySafety: false },
			{ opId: 'op-3', type: 'judgment' as const, component: 'story', description: 'Optional story tweak (user rejected)', decision: 'rejected' as const, refusedBySafety: false },
			{ opId: 'op-4', type: 'figma-mutation' as const, component: 'release-header', description: 'Attempt redraw of the release header', decision: 'confirmed' as const, refusedBySafety: true },
		];

		const record = {
			runId: planRunId,
			timestamp: '2026-11-29T00:00:00Z',
			direction: 'code-to-figma',
			outcome: 'applied',
			scope: ['icon-frame'],
			ops: recordOps,
		};
		writeFileSync(join(dir, 'record.json'), JSON.stringify(record));

		const auditOnly = run('apply.ts', ['--audit-only', '--record', 'record.json']);
		expect(auditOnly.code).toBe(0);

		// (a) the audit file was created fresh and contains the run — appends, never overwrites
		const audit = readJson<AuditFile>(join(dir, 'sync-audit.json'));
		expect(audit.version).toBe('1');
		expect(audit.runs).toHaveLength(1);
		const auditRun = audit.runs[0];
		expect(auditRun?.runId).toBe(planRunId);
		expect(auditRun?.outcome).toBe('applied');
		expect(auditRun?.scope).toEqual(['icon-frame']);
		expect(auditRun?.ops).toHaveLength(4);

		// (b) the confirmed-applied op carries decision "confirmed" + hash of the exact op JSON
		const expected = buildAuditRecord({
			runId: record.runId,
			timestamp: record.timestamp,
			direction: 'code-to-figma',
			outcome: 'applied',
			scope: record.scope,
			ops: recordOps,
		});
		const op1 = auditRun?.ops.find((o) => o.opId === 'op-1');
		expect(op1?.decision).toBe('confirmed');
		expect(op1?.refusedBySafety).toBe(false);
		expect(op1?.hash).toBe(expected.ops.find((o) => o.opId === 'op-1')?.hash);

		// (f) the audited op details carry the clickable node reference (T018)
		expect(op1?.details).toMatchObject({
			figmaNodeId: '25:1995',
			devModeUrl: 'https://www.figma.com/design/EXAMPLE-FILE-KEY?node-id=25-1995',
		});

		// (c) rejected/pending ops recorded with their decision, never applied
		expect(auditRun?.ops.find((o) => o.opId === 'op-2')?.decision).toBe('pending');
		expect(auditRun?.ops.find((o) => o.opId === 'op-3')?.decision).toBe('rejected');
		const css = readFileSync(join(dir, 'styles.css'), 'utf8');
		expect(css).not.toContain('.usm-rehearsal-pending'); // pending/rejected op has no effect
		expect(css).toContain('.usm-rehearsal {');

		// (d) refused-by-safety op appears with refusedBySafety:true and is never applied
		const op4 = auditRun?.ops.find((o) => o.opId === 'op-4');
		expect(op4?.refusedBySafety).toBe(true);
		expect(op4?.decision).toBe('confirmed');
		expect(css).not.toContain('.release-header'); // nothing from the refused op landed

		// (a2) a second append coexists — never a merge or overwrite
		writeFileSync(
			join(dir, 'record2.json'),
			JSON.stringify({
				runId: 'run-test-coexists',
				timestamp: '2026-11-29T00:01:00Z',
				direction: 'read-only',
				outcome: 'rejected',
				scope: ['story'],
				ops: [{ opId: 'op-x', type: 'judgment', component: 'story', description: 'Rejected by the user', decision: 'rejected', refusedBySafety: false }],
			}),
		);
		const second = run('apply.ts', ['--audit-only', '--record', 'record2.json']);
		expect(second.code).toBe(0);
		const audit2 = readJson<AuditFile>(join(dir, 'sync-audit.json'));
		expect(audit2.runs).toHaveLength(2);
		expect(audit2.runs[0]?.runId).toBe(planRunId);
		expect(audit2.runs[1]?.runId).toBe('run-test-coexists');

		// (e) the whole rehearsal is impossible against the real repo
		const repoAfter = repoSnapshot();
		for (const [name, before] of Object.entries(repoBefore)) {
			expect(repoAfter[name]).toBe(before);
		}
	});

	it('a safety-refused plan is never applied — nothing lands (SC-006 gate)', () => {
		// a plan whose only op is safety-refused (a Figma-side delete), plus a mechanical op
		writeFileSync(
			join(dir, 'intent-refused.json'),
			JSON.stringify({
				direction: 'figma-to-code',
				summary: 'Delete-ish Figma-side tweak',
				ops: [
					{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'Add .usm-evil class', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-evil', declarations: 'color: var(--text-normal);' } },
					{ id: 'op-2', type: 'figma-mutation', component: 'release-header', description: 'Attempt delete of a Figma-side block', details: { op: 'delete' } },
				],
			}),
		);

		const plan = run('plan.ts', ['--manifest', 'design-system.map.json', '--state', 'sync-state.json', '--figma', 'figma-metadata.json', '--intent', 'intent-refused.json']);
		expect(plan.code).toBe(1); // refused plan — nothing is trusted
		const planOut = readStdout<EditPlan>(plan.stdout);
		expect(planOut.safetyVerdict).toBe('refused');
		expect(planOut.ops.every((o) => o.safetyRefused === true)).toBe(true);
		writeFileSync(join(dir, 'plan-refused.json'), plan.stdout);

		// the confirmation gate is NOT a bypass of the safety layer — nothing is applied
		const csBefore = readFileSync(join(dir, 'styles.css'), 'utf8');
		const stBefore = readFileSync(join(dir, 'sync-state.json'), 'utf8');
		const mfBefore = readFileSync(join(dir, 'design-system.map.json'), 'utf8');
		const apply = run('apply.ts', ['--plan', 'plan-refused.json', '--confirm', planOut.planHash]);
		expect(apply.code).toBe(1);
		expect(readFileSync(join(dir, 'styles.css'), 'utf8')).toBe(csBefore);
		expect(readFileSync(join(dir, 'sync-state.json'), 'utf8')).toBe(stBefore);
		expect(readFileSync(join(dir, 'design-system.map.json'), 'utf8')).toBe(mfBefore);
	});

	it('a hand-tampered plan missing safetyVerdict is refused — nothing lands', () => {
		writeFileSync(
			join(dir, 'intent-tamper.json'),
			JSON.stringify({
				direction: 'code-to-figma',
				summary: 'Tampered plan case',
				ops: [
					{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'Add .usm-tamper class', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-tamper', declarations: 'color: var(--text-normal);' } },
				],
			}),
		);
		const plan = run('plan.ts', ['--manifest', 'design-system.map.json', '--state', 'sync-state.json', '--figma', 'figma-metadata.json', '--intent', 'intent-tamper.json']);
		expect(plan.code).toBe(0);
		const real = JSON.parse(plan.stdout) as EditPlan;

		// hand-tamper: strip safetyVerdict, re-anchor the hash exactly as apply.ts will re-hash
		const tampered: Record<string, unknown> = { ...real };
		delete tampered.safetyVerdict;
		delete tampered.planHash;
		const tamperedHash = computePlanHash(tampered as Omit<EditPlan, 'planHash'>);
		tampered.planHash = tamperedHash;
		writeFileSync(join(dir, 'plan-tampered.json'), JSON.stringify(tampered));

		const csBefore = readFileSync(join(dir, 'styles.css'), 'utf8');
		const stBefore = readFileSync(join(dir, 'sync-state.json'), 'utf8');
		const mfBefore = readFileSync(join(dir, 'design-system.map.json'), 'utf8');
		const apply = run('apply.ts', ['--plan', 'plan-tampered.json', '--confirm', tamperedHash]);
		expect(apply.code).toBe(1);
		expect(readFileSync(join(dir, 'styles.css'), 'utf8')).toBe(csBefore);
		expect(readFileSync(join(dir, 'sync-state.json'), 'utf8')).toBe(stBefore);
		expect(readFileSync(join(dir, 'design-system.map.json'), 'utf8')).toBe(mfBefore);
	});
});
