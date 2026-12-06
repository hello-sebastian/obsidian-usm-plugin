/**
 * T005/T006 — pure catalog page model + HTML generation.
 *
 * The page model is pure (zero fs/network): manifest order canonical,
 * code-only (null-nodeId manifest entries) and metadata-only (Figma-only)
 * entries appended sorted by id, name collisions reported never merged,
 * stable anchors, zero-component valid page, generatedAt isolated to the
 * header region.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	anchorFor,
	attachPreviews,
	buildCatalogPage,
	CHROME_STYLE,
	escapeHtml,
	extractCodeStyles,
	type CatalogPage,
	type PreviewResult,
} from '../../../sync/domain/catalog.ts';
import type { Manifest } from '../../../sync/domain/manifest.ts';
import type { CatalogMetadata } from '../../../sync/domain/catalog.ts';

const FIXED_NOW = '2026-01-01T00:00:00.000Z';

function entry(overrides: Record<string, unknown> = {}) {
	return {
		id: 'story',
		name: 'Story',
		figmaNodeId: '200:101',
		codePaths: ['src/ui/story-card.ts'],
		variants: [],
		variantCoverage: 'full' as const,
		syncStatus: 'in-sync' as const,
		lastSyncedAt: '2026-01-01T00:00:00.000Z',
		...overrides,
	};
}

function manifest(components: ReturnType<typeof entry>[]): Manifest {
	return { version: '1', updatedAt: FIXED_NOW, components: components as Manifest['components'] };
}

const META: CatalogMetadata = {
	fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
	nodeId: '200:1',
	components: [
		{
			nodeId: '200:101',
			name: 'Story',
			kind: 'COMPONENT',
			nested: false,
			devModeUrl: 'https://www.figma.com/design/AAAAAAAAAAAAAAAAAAAAAA/Story?node-id=200-101',
		} as never,
		{
			nodeId: '200:200',
			name: 'Figma only',
			kind: 'COMPONENT',
			nested: false,
			devModeUrl: 'https://www.figma.com/design/AAAAAAAAAAAAAAAAAAAAAA/Figma%20only?node-id=200-200',
		} as never,
	],
};

describe('buildCatalogPage — ordering', () => {
	it('well-mapped manifest entries keep manifest order', () => {
		const m = manifest([entry({ id: 'story' }), entry({ id: 'chips', name: 'Chips', figmaNodeId: '200:102' })]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW });
		expect(page.entries.map((e) => e.id)).toEqual(['story', 'chips']);
		expect(page.entries.map((e) => e.order)).toEqual([0, 1]);
	});

	it('code-only (null-nodeId) + metadata-only entries appended sorted by id, labeled unmapped', () => {
		const m = manifest([
			entry({ id: 'alpha', name: 'Alpha', figmaNodeId: null }),
			entry({ id: 'beta', name: 'Beta', figmaNodeId: '200:101' }),
		]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW, metadata: META });
		// beta (well-mapped) first, alpha (unmapped) + Figma-only 200:200 appended sorted by id
		expect(page.entries.map((e) => e.id)).toEqual(['beta', '200:200', 'alpha']); // appended group sorted by id
		expect(page.entries.find((e) => e.id === 'alpha')?.status).toBe('unmapped');
		expect(page.entries.find((e) => e.id === 'alpha')?.warnings).toContain('missing-figma-node');
		expect(page.entries.find((e) => e.id === '200:200')?.status).toBe('unmapped');
		expect(page.entries.find((e) => e.id === '200:200')?.warnings).toContain('missing-code-path');
		expect(page.entries.find((e) => e.id === '200:200')?.figmaNodeId).toBe('200:200');
	});

	it('metadata-only entry never replaces or merges an existing manifest entry', () => {
		const m = manifest([entry({ id: 'story' })]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW, metadata: META });
		expect(page.entries.find((e) => e.id === 'story')).toBeDefined();
		expect(page.entries.find((e) => e.id === '200:200')).toBeDefined();
		expect(page.entries).toHaveLength(2);
	});
});

describe('buildCatalogPage — identity & collisions', () => {
	it('stable anchor: component-<id> verbatim, never derived from the display name', () => {
		expect(anchorFor('story')).toBe('component-story');
		expect(anchorFor('25:2036')).toBe('component-25:2036');
	});

	it('name collision reported as a page-level warning, never merged', () => {
		const m = manifest([
			entry({ id: 'a', name: 'Same' }),
			entry({ id: 'b', name: 'Same', figmaNodeId: '200:102' }),
		]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW });
		expect(page.entries.map((e) => e.id)).toEqual(['a', 'b']); // both present, not merged
		expect(page.warnings.length).toBeGreaterThanOrEqual(1);
		const collision = page.warnings.find((w) => w.includes('display-name-collision'));
		expect(collision).toBeDefined();
		expect(collision).toContain('a');
		expect(collision).toContain('b');
	});
});

describe('buildCatalogPage — generatedAt isolation', () => {
	it('generatedAt lives only in the page/header, never in per-component content', () => {
		const m = manifest([entry()]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW, metadata: META });
		expect(page.generatedAt).toBe(FIXED_NOW);
		expect(page.header.generatedAt).toBe(FIXED_NOW);
		expect(JSON.stringify(page.entries)).not.toContain(FIXED_NOW);
		expect(JSON.stringify(page.warnings)).not.toContain(FIXED_NOW);
	});

	it('two builds with identical inputs differ only by generatedAt', () => {
		const m = manifest([entry()]);
		const p1 = buildCatalogPage({ manifest: m, generatedAt: '2026-01-01T00:00:00.000Z', metadata: META });
		const p2 = buildCatalogPage({ manifest: m, generatedAt: '2026-06-15T09:30:00.000Z', metadata: META });
		expect(JSON.stringify(p1.entries)).toBe(JSON.stringify(p2.entries));
		expect(JSON.stringify(p1.warnings)).toBe(JSON.stringify(p2.warnings));
		expect(p1.generatedAt).not.toBe(p2.generatedAt);
	});
});

describe('buildCatalogPage — zero-component page', () => {
	it('zero components → valid page with explicit marker in warnings', () => {
		const m = manifest([]);
		const page = buildCatalogPage({ manifest: m, generatedAt: FIXED_NOW });
		expect(page.entries).toEqual([]);
		expect(page.warnings.some((w) => w.includes('zero components'))).toBe(true);
		expect(page.header.generatedAt).toBe(FIXED_NOW);
	});
});

describe('buildCatalogPage — header + config', () => {
	it('header states what the page is, provenance labels, vocabulary, not-verified', () => {
		const page = buildCatalogPage({
			manifest: manifest([entry()]),
			generatedAt: FIXED_NOW,
			manifestLabel: 'design-system.map.json',
			stateLabel: 'sync-state.json',
			metadataLabel: null,
		});
		expect(page.header.what).toBeTruthy();
		expect(page.header.generatedFrom.manifest).toBe('design-system.map.json');
		expect(page.header.generatedFrom.state).toBe('sync-state.json');
		expect(page.header.vocabulary.length).toBeGreaterThan(0);
		// honest content — only what is genuinely not wired/verified (preview/comparison/screenshot/sync are all wired)
		expect(page.header.notVerified).toEqual([
			'no Figma fetch — metadata enters session-side only',
			'preview theme — Obsidian variables shimmed by the catalog with approximate default values (see docs/catalog.md)',
		]);
	});

	it('notVerified comes through buildCatalogPage when the caller passes it explicitly', () => {
		const page = buildCatalogPage({
			manifest: manifest([entry()]),
			generatedAt: FIXED_NOW,
			notVerified: ['only this'],
		});
		expect(page.header.notVerified).toEqual(['only this']);
	});
});

describe('escapeHtml', () => {
	it('escapes the five HTML-significant characters', () => {
		expect(escapeHtml(`<script>"x" & 'y'</script>`)).toBe(
			'&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;',
		);
	});
});

describe('figmaReference derivation', () => {
	it('well-mapped manifest entry carries source figma + nodeId + devModeUrl', () => {
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW, metadata: META });
		const ref = page.entries[0]?.figmaReference;
		expect(ref?.source).toBe('figma');
		expect(ref?.nodeId).toBe('200:101');
		expect(ref?.devModeUrl).toBe('https://www.figma.com/design/AAAAAAAAAAAAAAAAAAAAAA/Story?node-id=200-101');
	});

	it('null-nodeId entry → missing-figma-node, honestly null', () => {
		const page = buildCatalogPage({ manifest: manifest([entry({ figmaNodeId: null })]), generatedAt: FIXED_NOW });
		const ref = page.entries[0]?.figmaReference;
		expect(ref?.source).toBe('missing-figma-node');
		expect(ref?.nodeId).toBeNull();
		expect(ref?.devModeUrl).toBeNull();
	});

	it('variantCoverage passed through verbatim; non-full coverage with variants adds variant-coverage-gap warning', () => {
		const page = buildCatalogPage({
			manifest: manifest([entry({
				variants: [{ kind: 'state', axis: 'State', values: ['Default', 'Hover'], figmaAxisIds: [], codeRepresentation: 'CSS' }],
				variantCoverage: 'partial',
			})]),
			generatedAt: FIXED_NOW,
		});
		expect(page.entries[0]?.variantCoverage).toBe('partial');
		expect(page.entries[0]?.warnings).toContain('variant-coverage-gap');
	});

	it('duplicates surface as duplicate-node-id warnings', () => {
		const dup = { nodeId: '25:2036', pairedWith: '25:2040', note: 'duplicate Chevron Backward' };
		const page = buildCatalogPage({
			manifest: manifest([entry({ duplicates: [dup] })]),
			generatedAt: FIXED_NOW,
		});
		expect(page.entries[0]?.warnings.some((w) => w.startsWith('duplicate-node-id'))).toBe(true);
	});
});

describe('CatalogPage type smoke', () => {
	it('page round-trips through JSON', () => {
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW });
		const parsed = JSON.parse(JSON.stringify(page)) as CatalogPage;
		expect(parsed.entries).toHaveLength(1);
	});
});

// ---- T006: HTML generation ----
import { renderPage } from '../../../sync/domain/catalog.ts';

const STYLES = ".usm-story-card { display: flex; }\n.usm-add-btn { padding: 4px; }\n";

function samplePage(generatedAt = FIXED_NOW) {
	return buildCatalogPage({
		manifest: manifest([entry()]),
		generatedAt,
		manifestLabel: 'design-system.map.json',
		stateLabel: 'sync-state.json',
		metadataLabel: null,
	});
}

describe('renderPage — markup safety', () => {
	it('component name with HTML markup is inserted as escaped text, never as markup', () => {
		const page = buildCatalogPage({
			manifest: manifest([entry({ name: '<script>alert("xss")</script> & "quoted"' })]),
			generatedAt: FIXED_NOW,
		});
		const html = renderPage(page, STYLES);
		expect(html).not.toContain('<script>alert');
		expect(html).toContain('&lt;script&gt;');
	});

	it('output contains no <script>, <iframe>, event handlers, or javascript: URLs', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html).not.toMatch(/<script/i);
		expect(html).not.toMatch(/<iframe/i);
		expect(html).not.toMatch(/\son[a-z]+\s*=/i);
		expect(html).not.toMatch(/javascript:/i);
	});

	it('page embeds only the chrome <style> block + the inlined plugin styles.css', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html.match(/<style/gi)).toHaveLength(2);
		expect(html).toContain(STYLES);
	});
});

describe('renderPage — structure', () => {
	it('section carries id/data-anchor/data-component-id/data-status/data-verdict', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html).toContain('id="component-story"');
		expect(html).toContain('data-anchor="component-story"');
		expect(html).toContain('data-component-id="story"');
		expect(html).toContain('data-status="in-sync"');
		expect(html).toContain('data-verdict=');
	});

	it('zero-component page carries the explicit marker', () => {
		const page = buildCatalogPage({ manifest: manifest([]), generatedAt: FIXED_NOW });
		const html = renderPage(page, STYLES);
		expect(html).toContain('zero components');
	});

	it('entry header shows name, stable id, code location, product status, figma reference, variant coverage', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html).toContain('Story');
		expect(html).toContain('story');
		expect(html).toContain('src/ui/story-card.ts');
		expect(html).toContain('unknown'); // productStatus
		expect(html).toContain('full'); // variantCoverage
		expect(html).toContain('200:101'); // linked Figma reference carries the node id
	});

	it('no absolute paths or environment hostnames', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html).not.toMatch(/\/Users\//);
		expect(html).not.toMatch(/file:\/\//);
		expect(html).not.toMatch(/localhost|127\.0\.0\.1/);
		expect(html).not.toMatch(/C:\\/);
	});

	it('UTF-8-clean single-newline-ending output with no CR', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html.endsWith('\n')).toBe(true);
		expect(html).not.toContain('\r');
	});
});

describe('renderPage — determinism', () => {
	it('two builds differ only by generatedAt', () => {
		const htmlA = renderPage(samplePage('2026-01-01T00:00:00.000Z'), STYLES);
		const htmlB = renderPage(samplePage('2026-06-15T09:30:00.000Z'), STYLES);
		expect(htmlA.replaceAll('2026-01-01T00:00:00.000Z', '<G>')).toBe(htmlB.replaceAll('2026-06-15T09:30:00.000Z', '<G>'));
	});

	it('generatedAt appears only in the meta tag + header region, never in an entry section', () => {
		const html = renderPage(samplePage(), STYLES);
		const section = html.slice(html.indexOf('<main>'));
		expect(section).not.toContain(FIXED_NOW);
	});
});

// ---- review fixes: scheme guard + findings surfacing ----
describe('CHROME_STYLE shim (FR-021 — render the real stylesheet with documented defaults)', () => {
	// The shim contract is derived from the stylesheet, never hand-listed:
	// every non---usm variable styles.css references must be defined in :root.
	const css = readFileSync(join(process.cwd(), 'styles.css'), 'utf8');
	const referenced = Array.from(new Set(
		[...css.matchAll(/var\((--[\w-]+)/g)]
			.map((m) => m[1])
			.filter((v): v is string => typeof v === 'string' && !v.startsWith('--usm-'))
	)).sort();

	it('defines every non---usm variable styles.css references (light :root)', () => {
		const light = CHROME_STYLE.slice(0, CHROME_STYLE.indexOf('@media (prefers-color-scheme: dark)'));
		for (const v of referenced) {
			expect(light).toContain(`${v}:`);
		}
	});

	it('derives a non-empty, non-usm set from styles.css (sanity)', () => {
		expect(referenced.length).toBeGreaterThan(0);
		expect(referenced.every((v) => !v.startsWith('--usm-'))).toBe(true);
	});

	it('dark override defines the color variables and differs from light', () => {
		const dark = CHROME_STYLE.slice(CHROME_STYLE.indexOf('@media (prefers-color-scheme: dark)'));
		const light = CHROME_STYLE.slice(0, CHROME_STYLE.indexOf('@media (prefers-color-scheme: dark)'));
		for (const v of ['--background-primary', '--background-primary-alt', '--background-secondary', '--background-modifier-border', '--background-modifier-hover', '--text-normal', '--text-muted', '--text-faint', '--interactive-accent', '--link-color']) {
			expect(dark).toContain(`${v}:`);
		}
		const val = (block: string, v: string) => new RegExp(`${v}:\\s*([^;\\n]+)`).exec(block)?.[1]?.trim();
		expect(val(light, '--background-primary')).toBeDefined();
		expect(val(dark, '--background-primary')).toBeDefined();
		expect(val(dark, '--background-primary')).not.toBe(val(light, '--background-primary'));
		expect(val(dark, '--text-normal')).not.toBe(val(light, '--text-normal'));
		// spacing/fonts are not repeated in dark — they do not change per theme
		expect(dark).not.toContain('--size-4-1');
		expect(dark).not.toContain('--font-small');
	});

	it('keeps exactly one style-neutral chrome: 2 <style> blocks remain in the output (1 chrome + 1 plugin styles.css)', () => {
		const html = renderPage(samplePage(), STYLES);
		expect((html.match(/<style/g) ?? []).length).toBe(2);
		expect(html).toContain('--background-secondary:');
	});

	it('header notes the shim honestly — never presented as pixel-perfect Obsidian', () => {
		const html = renderPage(samplePage(), STYLES);
		expect(html).toContain('not verified:');
		expect(html).toContain('Obsidian variables shimmed');
	});
});

describe('figmaReference — scheme guard (review round 1)', () => {
	it('a javascript: devModeUrl is rejected at the generator boundary, never rendered as an href', () => {
		const poisoned: CatalogMetadata = {
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [
				{ nodeId: '200:101', name: 'Story', kind: 'COMPONENT', nested: false, devModeUrl: 'javascript:alert(1)' } as never,
			],
		};
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW, metadata: poisoned });
		expect(page.entries[0]?.figmaReference.devModeUrl).toBeNull();
		const html = renderPage(page, STYLES);
		expect(html).not.toMatch(/href="javascript:/i);
	});

	it('an explicit https devModeUrl is preserved', () => {
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW, metadata: META });
		expect(page.entries[0]?.figmaReference.devModeUrl).toBe(META.components[0]?.devModeUrl);
	});
});

describe('buildCatalogPage — validator findings surfaced (review round 1)', () => {
	it('findings from the CLI are rendered as page-level warnings, sorted, never dropped', () => {
		const page = buildCatalogPage({
			manifest: manifest([entry()]),
			generatedAt: FIXED_NOW,
			findings: ['missing-code-path: Story: no codePaths glob resolves', 'duplicate-node-id: 25:2036 shared by icon-frame'],
		});
		expect(page.warnings).toContain('missing-code-path: Story: no codePaths glob resolves');
		expect(page.warnings).toContain('duplicate-node-id: 25:2036 shared by icon-frame');
	});
});

// ---- T009: preview region (US2) — real extracted markup, honest fallbacks ----
describe('renderPage — preview region (T009)', () => {
	const CONTEXT = { variant: 'default', state: 'default', theme: 'unspecified', locale: 'en', viewport: 'default' };

	function renderedPreview(overrides: Partial<PreviewResult> = {}): PreviewResult {
		return {
			state: 'rendered',
			nondeterministic: false,
			markup: '<div class="usm-story-card">Fixture Story</div>',
			reason: null,
			error: null,
			context: CONTEXT,
			variants: [{ variant: 'default', markup: '<div class="usm-story-card">Fixture Story</div>' }],
			...overrides,
		};
	}

	function pageWithPreview(preview: PreviewResult | null) {
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW });
		if (preview === null) return page;
		return attachPreviews(page, new Map([['story', preview]]));
	}

	it('rendered preview embeds the extracted markup inside a figure with a labeled figcaption', () => {
		const html = renderPage(pageWithPreview(renderedPreview()), STYLES);
		expect(html).toContain('<figure class="preview">');
		expect(html).toContain('<figcaption>');
		expect(html).toContain('<div class="usm-story-card">Fixture Story</div>');
		expect(html).toContain('state: default'); // honest context carried with the figure
	});

	it('nondeterministic render carries the marker, never a reproducibility claim', () => {
		const html = renderPage(pageWithPreview(renderedPreview({ nondeterministic: true })), STYLES);
		expect(html).toContain('nondeterministic — never claimed reproducible');
	});

	it('fallback states render an explicit marker with a reason — never fabricated markup', () => {
		const reason = 'Button is dialogs-based (Modal runtime)';
		for (const state of ['preview-unavailable', 'preview-error', 'renders-nothing'] as const) {
			const html = renderPage(pageWithPreview(renderedPreview({
				state,
				nondeterministic: false,
				markup: null,
				reason,
				variants: [],
			})), STYLES);
			expect(html).toContain(`data-state="${state}"`);
			expect(html).toContain('Button is dialogs-based');
			expect(html).not.toContain('<figure class="preview">');
		}
	});

	it('a hidden variant count is reported via a +N more marker', () => {
		const html = renderPage(pageWithPreview(renderedPreview({ hiddenVariantCount: 2 })), STYLES);
		expect(html).toContain('+2 more');
	});

	it('null preview renders the honest not-wired placeholder', () => {
		const html = renderPage(pageWithPreview(null), STYLES);
		expect(html).toContain('live preview: not wired');
	});

	it('attachPreviews leaves entries without a matching preview key untouched', () => {
		const page = buildCatalogPage({ manifest: manifest([entry()]), generatedAt: FIXED_NOW });
		const next = attachPreviews(page, new Map([['unknown', renderedPreview()]]));
		expect(next.entries[0]?.preview).toBeNull();
	});

	it('hiddenVariantCount: 0 renders no +N more marker', () => {
		const html = renderPage(pageWithPreview(renderedPreview({ hiddenVariantCount: 0 })), STYLES);
		expect(html).not.toContain(' more<');
	});
});

// ---- T011: code-side style extraction (US3) — real declarations with provenance ----
describe('extractCodeStyles (T011)', () => {
	const CSS = [
		':root {',
		'	--test-blue: #2b6cb0;',
		'}',
		'',
		'.usm-card {',
		'	background-color: #2b6cb0;',
		'	color: var(--test-blue);',
		'	padding: 8px 12px;',
		'	font-size: 14px;',
		'}',
		'',
		'.usm-unrelated {',
		'	color: red;',
		'}',
	].join('\n');

	it('captures hex/token/shorthand/longhand declarations for the component class', () => {
		const out = extractCodeStyles(CSS, ['usm-card']);
		const byProperty = new Map(out.declarations.map((d) => [d.property, d]));
		expect(byProperty.get('background-color')?.value).toBe('#2b6cb0'); // hex literal
		expect(byProperty.get('color')?.value).toBe('var(--test-blue)'); // token reference
		expect(byProperty.get('padding')?.value).toBe('8px 12px'); // shorthand
		expect(byProperty.get('font-size')?.value).toBe('14px'); // longhand
		// only the component class is matched — .usm-unrelated never appears
		expect(out.declarations.some((d) => d.selector.includes('usm-unrelated'))).toBe(false);
		// provenance: original selector + 1-based line number
		expect(byProperty.get('background-color')?.selector).toBe('.usm-card');
		expect(byProperty.get('background-color')?.line).toBe(6);
	});

	it('resolves var(--…) via stylesheet custom-prop definitions → { token, resolvedValue }', () => {
		const out = extractCodeStyles(CSS, ['usm-card']);
		const color = out.declarations.find((d) => d.property === 'color');
		expect(color?.token).toBe('--test-blue');
		expect(color?.resolvedValue).toBe('#2b6cb0');
		// plain declarations carry no token and no resolved value
		const hex = out.declarations.find((d) => d.property === 'background-color');
		expect(hex?.token).toBeNull();
		expect(hex?.resolvedValue).toBeNull();
	});

	it('broken/cyclic tokens → resolvedValue null (never match), token shown literally', () => {
		const css = [
			':root {',
			'	--a: var(--b);',
			'	--b: var(--a);',
			'	--missing: var(--nope);',
			'}',
			'.usm-card {',
			'	color: var(--a);',
			'	padding: var(--missing);',
			'}',
		].join('\n');
		const out = extractCodeStyles(css, ['usm-card']);
		const color = out.declarations.find((d) => d.property === 'color');
		expect(color?.token).toBe('--a');
		expect(color?.resolvedValue).toBeNull(); // cyclic — unknown
		const padding = out.declarations.find((d) => d.property === 'padding');
		expect(padding?.token).toBe('--missing');
		expect(padding?.resolvedValue).toBeNull(); // missing token — unknown
	});

	it('@media blocks are never parsed as declarations — listed as unparsed rules', () => {
		const css = [
			'.usm-card {',
			'	color: red;',
			'}',
			'@media (max-width: 480px) {',
			'	.usm-card {',
			'		color: blue;',
			'	}',
			'}',
		].join('\n');
		const out = extractCodeStyles(css, ['usm-card']);
		// the top-level .usm-card rule is captured …
		expect(out.declarations.some((d) => d.property === 'color' && d.value === 'red')).toBe(true);
		// … the @media block is NOT parsed into declarations — it is listed honestly
		expect(out.declarations.some((d) => d.value === 'blue')).toBe(false);
		expect(out.unparsed.length).toBeGreaterThan(0);
		expect(out.unparsed[0]?.header).toContain('@media');
		expect(out.unparsed[0]?.line).toBe(4);
	});

	it('unparsed rule with an unparseable body segment is listed, never dropped', () => {
		const css = [
			'.usm-card {',
			'	color: red;',
			'	broken-declaration-without-colon',
			'}',
		].join('\n');
		const out = extractCodeStyles(css, ['usm-card']);
		expect(out.declarations.some((d) => d.property === 'color')).toBe(true);
		expect(out.unparsed.some((u) => u.header.includes('.usm-card'))).toBe(true);
	});
});
