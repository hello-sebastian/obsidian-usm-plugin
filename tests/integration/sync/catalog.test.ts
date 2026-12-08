/**
 * T007 — CLI entry point (`sync/scripts/catalog.ts`) — TDD integration tests.
 *
 * Temp dir only; never the real repo's out dir. The exit-3 runner-bundle
 * failure path is deferred to T009 (Phase 4) where the real runner exists and
 * T009 re-specifies the test — the CLI wires that path as a catch-all now.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, cpSync, existsSync, statSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashManifest } from '../../../sync/domain/manifest.ts';
import type { Manifest } from '../../../sync/domain/manifest.ts';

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
	it('invalid --figma metadata — nestedElements/variants → exit 1, no page write', () => {
		const bad = join(dir, 'bad-nested-meta.json');
		writeFileSync(bad, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [{
				nodeId: '200:101',
				name: 'Story',
				nestedElements: [{ name: 'Bad', kind: 'FRAME', depth: 0 }],
			}],
		}));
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

// ---- T009: preview stage — real extracted markup, honest fallbacks ----
describe('catalog CLI — preview stage (T010)', () => {
	it('add-button renders its real button (onAddHierarchy + recorded link path)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const add = html.slice(html.indexOf('id="component-add-button"'), html.indexOf('id="component-button"'));
		expect(add).toContain('<figure class="preview">');
		expect(add).toContain('<button class="usm-add-btn"');
	});

	it('task-column renders the inert "+ Add story" button (RC1 inert handlers)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const col = html.slice(html.indexOf('id="component-task-column"'), html.indexOf('id="component-icon-frame"'));
		expect(col).toContain('<figure class="preview">');
		expect(col).toContain('usm-add-story-btn');
	});

	it('release columns render the inert "+ Add story" buttons (RC1 inert handlers)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const rel = html.slice(html.indexOf('id="component-release"'), html.indexOf('id="component-add-button"'));
		expect(rel).toContain('usm-add-story-btn');
	});

	it('icon-frame and button both render honest preview-unavailable markers', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const icon = html.slice(html.indexOf('id="component-icon-frame"'), html.indexOf('id="component-release-header"'));
		expect(icon).toContain('data-state="preview-unavailable"');
		expect(icon).not.toContain('<figure class="preview">');
		const button = html.slice(html.indexOf('id="component-button"'));
		expect(button).toContain('data-state="preview-unavailable"');
		expect(button).not.toContain('<figure class="preview">');
	});
});

describe('catalog CLI — preview stage (T009)', () => {
	it('rendered components show real extracted markup; Button shows preview-unavailable with the Modal reason', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');

		// story (renderable) — real extracted markup inside figure + figcaption
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('<figure class="preview">');
		expect(story).toContain('<figcaption>');
		expect(story).toContain('<div class="usm-story-card"');
		expect(story).toContain('state: default'); // honest context carried with the figure

		// button (requires the Obsidian Modal runtime) — honest preview-unavailable marker
		const button = html.slice(html.indexOf('id="component-button"'));
		expect(button).toContain('preview-unavailable');
		expect(button).toContain('Modal runtime');
		expect(button).not.toContain('<figure class="preview">');
	});

	it('> cap matched variants → capped at inlineCap with a +N more marker', () => {
		// synthetic preview-map: real map, story gets 5 sub-tree selectors; the
		// 'card' selector resolves to the same sub-tree as the default variant and
		// is deduplicated — 4 unique variants + default = 5, cap 4.
		const real = JSON.parse(readFileSync(PREVIEW_MAP, 'utf8')) as Record<string, any>;
		real.components.story.variantSelectors = {
			handle: '.usm-dnd-handle',
			header: '.usm-story-card-header',
			footer: '.usm-story-card-footer',
			chips: '.usm-story-card-chips',
			card: '.usm-story-card', // identical to the default variant — must be deduped
		};
		const synMap = join(dir, 'syn-map.json');
		writeFileSync(synMap, JSON.stringify(real));
		const r = run(fixtureArgs(['--preview-map', synMap]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('+1 more'); // 5 matched (default + 4 unique), cap 4
		expect(story.match(/<figure class="preview">/g)).toHaveLength(4);
	});

	it('a throwing entry is contained — siblings still render, the entry shows preview-error', () => {
		const real = JSON.parse(readFileSync(PREVIEW_MAP, 'utf8')) as Record<string, any>;
		// broken fixture: attributes {} → createStoryCard throws (chips.setText(undefined.text))
		real.components.story.fixture = {
			kind: 'story-entry',
			clock: '2026-01-01T00:00:00Z',
			entry: { id: 'Broken.md::0', targetPath: 'Broken.md', title: 'Broken', isBroken: false, attributes: {} },
		};
		const synMap = join(dir, 'broken-map.json');
		writeFileSync(synMap, JSON.stringify(real));
		const r = run(fixtureArgs(['--preview-map', synMap]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('data-state="preview-error"');
		// sibling entry renders — a throwing entry must not stop the others
		const chips = html.slice(html.indexOf('id="component-chips"'), html.indexOf('id="component-top-instance"'));
		expect(chips).toContain('<figure class="preview">');
	});

	it('runner-bundle build failure → exit 3 + prior page intact', () => {
		const r0 = run(fixtureArgs());
		expect(r0.code).toBe(0);
		const before = readFileSync(join(dir, 'out', 'index.html'), 'utf8');

		const bad = spawnSync('node', [SCRIPT, ...fixtureArgs()], {
			cwd: REPO,
			encoding: 'utf8',
			env: { ...process.env, TMPDIR: join(dir, 'does-not-exist-yet', 'sub') },
		});
		expect(bad.status).toBe(3);
		const err = JSON.parse(bad.stdout);
		expect(err.status).toBe('error');
		expect(err.error.code).toBe('runner-bundle-failure');
		// prior good page intact — the bundle failure never reached the write stage
		expect(readFileSync(join(dir, 'out', 'index.html'), 'utf8')).toBe(before);
	});
});

// ---- T013: parameter comparison region — real CLI, honest verdicts ----
describe('catalog CLI — T003 fixture context (whole cell extraction)', () => {
	it('top-instance preview renders the whole cell: parent cell + pill + real link', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const ti = html.slice(html.indexOf('id="component-top-instance"'), html.indexOf('id="component-task-column"'));
		expect(ti).toContain('usm-header-cell--activity');
		expect(ti).toContain('usm-header-link');
		expect(ti).toContain('usm-header-inner');
		expect(ti).toContain('data-usm-path="Fixture/Activity.md"');
		expect(ti).not.toContain('component-button'); // extraction stays inside one cell
	});

	it('add-button preview shows the button inside its cell context', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const ab = html.slice(html.indexOf('id="component-add-button"'), html.indexOf('id="component-button"'));
		expect(ab).toContain('usm-header-cell--activity');
		expect(ab).toContain('<button class="usm-add-btn"');
	});
});

describe('catalog CLI — T004 comparison derived from rendered markup', () => {
	it('top-instance comparison is derived from the rendered cell root (not the recorded selector)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const ti = html.slice(html.indexOf('id="component-top-instance"'), html.indexOf('id="component-task-column"'));
		// Root-scope rows — the cell the user sees (grid-column / grid-row / gap / …).
		expect(ti).toContain('.usm-header-cell--activity');
		expect(ti).toContain('grid-column');
		// The contained pill + add button stay in the live preview (the style source);
		// the comparison table stays the component's own declarations.
		expect(ti).toContain('usm-header-inner');
		expect(ti).toContain('<button class="usm-add-btn"');
	});
});

describe('catalog CLI — parameter comparison (T013)', () => {
	it('comparison table present per entry; honest states; button shows real code-side rows, never a fabricated match', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).toContain('comparison-table');

		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('comparison-table');
		expect(story).toContain('data-verdict="missing-in-code"');
		expect(story).not.toContain('data-verdict="match"');

		// button: metadata carries no parameters, but the recorded Ghost-variant class
		// feeds real code-side rows — honest missing-in-figma, never a fabricated match
		const button = html.slice(html.indexOf('id="component-button"'));
		expect(button).toContain('comparison-table');
		expect(button).toContain('missing-in-figma');
		expect(button).not.toContain('data-verdict="match"');
	});

	it('metadata absent → every code-side row unknown with "metadata not passed"; no match anywhere', () => {
		const r = run(fixtureArgs());
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).not.toContain('data-verdict="match"');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('metadata not passed');
		expect(story).not.toContain('data-verdict="match"');
	});

	it('known mismatch row → mismatch + conflict note, never match', () => {
		const meta = join(dir, 'synthetic-meta-mismatch.json');
		writeFileSync(meta, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [{
				nodeId: '200:101',
				name: 'Story',
				kind: 'COMPONENT',
				nested: false,
				parameters: [{ name: 'display', value: 'grid', provenance: 'figma' }],
			}],
		}));
		const r = run(fixtureArgs(['--figma', meta]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('data-verdict="mismatch"');
		expect(story).toContain('conflict — code declares &quot;flex&quot;, Figma declares &quot;grid&quot;');
	});

	it('@media rule for the component class renders as a clearly marked unparsed block through the real CLI', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('unparsed rules (not parsed — listed, never guessed)');
		expect(story).toContain('@media (max-width: 768px)');
	});

	it('T006: parameters[] metadata propagates to Figma-side comparison rows (name, value, resolvedValue)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		// icon-frame has 5 parameters, all Figma-side-only; every one must render
		// with its Figma value — never silently dropped, never fabricated.
		const iconFrame = html.slice(html.indexOf('id="component-icon-frame"'), html.indexOf('id="component-release-header"'));
		for (const [param, value] of [['active', 'False'], ['fill', 'True'], ['icon', 'Diary'], ['size', 'Regular']] as const) {
			expect(iconFrame).toContain(`<td class="param-name">${param}</td>`);
			expect(iconFrame).toContain(`<span class="value">${value}</span>`);
		}
		// token + resolvedValue propagate too (color: --text-muted → #555555)
		expect(iconFrame).toContain('--text-muted → #555555');
		// button: preview unavailable (Modal runtime) but the recorded Ghost class feeds
		// real code-side rows — no Figma-side parameters → honest missing-in-figma, never a match
		const button = html.slice(html.indexOf('id="component-button"'));
		expect(button).toContain('comparison-table');
		expect(button).toContain('missing-in-figma');
		expect(button).not.toContain('data-verdict="match"');
	});

	it('default-shape match with explicit-default provenance → match + default-vs-explicit note', () => {
		const meta = join(dir, 'synthetic-meta-default.json');
		writeFileSync(meta, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [{
				nodeId: '200:101',
				name: 'Story',
				kind: 'COMPONENT',
				nested: false,
				parameters: [{ name: 'display', value: 'flex', mode: 'default', provenance: 'figma' }],
			}],
		}));
		const r = run(fixtureArgs(['--figma', meta]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = html.slice(html.indexOf('id="component-story"'), html.indexOf('id="component-chips"'));
		expect(story).toContain('data-verdict="match"');
		expect(story).toContain('default vs explicitly-set-equal');
	});
});

describe('catalog CLI — screenshot stage (T014)', () => {
	const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

	function screenshotSection(html: string, componentId: string): string {
		const start = html.indexOf(`id="component-${componentId}"`);
		expect(start).toBeGreaterThan(-1);
		const end = html.indexOf('id="component-', start + 1);
		const sectionHtml = html.slice(start, end === -1 ? html.length : end);
		const shotStart = sectionHtml.indexOf('<h3>screenshot</h3>');
		expect(shotStart).toBeGreaterThan(-1);
		const syncStart = sectionHtml.indexOf('<h3>sync date + stale</h3>', shotStart);
		return sectionHtml.slice(shotStart, syncStart === -1 ? undefined : syncStart);
	}

	it('default fixture run: Figma-linked entries show an honest screenshot-missing state (never a broken <img>)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		for (const id of ['story', 'chips', 'icon-frame', 'top-instance', 'task-column', 'release-header', 'release', 'add-button', 'button']) {
			const section = screenshotSection(html, id);
			expect(section).toContain('screenshot');
			expect(section).not.toContain('<img');
			expect(section).toContain('screenshot-missing');
		}
		expect(html).not.toContain('data:image/png;base64');
	});

	it('valid PNG files render referenced <img> + alt + provenance, never base64, never match', () => {
		const outDir = join(dir, 'out');
		const screenshotsDir = join(outDir, 'screenshots');
		mkdirSync(screenshotsDir, { recursive: true });
		writeFileSync(join(screenshotsDir, 'story.png'), PNG_BYTES);
		writeFileSync(join(screenshotsDir, 'chips.png'), PNG_BYTES);
		writeFileSync(join(screenshotsDir, 'icon-frame.png'), PNG_BYTES);
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		expect(html).not.toContain('data:image/png;base64');

		const story = screenshotSection(html, 'story');
		expect(story).toContain('<img src="screenshots/story.png"');
		expect(story).toContain('alt="');
		expect(story).toContain('captured-at');
		expect(story).toContain('2026-01-01T00:00:00Z');
		expect(story).not.toContain('data-verdict');
		expect(story.toLowerCase()).not.toContain('match');

		const chips = screenshotSection(html, 'chips');
		expect(chips).toContain('<img src="screenshots/chips.png"');
		expect(chips).toContain('extraLayer');
		expect(chips).toContain('never claims clean visual verification');

		const iconFrame = screenshotSection(html, 'icon-frame');
		expect(iconFrame).toContain('<img src="screenshots/icon-frame.png"');
		expect(iconFrame).toContain('Diary/Regular');
	});

	it('zero-byte and corrupt screenshots render screenshot-failed with a reason, never a broken <img>', () => {
		const outDir = join(dir, 'out');
		const screenshotsDir = join(outDir, 'screenshots');
		mkdirSync(screenshotsDir, { recursive: true });
		writeFileSync(join(screenshotsDir, 'story.png'), Buffer.alloc(0));
		writeFileSync(join(screenshotsDir, 'chips.png'), Buffer.from('not a png'));
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		const story = screenshotSection(html, 'story');
		expect(story).toContain('screenshot-failed');
		expect(story).toContain('empty');
		expect(story).not.toContain('<img');
		const chips = screenshotSection(html, 'chips');
		expect(chips).toContain('screenshot-failed');
		expect(chips).toContain('not a valid PNG');
		expect(chips).not.toContain('<img');
	});

	it('preview variant mismatch is stated, not apples-to-apples (synthetic variant + valid png)', () => {
		const outDir = join(dir, 'out');
		const screenshotsDir = join(outDir, 'screenshots');
		mkdirSync(screenshotsDir, { recursive: true });
		writeFileSync(join(screenshotsDir, 'story.png'), PNG_BYTES);
		const meta = join(dir, 'synthetic-meta-screenshot.json');
		writeFileSync(meta, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [{
				nodeId: '200:101',
				name: 'Story',
				kind: 'COMPONENT',
				nested: false,
				screenshot: {
					src: 'screenshots/story.png',
					capturedAt: '2026-01-01T00:00:00Z',
					scale: 1,
					size: '240x120',
					variant: 'Diary (full)',
					mode: 'dark',
					hiddenLayers: [],
				},
			}],
		}));
		const r = run(fixtureArgs(['--figma', meta]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		const story = screenshotSection(html, 'story');
		expect(story).toContain('differs from the previewed variant');
		expect(story).toContain('not an apples-to-apples comparison');
	});

	it.skipIf(process.platform === 'win32')('unreadable screenshot file renders screenshot-unavailable — never a missing-file mislabel, never a path', () => {
		const outDir = join(dir, 'out');
		const screenshotsDir = join(outDir, 'screenshots');
		mkdirSync(screenshotsDir, { recursive: true });
		writeFileSync(join(screenshotsDir, 'story.png'), PNG_BYTES);
		chmodSync(join(screenshotsDir, 'story.png'), 0o000);
		try {
			const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
			expect(r.code).toBe(0);
			const html = readFileSync(join(outDir, 'index.html'), 'utf8');
			const story = screenshotSection(html, 'story');
			// Some environments ignore chmod (root/CI) — only assert when EACCES actually fires.
			if (!story.includes('<img')) {
				expect(story).toContain('screenshot-unavailable');
				expect(story).not.toContain('cannot read file');
				expect(story).not.toContain('/Users/');
			}
		} finally {
			chmodSync(join(screenshotsDir, 'story.png'), 0o644);
		}
	});

	it('screenshot provenance is never rendered as match, and degraded run shows incomplete provenance', () => {
		const r = run(fixtureArgs());
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = screenshotSection(html, 'story');
		expect(story).not.toContain('data:image/png;base64');
		// no screenshots on disk — honest missing state, no fabricated provenance
		expect(story).toContain('screenshot-missing');
		expect(story).not.toContain('<img');
	});
});

describe('catalog CLI — sync stage (US5 / T016)', () => {
	function section(html: string, componentId: string): string {
		const start = html.indexOf(`id="component-${componentId}"`);
		expect(start).toBeGreaterThan(-1);
		const end = html.indexOf('id="component-', start + 1);
		return html.slice(start, end === -1 ? html.length : end);
	}

	it('default fixture run (metadata passed): sync region per entry, no not-wired placeholder, runId never embedded', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).not.toContain('sync date + stale: not wired');
		expect(html).not.toContain('run-20260101'); // state lastSyncRunId never embedded
		expect(html).not.toContain('run-');
		const story = section(html, 'story');
		// manifest records never-synced (its lastSyncedAt is null) — authoritative over the
		// sync-state date — the conflict is disclosed, never merged
		expect(story).toContain('data-marker="never"');
		expect(story).toContain('manifest records never-synced');
		expect(story).toContain('2026-01-01T00:00:00.000Z');
		expect(story).not.toContain('datetime=');
		expect(story).not.toContain('metadata not passed');
		const button = section(html, 'button');
		expect(button).toContain('data-marker="never"');
		expect(button).toContain('data-status="unknown"');
	});

	it('manifest duplicate (icon-frame) surfaces as a per-entry warning — never merged with drift duplicates', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const iconFrame = section(html, 'icon-frame');
		expect(iconFrame).toContain('duplicate-node-id: 25:2036');
		expect(iconFrame).toContain('duplicate-node-id: 25:2040');
	});

	it('fresh fixture: no stale marker anywhere; freshness shows "fresh"; zero manifest-hash-mismatch reasons', () => {
		const { manifestPath, statePath, metadataPath, previewMapPath } = syntheticFixture();
		const r = run([
			'--manifest', manifestPath, '--state', statePath, '--preview-map', previewMapPath,
			'--figma', metadataPath, '--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).not.toContain('data-status="stale"');
		for (const id of ['fresh-a', 'fresh-b']) {
			const sec = section(html, id);
			expect(sec).not.toContain('manifest-hash-mismatch');
			expect(sec).toContain('fresh — recorded state agrees with the manifest');
			expect(sec).toContain('data-status="in-sync"');
		}
	});

	it('stale fixture (hash mismatch): stale marker + manifest-hash-mismatch reason per entry', () => {
		const { manifestPath, statePath, metadataPath, previewMapPath } = syntheticFixture({ stale: true });
		const r = run([
			'--manifest', manifestPath, '--state', statePath, '--preview-map', previewMapPath,
			'--figma', metadataPath, '--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		for (const id of ['fresh-a', 'fresh-b']) {
			const sec = section(html, id);
			expect(sec).toContain('data-status="stale"');
			expect(sec).toContain('manifest-hash-mismatch');
		}
	});

	it('degraded run (metadata absent): fallback markers, never invented Figma status', () => {
		const r = run(fixtureArgs());
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		// metadata not passed — no Figma-derived reasons or statuses claimed
		const story = section(html, 'story');
		expect(story).not.toContain('missing-figma-node');
		expect(story).toContain('data-status="in-sync"'); // from sync-state, never invented from Figma
		expect(story).toContain('metadata not passed');
		expect(story).toContain('fresh — recorded state agrees with the manifest');
		const button = section(html, 'button');
		expect(button).toContain('data-status="unknown"');
		expect(button).toContain('data-marker="never"');
	});

	it('degraded run + hash mismatch: stale marker + manifest-hash-mismatch reason', () => {
		const staleState = join(dir, 'stale-state.json');
		writeFileSync(staleState, JSON.stringify({
			version: '1',
			lastSyncRunId: 'run-20260101T000000-fixture',
			lastSyncAt: '2026-01-01T00:00:00.000Z',
			manifestHash: 'sha256:bogus-fixture-hash',
			components: {
				story: { status: 'in-sync', lastSyncedAt: '2026-01-01T00:00:00.000Z' },
				button: { status: 'unknown', lastSyncedAt: null },
			},
		}));
		const r = run([
			'--manifest', FIXTURE_MANIFEST, '--state', staleState,
			'--preview-map', PREVIEW_MAP, '--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		const story = section(html, 'story');
		expect(story).toContain('data-status="stale"');
		expect(story).toContain('manifest-hash-mismatch');
	});

	it('manifest duplicates AND drift-report duplicate-node-id reasons surface as per-entry warnings, never merged', () => {
		const dupMeta = join(dir, 'dup-meta.json');
		writeFileSync(dupMeta, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			duplicates: [{ nodeId: '200:103', pairedWith: '200:105' }],
			components: [
				{ nodeId: '200:101', name: 'Story', kind: 'COMPONENT', nested: false },
				{ nodeId: '200:103', name: 'Top instance', kind: 'COMPONENT', nested: false },
			],
		}));
		const r = run(fixtureArgs(['--figma', dupMeta]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		// manifest duplicates on icon-frame remain (never merged with metadata duplicates)
		const iconFrame = section(html, 'icon-frame');
		expect(iconFrame).toContain('duplicate-node-id: 25:2036');
		expect(iconFrame).toContain('duplicate-node-id: 25:2040');
		// metadata-reported duplicate on top-instance (200:103) → per-entry warning
		const topInstance = section(html, 'top-instance');
		expect(topInstance).toContain('duplicate-node-id: 200:103');
		// not merged into one warning — both the drift warning and the freshness/reason text stay honest
		expect(topInstance).toContain('unknown');
	});

	it('sync status is shown separately from the date (fresh date does not imply in-sync)', () => {
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		// story: never-synced date (2026-01-01) + unknown status — never implied in-sync
		const story = section(html, 'story');
		expect(story).toContain('data-marker="never"');
		expect(story).toContain('data-status="unknown"');
		expect(story).not.toContain('data-status="in-sync"');
	});
});

// Synthetic fresh/stale fixture for the T016 stale-rule tests — a fully-fresh
// run has hash match, zero reasons, zero duplicates, in-sync manifest status.
function syntheticFixture(opts: { stale?: boolean } = {}): { manifestPath: string; statePath: string; metadataPath: string; previewMapPath: string } {
	const components = [
		{ id: 'fresh-a', name: 'Fresh A', figmaNodeId: '200:201', codePaths: ['src/ui/story-card.ts'], variants: [], variantCoverage: 'none', syncStatus: 'in-sync', lastSyncedAt: '2026-01-01T00:00:00.000Z' },
		{ id: 'fresh-b', name: 'Fresh B', figmaNodeId: '200:202', codePaths: ['src/ui/story-card.ts'], variants: [], variantCoverage: 'none', syncStatus: 'in-sync', lastSyncedAt: '2026-01-01T00:00:00.000Z' },
	];
	const manifest = { version: '1', updatedAt: '2026-01-01T00:00:00.000Z', components } as unknown as Manifest;
	const manifestPath = join(dir, 'fresh-manifest.json');
	writeFileSync(manifestPath, JSON.stringify(manifest, null, '\t'));
	const manifestHash = opts.stale ? 'sha256:bogus-fixture-hash' : hashManifest(manifest);
	const state = {
		version: '1',
		lastSyncRunId: 'run-20260101T000000-fixture',
		lastSyncAt: '2026-01-01T00:00:00.000Z',
		manifestHash,
		components: {
			'fresh-a': { status: 'in-sync', lastSyncedAt: '2026-01-01T00:00:00.000Z' },
			'fresh-b': { status: 'in-sync', lastSyncedAt: '2026-01-01T00:00:00.000Z' },
		},
	};
	const statePath = join(dir, 'fresh-state.json');
	writeFileSync(statePath, JSON.stringify(state, null, '\t'));
	const metadata = {
		fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
		nodeId: '200:201',
		components: [
			{ nodeId: '200:201', name: 'Fresh A', kind: 'COMPONENT', nested: false },
			{ nodeId: '200:202', name: 'Fresh B', kind: 'COMPONENT', nested: false },
		],
	};
	const metadataPath = join(dir, 'fresh-metadata.json');
	writeFileSync(metadataPath, JSON.stringify(metadata, null, '\t'));
	const previewMapPath = join(dir, 'fresh-preview-map.json');
	writeFileSync(previewMapPath, JSON.stringify({
		defaultInlineCap: 4,
		fallbackReason: 'no renderable target for this component',
		components: {
			'fresh-a': { fallbackReason: 'not rendered' },
			'fresh-b': { fallbackReason: 'not rendered' },
		},
	}, null, '\t'));
	return { manifestPath, statePath, metadataPath, previewMapPath };
}


// ---- T018: degradation + isolation gate (US6) ----
describe('catalog CLI — degradation + isolation gate (US6 / T018)', () => {
	const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

	function entrySection(html: string, componentId: string): string {
		const start = html.indexOf(`id="component-${componentId}"`);
		expect(start).toBeGreaterThan(-1);
		const end = html.indexOf('id="component-', start + 1);
		return html.slice(start, end === -1 ? html.length : end);
	}

	it('hostile session-side metadata is escaped, never executable, no external assets — XSS grep, zero hits', () => {
		// Session-side metadata is untrusted input — a hostile component name must be
		// escaped in every rendered region and never produce an executable construct.
		const hostile = join(dir, 'hostile-meta.json');
		writeFileSync(hostile, JSON.stringify({
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [
				// Both components are metadata-only (unmapped nodeIds) — a manifest-mapped
				// component renders the manifest name and would silently discard the hostile
				// session name, leaving the on*= assertion inert. These names MUST reach the page.
				{ nodeId: '200:999', name: '<img src=x onerror=alert(1)>', kind: 'unknown' },
				{ nodeId: '200:1000', name: '</title><script>alert(1)</script>', kind: 'unknown' },
			],
		}));
		const r = run(fixtureArgs(['--figma', hostile]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(dir, 'out', 'index.html'), 'utf8');
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/<iframe/i);
		// Event-handler attributes may never appear inside a real tag — the string
		// "onerror=" may exist only inside escaped text (e.g. &lt;img onerror=...&gt;).
		const tags = html.match(/<[^>]+>/g) ?? [];
		expect(tags.length).toBeGreaterThan(0);
		for (const tag of tags) {
			expect(tag).not.toMatch(/\son[a-z]+\s*=/i);
		}
		expect(html).not.toMatch(/javascript:/i);
		expect(html).not.toMatch(/<link[\s>]/i); // no external stylesheet / font / asset
		expect(html).not.toMatch(/@import/i);
		for (const img of html.match(/<img[^>]*>/g) ?? []) {
			// the only <img> that may ever exist is the local, skill-refreshed screenshot
			expect(img.toLowerCase()).not.toContain('src="http');
		}
		// links are informational only: anchors and the deliberate figma devModeUrls
		for (const m of html.match(/href="([^"]+)"/g) ?? []) {
			const href = m.slice(6, -1);
			expect(href.startsWith('#') || href.startsWith('https://www.figma.com/')).toBe(true);
		}
		// the hostile names are escaped, never executable — and present, so the
		// assertions above are actually exercised (not vacuous)
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).toContain('&lt;script&gt;');
		expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
		// only the two generator-owned <style> blocks (chrome + inlined plugin styles.css)
		expect((html.match(/<style/g) ?? []).length).toBe(2);
	});

	it('one bad source (corrupt story screenshot) → page still valid, sibling entries render, never a broken <img>', () => {
		const outDir = join(dir, 'out');
		mkdirSync(join(outDir, 'screenshots'), { recursive: true });
		writeFileSync(join(outDir, 'screenshots', 'story.png'), 'not a png');
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		// every entry still renders — one bad source never aborts the others (FR-053)
		for (const id of ['story', 'chips', 'top-instance', 'task-column', 'icon-frame', 'release-header', 'release', 'add-button', 'button']) {
			expect(html).toContain(`id="component-${id}"`);
		}
		const story = entrySection(html, 'story');
		expect(story).toContain('screenshot-failed');
		expect(story).not.toContain('<img');
		// a sibling entry with no screenshot on disk is missing, not failed, not aborted
		expect(entrySection(html, 'chips')).toContain('screenshot-missing');
	});

	it('styles.css unreadable at file level → exit 1, no page write (same code path as missing)', () => {
		// A directory where the file is expected — readFileSync throws (EISDIR), no chmod games
		// (chmod is not effective for some CI/root environments).
		const cwd = join(dir, 'styles-dir-cwd');
		mkdirSync(join(cwd, 'styles.css'), { recursive: true });
		const r = run([
			'--manifest', FIXTURE_MANIFEST,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(cwd, 'out'),
		], cwd);
		expect(r.code).toBe(1);
		expect(existsSync(join(cwd, 'out', 'index.html'))).toBe(false);
	});

	it('wrong-type Figma metadata (components is not an array) → exit 1, no page write', () => {
		const bad = join(dir, 'wrong-type-meta.json');
		writeFileSync(bad, JSON.stringify({ fileKey: 'AAAAAAAAAAAAAAAAAAAAAA', nodeId: '200:101', components: 'not-an-array' }));
		const r = run([
			'--manifest', FIXTURE_MANIFEST,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--figma', bad,
			'--out', join(dir, 'out'),
		]);
		expect(r.code).toBe(1);
		expect(existsSync(join(dir, 'out', 'index.html'))).toBe(false);
	});

	it('structural accessibility: semantic structure + keyboard-navigable anchors + alt on every screenshot <img>', () => {
		const outDir = join(dir, 'out');
		mkdirSync(join(outDir, 'screenshots'), { recursive: true });
		writeFileSync(join(outDir, 'screenshots', 'story.png'), PNG_BYTES);
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		const html = readFileSync(join(outDir, 'index.html'), 'utf8');
		// semantic structure
		expect(html).toContain('<header');
		expect(html).toContain('<nav');
		expect(html).toContain('<main');
		expect(html).toContain('<time');
		expect(html).toContain('lang="en"');
		// keyboard-navigable anchors: nav links and section ids resolve
		for (const id of ['story', 'chips', 'top-instance', 'task-column', 'icon-frame', 'release-header', 'release', 'add-button', 'button']) {
			expect(html).toContain(`<a href="#component-${id}">`);
			expect(html).toContain(`<section id="component-${id}"`);
		}
		// alt text on every referenced screenshot — never a silent image
		const imgs = html.match(/<img[^>]*>/g) ?? [];
		expect(imgs.length).toBeGreaterThan(0);
		for (const img of imgs) {
			expect(img).toMatch(/alt="[^"]+"/);
		}
		// no scripts — the page reads offline and needs no JS
		expect(html).not.toMatch(/<script/i);
		// NOTE: keyboard/visual/theme-respecting checks are manual (quickstart Scenario G) —
		// they are not green by default and are not asserted here.
	});
});

// ---- T019: determinism + idempotence gate (US6) ----
describe('catalog CLI — determinism + idempotence gate (US6 / T019)', () => {
	const generatorOutDir = (name: string): string => join(dir, name);

	function normalize(html: string): string {
		// The single isolated volatile region — the header generated-at (only the two
		// header regions carrying it). Everything else must stay byte-identical.
		return html
			.replace(/<meta name="generated-at" content="[^"]*">/g, '<meta name="generated-at" content="<GENERATED-AT>">')
			.replace(/(<p class="generated-at">generated <time datetime=")[^"]*(">)[^<]*(<\/time><\/p>)/g, '$1<GENERATED-AT>$2<GENERATED-AT>$3');
	}

	it('double run on identical inputs → byte-identical output except the single generated-at region', () => {
		const out1 = generatorOutDir('out-a');
		const out2 = generatorOutDir('out-b');
		const r1 = run(fixtureArgs(['--out', out1, '--figma', FIXTURE_METADATA]));
		const r2 = run(fixtureArgs(['--out', out2, '--figma', FIXTURE_METADATA]));
		expect(r1.code).toBe(0);
		expect(r2.code).toBe(0);
		const html1 = readFileSync(join(out1, 'index.html'), 'utf8');
		const html2 = readFileSync(join(out2, 'index.html'), 'utf8');
		expect(normalize(html1)).toBe(normalize(html2));
	});

	function hashFile(path: string): string {
		return createHash('sha256').update(readFileSync(path)).digest('hex');
	}

	function walk(dirPath: string): string[] {
		const files: string[] = [];
		for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
			const full = join(dirPath, entry.name);
			// A symlink would silently escape the fingerprint — refuse it instead.
			if (entry.isSymbolicLink()) throw new Error(`src/ must not contain symlinks: ${full}`);
			if (entry.isDirectory()) files.push(...walk(full));
			else if (entry.isFile()) files.push(full);
		}
		return files;
	}

	function sourceFingerprint(): string {
		const parts = [
			`manifest:${hashFile(FIXTURE_MANIFEST)}`,
			`state:${hashFile(FIXTURE_STATE)}`,
			`styles:${hashFile(join(REPO, 'styles.css'))}`,
		];
		for (const f of walk(join(REPO, 'src')).sort()) {
			parts.push(`${f.slice(REPO.length)}:${hashFile(f)}`);
		}
		return parts.join('\n');
	}

	it('sources unchanged after generation (manifest/state/styles.css/src/), git status unchanged, no other docs/ file touched', () => {
		const gitStatus = (): string => {
			const r = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' });
			return r.stdout.trim();
		};
		// The catalog page is a committed artifact (005); generation must
		// leave it untouched — fingerprint its contents, not its absence.
		const catalogDir = join(REPO, 'docs', 'design-system-catalog');
		const catalogFingerprint = (): string =>
			existsSync(catalogDir)
				? walk(catalogDir).sort().map((f) => `${f.slice(REPO.length)}:${hashFile(f)}`).join('\n')
				: '';
		const before = gitStatus();
		const fingerprintBefore = sourceFingerprint();
		const catalogBefore = catalogFingerprint();
		const r = run(fixtureArgs(['--figma', FIXTURE_METADATA]));
		expect(r.code).toBe(0);
		expect(sourceFingerprint()).toBe(fingerprintBefore);
		expect(gitStatus()).toBe(before);
		expect(catalogFingerprint()).toBe(catalogBefore);
	});

	it('no plugin import of sync/ (or the catalog) anywhere in src/ — grep rule', () => {
		const r = spawnSync('grep', ['-rE', "from ['\"].*sync/", 'src/'], { cwd: REPO, encoding: 'utf8' });
		expect(r.status).toBe(1); // exit 1 = zero matches — never a match, never an error
	});

	it('no npm run entry for the catalog in package.json — grep rule', () => {
		const pkgRaw = readFileSync(join(REPO, 'package.json'), 'utf8');
		expect(pkgRaw).not.toMatch(/catalog/);
		const scripts = (JSON.parse(pkgRaw) as { scripts?: Record<string, string> }).scripts ?? {};
		expect(Object.keys(scripts).some((k) => /catalog/i.test(k))).toBe(false);
	});

	it('zero-component manifest → exit 0 + valid page, re-verified as part of this gate', () => {
		const zero = join(dir, 'zero-gate.json');
		writeFileSync(zero, JSON.stringify({ version: '1', updatedAt: '2026-01-01T00:00:00.000Z', components: [] }));
		const r = run([
			'--manifest', zero,
			'--state', FIXTURE_STATE,
			'--preview-map', PREVIEW_MAP,
			'--out', join(dir, 'out-zero-gate'),
		]);
		expect(r.code).toBe(0);
		const out = JSON.parse(r.stdout);
		expect(out.entries).toBe(0);
		const html = readFileSync(join(dir, 'out-zero-gate', 'index.html'), 'utf8');
		expect(html).toContain('zero components');
	});
});
