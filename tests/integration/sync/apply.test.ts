import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildPlan } from '../../../sync/domain/plan.ts';
import { hashManifest, type Manifest } from '../../../sync/domain/manifest.ts';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'sync/scripts/apply.ts');
const FIXTURES = join(REPO, 'tests/helpers/sync');

let dir: string;
let manifestPath: string;
let statePath: string;
let cssPath: string;
let auditPath: string;
let planPath: string;
let plan: { runId: string; planHash: string };

function run(args: string[]): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

function readJson(p: string): any {
	return JSON.parse(readFileSync(p, 'utf8'));
}

interface ApplyOutput {
	status: string;
	operations?: Array<{ opId: string }>;
	refused?: Array<{ opId: string; reason: string }>;
	stateFile?: string;
}

function readOutput(stdout: string): ApplyOutput {
	return JSON.parse(stdout) as ApplyOutput;
}

function writePlan(manifest: Manifest, ops: Array<Record<string, unknown>>) {
	const r = buildPlan({
		intent: { direction: 'code-to-figma', summary: 'apply mechanical ops' },
		ops: ops as never,
		manifest,
		runId: 'run-test-apply-1',
		now: '2026-11-29T00:00:00Z',
	});
	if (!r.ok) throw new Error('plan build failed');
	writeFileSync(planPath, JSON.stringify(r.value, null, 2));
	return r.value;
}

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-apply-'));
	manifestPath = join(dir, 'design-system.map.json');
	statePath = join(dir, 'sync-state.json');
	cssPath = join(dir, 'styles.css');
	auditPath = join(dir, 'sync-audit.json');
	planPath = join(dir, 'plan.json');
	cpSync(join(FIXTURES, 'manifest-valid.json'), manifestPath);
	cpSync(join(FIXTURES, 'sync-state-stale.json'), statePath);
	cpSync(join(FIXTURES, 'styles-tokens.css'), cssPath);
	writePlan(JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest, [
		{
			id: 'op-1',
			type: 'mechanical',
			component: 'icon-frame',
			description: 'Add .usm-test class to styles.css',
			details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-test', declarations: 'color: var(--text-normal);' },
		},
	]);
});

afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

