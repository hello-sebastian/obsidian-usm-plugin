import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'sync/scripts/plan.ts');
const FIXTURES = join(REPO, 'tests/helpers/sync');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-plan-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function run(args: string[]): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [SCRIPT, ...args], { cwd: REPO, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

function writeIntent(intent: unknown): string {
	const p = join(dir, 'intent.json');
	writeFileSync(p, JSON.stringify(intent));
	return p;
}

function baseArgs(intentPath: string): string[] {
	return [
		'--manifest', join(FIXTURES, 'manifest-valid.json'),
		'--state', join(FIXTURES, 'sync-state-stale.json'),
		'--figma', join(FIXTURES, 'metadata-sample.json'),
		'--intent', intentPath,
	];
}

describe('plan.ts CLI', () => {
	it('valid plan → exit 0, contract shape', () => {
		const intentPath = writeIntent({
			direction: 'code-to-figma',
			summary: 'Apply mechanical class insert',
			ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'Add .usm-icon-frame class to styles.css', details: { file: 'styles.css', line: 12 } }],
		});
		const r = run(baseArgs(intentPath));
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.version).toBe('1');
		expect(out.runId).toMatch(/^run-/);
		expect(out.planHash).toMatch(/^sha256:[0-9a-f]{64}$/);
		expect(out.manifestHash).toMatch(/^sha256:/);
		expect(out.safetyVerdict).toBe('pass');
		expect(out.risk).toBe('low');
		expect(out.ops).toHaveLength(1);
		expect(out.ops[0].safetyRefused).toBe(false);
		expect(out.intent).toEqual({ direction: 'code-to-figma', summary: 'Apply mechanical class insert' });
	});

	it('safety-refused op → exit 1, safetyVerdict refused, every op flagged', () => {
		const intentPath = writeIntent({
			direction: 'code-to-figma',
			summary: 'Try a delete',
			ops: [
				{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'ok op', details: { file: 'styles.css' } },
				{ id: 'op-2', type: 'figma-mutation', component: 'icon-frame', description: 'delete', details: { op: 'delete' } },
			],
		});
		const r = run(baseArgs(intentPath));
		expect(r.code).toBe(1);
		const out = JSON.parse(r.stdout);
		expect(out.safetyVerdict).toBe('refused');
		expect(out.ops.every((o: { safetyRefused: boolean }) => o.safetyRefused === true)).toBe(true);
	});

	it('empty ops → exit 1 (refused)', () => {
		const intentPath = writeIntent({ direction: 'code-to-figma', summary: 'nothing to do', ops: [] });
		const r = run(baseArgs(intentPath));
		expect(r.code).toBe(1);
		expect(JSON.parse(r.stdout).safetyVerdict).toBe('refused');
	});

	it('missing --figma → exit 2', () => {
		const intentPath = writeIntent({ direction: 'code-to-figma', summary: 'x', ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: {} }] });
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--intent', intentPath]);
		expect(r.code).toBe(2);
	});

	it('missing --intent → exit 2', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]);
		expect(r.code).toBe(2);
	});

	it('invalid intent direction → exit 2, invalid-intent code', () => {
		const intentPath = writeIntent({ direction: 'not-a-direction', summary: 'x', ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: {} }] });
		const r = run(baseArgs(intentPath));
		expect(r.code).toBe(2);
		expect(JSON.parse(r.stdout).error.code).toBe('invalid-intent');
	});

	it('malformed ops entry → exit 2, invalid-intent code', () => {
		const intentPath = writeIntent({ direction: 'code-to-figma', summary: 'x', ops: [{ id: 'op-1', type: 'not-an-op-type', component: 'icon-frame', description: 'd' }] });
		const r = run(baseArgs(intentPath));
		expect(r.code).toBe(2);
		expect(JSON.parse(r.stdout).error.code).toBe('invalid-intent');
	});

	it('empty figma metadata → exit 2 (E-18)', () => {
		const emptyFigma = join(dir, 'empty.json');
		writeFileSync(emptyFigma, JSON.stringify({ fileKey: 'k', nodeId: 'n', components: [] }));
		const intentPath = writeIntent({ direction: 'code-to-figma', summary: 'x', ops: [{ id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: {} }] });
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', emptyFigma, '--intent', intentPath]);
		expect(r.code).toBe(2);
	});
});
