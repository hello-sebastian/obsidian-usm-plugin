import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'sync/scripts/report.ts');
const FIXTURES = join(REPO, 'tests/helpers/sync');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-report-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function run(args: string[]): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [SCRIPT, ...args], { cwd: REPO, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

function baseArgs(): string[] {
	return ['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')];
}

describe('report.ts CLI', () => {
	it('exit 0 valid report even when fresh:false; contract shape', () => {
		const r = run(baseArgs());
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.version).toBe('1');
		expect(typeof out.runId).toBe('string');
		expect(typeof out.timestamp).toBe('string');
		expect(out.manifestHash).toMatch(/^sha256:/);
		expect(out.fresh).toBe(false);
		expect(out.warnings).toContain('stale-manifest');
		expect(Array.isArray(out.components)).toBe(true);
		expect(Array.isArray(out.unmapped)).toBe(true);
	});

	it('stale state (manifestHash mismatch) → fresh:false + manifest-hash-mismatch, exit 0', () => {
		const out = JSON.parse(run(baseArgs()).stdout);
		expect(out.fresh).toBe(false);
		expect(out.components[0].reasons).toContain('manifest-hash-mismatch');
	});

	it('every in-scope component reported; duplicate icon → duplicate-node-id, never merged', () => {
		const out = JSON.parse(run(baseArgs()).stdout);
		expect(out.components).toHaveLength(8);
		const icon = out.components.find((c: { id: string }) => c.id === 'icon-frame');
		expect(icon.reasons).toContain('duplicate-node-id');
		expect(JSON.stringify(icon.duplicates)).toContain('25:2036');
		expect(JSON.stringify(icon.duplicates)).toContain('25:2040');
	});

	it('unmapped (figmaNodeId null) → unmapped, never an error', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-unmapped.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.unmapped).toContain('button');
	});

	it('empty metadata → exit 2 (E-18, never a silent empty clean report)', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-empty.json')]);
		expect(r.code).toBe(2);
		expect(JSON.parse(r.stdout).ok ?? false).toBe(false);
	});

	it('missing/malformed inputs → exit 2', () => {
		expect(run(['--manifest', join(dir, 'nope.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]).code).toBe(2);
		expect(run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(dir, 'nope.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]).code).toBe(2);
		expect(run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(dir, 'nope.json')]).code).toBe(2);
		expect(run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json')]).code).toBe(2); // missing --figma (E-18)
	});

	it('malformed JSON → exit 2', () => {
		const f = join(dir, 'x.json');
		writeFileSync(f, '{nope');
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', f]);
		expect(r.code).toBe(2);
	});

	it('never writes manifest or state (read-only)', () => {
		const m = join(dir, 'm.json');
		const s = join(dir, 's.json');
		const mRaw = readFileSync(join(FIXTURES, 'manifest-valid.json'), 'utf8');
		const sRaw = readFileSync(join(FIXTURES, 'sync-state-stale.json'), 'utf8');
		writeFileSync(m, mRaw);
		writeFileSync(s, sRaw);
		const r = run(['--manifest', m, '--state', s, '--figma', join(FIXTURES, 'metadata-sample.json')]);
		expect(r.code).toBe(0);
		expect(readFileSync(m, 'utf8')).toBe(mRaw);
		expect(readFileSync(s, 'utf8')).toBe(sRaw);
	});

	it('real repo manifest + fixture metadata → exit 0', () => {
		const r = run(['--manifest', join(REPO, 'design-system.map.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout) as { components: Array<{ id: string }> };
		const manifest = JSON.parse(readFileSync(join(REPO, 'design-system.map.json'), 'utf8')) as { components: Array<{ id: string }> };
		const manifestIds = manifest.components.map((c) => c.id);
		expect(out.components.map((c) => c.id)).toEqual(manifestIds);
	});

	it('components[] carry figmaNodeId + devModeUrl computed from metadata fileKey (T018)', () => {
		const fixture = readFileSync(join(FIXTURES, 'metadata-sample.json'), 'utf8');
		const { fileKey } = JSON.parse(fixture) as { fileKey: string };
		const out = JSON.parse(run(baseArgs()).stdout);
		for (const c of out.components) {
			expect(typeof c.figmaNodeId).toBe('string');
			expect(c.devModeUrl).toBe(`https://www.figma.com/design/${fileKey}?node-id=${c.figmaNodeId.replace(/:/g, '-')}`);
		}
	});

	it('unmapped entry → figmaNodeId + devModeUrl null, never a fabricated URL', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-unmapped.json'), '--state', join(FIXTURES, 'sync-state-stale.json'), '--figma', join(FIXTURES, 'metadata-sample.json')]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		const button = out.components.find((c: { id: string }) => c.id === 'button');
		expect(button.figmaNodeId).toBeNull();
		expect(button.devModeUrl).toBeNull();
	});

	it('reports session-side Figma metadata counts as-is (variablesUsed/variablesDead, never fixed)', () => {
		const out = JSON.parse(run(baseArgs()).stdout);
		expect(out.variablesUsed).toBe(18);
		expect(out.variablesDead).toBe(141);
	});

	it('--help → exit 0', () => {
		expect(run(['--help']).code).toBe(0);
	});
});