describe('apply.ts confirmed apply', () => {
	it('correct hash → exit 0, css appended, state + manifest updated, audit NOT written', () => {
		const p = readJson(planPath);
		const r = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r.code).toBe(0);
		const out = readOutput(r.stdout);
		expect(out.status).toBe('applied');
		expect(out.operations).toContainEqual({ opId: 'op-1', status: 'applied' });
		expect(out.stateFile).toBe('sync-state.json');
		// css applied
		const css = readFileSync(cssPath, 'utf8');
		expect(css).toContain('.usm-test {');
		// state written with scoped component in-sync
		const state = readJson(statePath);
		expect(state.lastSyncRunId).toBe(p.runId);
		expect(state.components['icon-frame'].status).toBe('in-sync');
		expect(state.components['icon-frame'].lastSyncedAt).not.toBeNull();
		// manifest scoped entry in-sync
		const manifest = readJson(manifestPath);
		expect(manifest.components.find((c: any) => c.id === 'icon-frame').syncStatus).toBe('in-sync');
		// unrelated entries preserved (not in-sync yet)
		expect(manifest.components.find((c: any) => c.id === 'story').syncStatus).toBe('unknown');
		// audit never written by confirmed apply
		expect(existsSync(auditPath)).toBe(false);
	});

	it('missing --confirm → exit 1, nothing written', () => {
		const r = run(['--plan', planPath]);
		expect(r.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-test {');
		expect(readJson(statePath).lastSyncRunId).not.toBe('run-test-apply-1');
	});

	it('mismatched --confirm → exit 1, nothing written', () => {
		const r = run(['--plan', planPath, '--confirm', 'sha256:deadbeef']);
		expect(r.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-test {');
	});

	it('tampered plan file → exit 1 (hash mismatch), nothing written', () => {
		const p = readJson(planPath);
		p.intent.summary = 'sneaky edit after hashing';
		writeFileSync(planPath, JSON.stringify(p, null, 2));
		const r = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-test {');
	});

	it('manifest changed since plan was computed → exit 1 (fresh-baseline-required), nothing written', () => {
		const m = readJson(manifestPath);
		m.updatedAt = '2026-11-29T01:00:00Z'; // change a field — new hash
		writeFileSync(manifestPath, JSON.stringify(m, null, 2));
		const p = readJson(planPath);
		const r = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-test {');
	});

	it('mechanical op already satisfied (selector exists) → exit 1, nothing written', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const before = readFileSync(cssPath, 'utf8');
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-story-card', declarations: 'color: red;' } }],
			manifest: m,
			runId: 'run-test-apply-2',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(1);
		const out = readOutput(r.stdout);
		expect(out.status).toBe('failed');
		expect(out.refused).toContainEqual({ opId: 'op-1', reason: expect.stringContaining('selector') });
		expect(readFileSync(cssPath, 'utf8')).toBe(before); // unchanged
	});

	it('failed status carries no operations (nothing was written)', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-story-card', declarations: 'color: var(--text-normal);' } }],
			manifest: m,
			runId: 'run-test-apply-3',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(1);
		const out = readOutput(r.stdout);
		expect(out.status).toBe('failed');
		expect(out.operations).toEqual([]);
	});

	it('absolute CSS path in a plan → exit 1, nothing written', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: '/tmp/outside-repo.css', selector: '.usm-evil', declarations: 'color: var(--text-normal);' } }],
			manifest: m,
			runId: 'run-test-apply-4',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(1);
		const out = readOutput(r.stdout);
		expect(out.refused?.[0]?.reason).toContain('invalid file path');
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-evil');
	});

	it('dot-dot CSS path in a plan → exit 1, nothing written', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: '../escape.css', selector: '.usm-evil', declarations: 'color: var(--text-normal);' } }],
			manifest: m,
			runId: 'run-test-apply-5',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).not.toContain('.usm-evil');
	});

	it('two CSS ops on the same file in one plan → both rules land', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [
				{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-alpha', declarations: 'color: var(--text-normal);' } },
				{ id: 'op-2', type: 'mechanical', component: 'icon-frame', description: 'd', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-beta', declarations: 'color: var(--text-muted);' } },
			],
			manifest: m,
			runId: 'run-test-apply-6',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(0);
		const css = readFileSync(cssPath, 'utf8');
		expect(css).toContain('.usm-alpha {');
		expect(css).toContain('.usm-beta {');
	});

	it('mechanical op referencing a missing component → exit 1, nothing written', () => {
		const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
		const fresh = buildPlan({
			intent: { direction: 'code-to-figma', summary: 'x' },
			ops: [{ id: 'op-1', type: 'mechanical', component: 'does-not-exist', description: 'd', details: { kind: 'css-class-insert', file: 'styles.css', selector: '.usm-alpha', declarations: 'color: var(--text-normal);' } }],
			manifest: m,
			runId: 'run-test-apply-7',
			now: '2026-11-29T00:00:00Z',
		});
		if (!fresh.ok) throw new Error('fresh plan build failed');
		writeFileSync(planPath, JSON.stringify(fresh.value, null, 2));
		const before = readFileSync(cssPath, 'utf8');
		const r = run(['--plan', planPath, '--confirm', fresh.value.planHash]);
		expect(r.code).toBe(1);
		const out = readOutput(r.stdout);
		expect(out.refused?.[0]?.reason).toContain('not in the manifest');
		expect(readFileSync(cssPath, 'utf8')).toBe(before);
	});

	it('sync-state missing lastSyncRunId → exit 2 (state not trustable for E-24)', () => {
		const state = readJson(statePath) as Record<string, unknown>;
		delete state.lastSyncRunId;
		writeFileSync(statePath, JSON.stringify(state, null, 2));
		const p = readJson(planPath) as { planHash: string };
		const r = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r.code).toBe(2);
	});

	it('manifest save failure → exit 1, CSS rolled back, files unchanged', () => {
		chmodSync(manifestPath, 0o444);
		try {
			const before = readFileSync(cssPath, 'utf8');
			const stateBefore = readFileSync(statePath, 'utf8');
			const p = readJson(planPath) as { planHash: string };
			const r = run(['--plan', planPath, '--confirm', p.planHash]);
			expect(r.code).toBe(1);
			const out = readOutput(r.stdout);
			expect(out.status).toBe('failed');
			// rollback failures are surfaced, never silently swallowed
			expect(out.refused?.[0]?.reason).toContain('rollback failed');
			expect(readFileSync(cssPath, 'utf8')).toBe(before);
			expect(readFileSync(statePath, 'utf8')).toBe(stateBefore);
			const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as { components: unknown[] };
			expect(m.components.length).toBeGreaterThan(0);
		} finally {
			chmodSync(manifestPath, 0o644);
		}
	});

	it('idempotent re-run → second invocation refuses (never double-apply), files unchanged', () => {
		const p = readJson(planPath);
		const r1 = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r1.code).toBe(0);
		const cssAfter = readFileSync(cssPath, 'utf8');
		const stateAfter = readJson(statePath);
		const r2 = run(['--plan', planPath, '--confirm', p.planHash]);
		expect(r2.code).toBe(1);
		expect(readFileSync(cssPath, 'utf8')).toBe(cssAfter); // no double-apply
		expect(readJson(statePath).lastSyncRunId).toBe(stateAfter.lastSyncRunId);
	});
});

