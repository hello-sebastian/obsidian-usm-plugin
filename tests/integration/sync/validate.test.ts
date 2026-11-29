import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'sync/scripts/validate.ts');
const FIXTURES = join(REPO, 'tests/helpers/sync');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-validate-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function run(args: string[]): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [SCRIPT, ...args], { cwd: REPO, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

describe('validate.ts CLI', () => {
	it('valid manifest + token-clean styles → exit 0, contract stdout', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.ok).toBe(true);
		expect(out.manifestValid).toBe(true);
		expect(out.stylesOk).toBe(true);
		expect(out.errors).toEqual([]);
	});

	it('hex literal in styles → exit 1 (hardcoded-color)', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--styles', join(FIXTURES, 'styles-hex.css')]);
		expect(r.code).toBe(1);
		const out = JSON.parse(r.stdout);
		expect(out.ok).toBe(false);
		expect(out.stylesOk).toBe(false);
		expect(out.errors.some((e: { kind: string }) => e.kind === 'hardcoded-color')).toBe(true);
	});

	it('unknown manifest version → exit 1 with migration message (E-22)', () => {
		const m = join(dir, 'm.json');
		const raw = JSON.parse(readFileSync(join(FIXTURES, 'manifest-valid.json'), 'utf8'));
		raw.version = '999';
		writeFileSync(m, JSON.stringify(raw));
		const r = run(['--manifest', m, '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(1);
		const out = JSON.parse(r.stdout);
		expect(out.manifestValid).toBe(false);
		expect(JSON.stringify(out.errors)).toMatch(/migrat/i);
	});

	it('missing manifest → exit 2', () => {
		const r = run(['--manifest', join(dir, 'nope.json'), '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(2);
		expect(JSON.parse(r.stdout).ok).toBe(false);
	});

	it('malformed manifest JSON → exit 2', () => {
		const m = join(dir, 'm.json');
		writeFileSync(m, '{not json');
		const r = run(['--manifest', m, '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(2);
	});

	it('missing styles → exit 2', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json'), '--styles', join(dir, 'nope.css')]);
		expect(r.code).toBe(2);
	});

	it('missing required argument → exit 2', () => {
		const r = run(['--manifest', join(FIXTURES, 'manifest-valid.json')]);
		expect(r.code).toBe(2);
	});

	it('zero matching code-path glob → exit 1 (blocking warning) with structured warnings, not duplicated into errors[]', () => {
		const m = join(dir, 'm.json');
		const raw = JSON.parse(readFileSync(join(FIXTURES, 'manifest-valid.json'), 'utf8'));
		raw.components[0].codePaths = ['src/nope/**/*.ts'];
		writeFileSync(m, JSON.stringify(raw));
		const r = run(['--manifest', m, '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(1);
		const out = JSON.parse(r.stdout);
		expect(out.ok).toBe(false);
		expect(out.errors.filter((e: { kind: string }) => e.kind !== 'missing-input')).toEqual([]);
		expect(out.warnings.some((w: { kind: string }) => w.kind === 'missing-code-path')).toBe(true);
	});

	it('duplicate figmaNodeId (unnoted) → exit 0, warning only — reported, never blocking', () => {
		const m = join(dir, 'm.json');
		const raw = JSON.parse(readFileSync(join(FIXTURES, 'manifest-valid.json'), 'utf8'));
		raw.components[0].figmaNodeId = '9:9';
		raw.components[1].figmaNodeId = '9:9';
		raw.components[0].duplicates = [];
		raw.components[1].duplicates = [];
		writeFileSync(m, JSON.stringify(raw));
		const r = run(['--manifest', m, '--styles', join(FIXTURES, 'styles-tokens.css')]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.ok).toBe(true);
		expect(out.warnings.some((w: { kind: string }) => w.kind === 'duplicate-node-id')).toBe(true);
	});

	it('--help → exit 0', () => {
		const r = run(['--help']);
		expect(r.code).toBe(0);
	});

	it('works on a copied temp manifest with real repo code paths', () => {
		const m = join(dir, 'm.json');
		copyFileSync(join(FIXTURES, 'manifest-valid.json'), m);
		const s = join(dir, 's.css');
		writeFileSync(s, '.x{color:var(--text-normal);}');
		const r = run(['--manifest', m, '--styles', s]);
		expect(r.code).toBe(0);
	});
});
