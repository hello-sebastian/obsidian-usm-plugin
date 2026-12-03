/**
 * T007 — CLI entry point (`sync/scripts/catalog.ts`) — TDD integration tests.
 *
 * Temp dir only; never the real repo's out dir. The exit-3 runner-bundle
 * failure path is deferred to T009 (Phase 4) where the real runner exists and
 * T009 re-specifies the test — the CLI wires that path as a catch-all now.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, cpSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REPO = process.cwd();
const SCRIPT = join(REPO, 'sync/scripts/catalog.ts');
const FIXTURES = join(REPO, 'tests/helpers/sync');

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'sync-catalog-'));
});
afterEach(() => {
	rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], cwd: string = REPO): { code: number; stdout: string; stderr: string } {
	const r = spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' });
	return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}

const FIXTURE_MANIFEST = join(FIXTURES, 'catalog-manifest.json');
const FIXTURE_STATE = join(FIXTURES, 'catalog-state.json');
const FIXTURE_METADATA = join(FIXTURES, 'catalog-metadata.json');
const PREVIEW_MAP = join(REPO, 'sync/scripts/catalog-preview-map.json');

function fixtureArgs(extra: string[] = []): string[] {
	return [
		'--manifest', FIXTURE_MANIFEST,
		'--state', FIXTURE_STATE,
		'--preview-map', PREVIEW_MAP,
		'--out', join(dir, 'out'),
		...extra,
	];
}

describe('catalog CLI — exit 0 happy path', () => {
	it('exit 0 + stdout JSON shape + exactly one page + stable anchors', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.status).toBe('ok');
		expect(out.entries).toBe(9);
		expect(typeof out.out).toBe('string');
		expect(typeof out.warnings).toBe('number');
		expect(out.staleCount).toBe(0);
		expect(out.mismatchCount).toBe(0);
		expect(out.unknownCount).toBe(0);
		expect(out.previewErrors).toBe(0);

		const outDir = join(dir, 'out');
		expect(existsSync(join(outDir, 'index.html'))).toBe(true);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		// exactly one page — no partial/temp residue
		expect(existsSync(join(outDir, '.index.html.tmp'))).toBe(false);
		expect(existsSync(join(outDir, 'index.html.1'))).toBe(false);
		// anchors for every entry, stable + never derived from the display name
		for (const id of ['story', 'chips', 'top-instance', 'task-column', 'icon-frame', 'release-header', 'release', 'add-button', 'button']) {
			expect(html).toContain(`id="component-${id}"`);
			expect(html).toContain(`data-component-id="${id}"`);
		}
	});

	it('degraded run (no --figma) → exit 0 with an honest no-metadata header', () => {
		const r = run(fixtureArgs());
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).toContain('no session-side metadata passed');
	});
});

describe('catalog CLI — exit 1 invalid inputs', () => {
	it('bad manifest → exit 1, no new page, prior good page intact', () => {
		const r0 = run(fixtureArgs());
		expect(r0.code).toBe(0);
		const before = readFileSync(join(dir, 'out', 'index.html'), 'utf8');

		const bad = join(dir, 'bad-manifest.json');
		writeFileSync(bad, JSON.stringify({ components: [{ id: 'story', name: 'Story' }] }));
		const r1 = run([
			'--manifest', bad,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(dir, 'out'),
		]);
		expect(r1.code).toBe(1);
		const err = JSON.parse(r1.stdout);
		expect(err.status).toBe('error');
		expect(err.error.code).toBeTruthy();
		expect(readFileSync(join(dir, 'out', 'index.html'), 'utf8')).toBe(before);
	});

	it('invalid preview-map → exit 1, no page write', () => {
		const badMap = join(dir, 'bad-map.json');
		writeFileSync(badMap, JSON.stringify({ components: { story: { module: 'src/ui/story-card.ts' } } }));
		const r = run([
			'--manifest', FIXTURE_MANIFEST,
			'--state', FIXTURE_STATE,
			'--preview-map', badMap,
			'--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(1);
		expect(existsSync(join(dir, 'out', 'index.html'))).toBe(false);
	});

	it('missing styles.css → exit 1, no page write', () => {
		// cwd = temp dir with no styles.css (fixture manifest/state passed by absolute path)
		const cwd = join(dir, 'empty-cwd');
		mkdirSync(cwd, { recursive: true });
		const r = run([
			'--manifest', FIXTURE_MANIFEST,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(cwd, 'out'),
		], cwd);
		expect(r.code).toBe(1);
		expect(existsSync(join(cwd, 'out', 'index.html'))).toBe(false);
	});
});

describe('catalog CLI — exit 1 missing/invalid inputs (extra)', () => {
	it('missing --manifest file → exit 1, no page write', () => {
		const r = run([
			'--manifest', join(dir, 'does-not-exist.json'),
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(1);
		expect(existsSync(join(dir, 'out', 'index.html'))).toBe(false);
	});

	it('invalid --figma metadata → exit 1, no page write', () => {
		const bad = join(dir, 'bad-meta.json');
		writeFileSync(bad, JSON.stringify({ fileKey: 'AAAAAAAAAAAAAAAAAAAAAA' }));
		const r = run([
			'--manifest', FIXTURE_MANIFEST,
			'--state', FIXTURE_STATE,
			'--figma', bad,
			'--preview-map', PREVIEW_MAP,
			'--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(1);
		expect(existsSync(join(dir, 'out', 'index.html'))).toBe(false);
	});
});

describe('catalog CLI — exit 2 write failure', () => {
	it('unwritable out dir → exit 2, existing good page untouched', () => {
		const r0 = run(fixtureArgs());
		expect(r0.code).toBe(0);
		const before = readFileSync(join(dir, 'out', 'index.html'), 'utf8');

		// --out points at a regular FILE (unwritable directory target)
		const blocker = join(dir, 'blocker');
		writeFileSync(blocker, 'file');
		const r1 = run(fixtureArgs(['--out', blocker]));
		// hmm: fixtureArgs already includes --out; duplicate flag → last wins
		expect(r1.code).toBe(2);
		expect(readFileSync(join(dir, 'out', 'index.html'), 'utf8')).toBe(before);
	});
});

describe('catalog CLI — zero-component manifest', () => {
	it('zero components → exit 0 + valid page with marker', () => {
		const zero = join(dir, 'zero.json');
		writeFileSync(zero, JSON.stringify({ version: '1', updatedAt: '2026-01-01T00:00:00.000Z', components: [] }));
		const r = run([
			'--manifest', zero,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.entries).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).toContain('zero components');
	});
});