describe('apply.ts baseline-only', () => {
	it('fresh baseline → state unknown/fresh, manifest entries unknown/null, audit appended, exit 0', () => {
		const r = run(['--baseline-only', '--manifest', manifestPath, '--state', statePath]);
		expect(r.code).toBe(0);
		const state = readJson(statePath);
		expect(state.version).toBe('1');
		expect(state.manifestHash).toBe(hashManifest(JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest));
		expect(state.lastSyncRunId).toMatch(/^run-/);
		expect(state.lastSyncAt).not.toBeNull();
		for (const c of Object.values(state.components) as Array<{ lastSyncedAt: string | null; status: string }>) {
			expect(c.status).toBe('unknown');
			expect(c.lastSyncedAt).toBeNull();
		}
		const manifest = readJson(manifestPath);
		for (const c of manifest.components) {
			expect(c.syncStatus).toBe('unknown');
			expect(c.lastSyncedAt).toBeNull();
		}
		const audit = readJson(auditPath);
		expect(audit.version).toBe('1');
		expect(audit.runs).toHaveLength(1);
		expect(audit.runs[0].outcome).toBe('applied');
		expect(audit.runs[0].scope).toEqual([]);
		expect(audit.runs[0].ops).toEqual([]);
	});
});

describe('apply.ts audit-only', () => {
	const RECORD = {
		runId: 'run-test-audit-1',
		timestamp: '2026-11-29T00:00:00Z',
		direction: 'code-to-figma',
		outcome: 'applied',
		scope: ['icon-frame'],
		ops: [
			{ opId: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'Add .usm-test class', decision: 'confirmed', refusedBySafety: false, details: { file: 'styles.css' } },
		],
	};

	it('appends a fresh record (missing file → created) and a second record coexists', () => {
		const recordPath = join(dir, 'record.json');
		writeFileSync(recordPath, JSON.stringify(RECORD));
		const r1 = run(['--audit-only', '--record', recordPath]);
		expect(r1.code).toBe(0);
		const audit = readJson(auditPath);
		expect(audit.runs).toHaveLength(1);
		expect(audit.runs[0].runId).toBe('run-test-audit-1');
		expect(audit.runs[0].ops[0].hash).toMatch(/^sha256:/);
		expect(audit.runs[0].ops[0].decision).toBe('confirmed');
		// second append — coexists, never overwrites
		const r2 = run(['--audit-only', '--record', recordPath]);
		expect(r2.code).toBe(0);
		const audit2 = readJson(auditPath);
		expect(audit2.runs).toHaveLength(2);
	});

	it('malformed record → exit 2', () => {
		const recordPath = join(dir, 'record.json');
		writeFileSync(recordPath, JSON.stringify({ runId: 'run-x' }));
		const r = run(['--audit-only', '--record', recordPath]);
		expect(r.code).toBe(2);
	});

	it('corrupt audit file → exit 1, file untouched (E-21)', () => {
		writeFileSync(auditPath, '{ not json');
		const recordPath = join(dir, 'record.json');
		writeFileSync(recordPath, JSON.stringify(RECORD));
		const r = run(['--audit-only', '--record', recordPath]);
		expect(r.code).toBe(1);
		expect(readFileSync(auditPath, 'utf8')).toBe('{ not json');
	});
});
