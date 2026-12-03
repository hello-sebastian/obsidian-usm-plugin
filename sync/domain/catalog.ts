/**
 * `sync/domain/catalog.ts` — pure page-model layer for the design-system catalog.
 *
 * Zero fs/network: manifest + session-side metadata enter as values; the page
 * model (ordering, identity, collisions, header, zero-component) is assembled
 * here. HTML generation lives in this file too (T006); the CLI (sync/scripts/
 * catalog.ts) is the only consumer. Nothing in this module is imported by the
 * plugin.
 *
 * Ordering (FR-011/FR-062, research R-11): manifest order is canonical for
 * manifest entries that carry a figmaNodeId. Code-only entries (manifest
 * entries with `figmaNodeId: null`) and metadata-only entries (components in
 * the session-side metadata with no manifest counterpart) are appended after
 * the canonical entries, sorted by id, each labeled with its discovered
 * status — never merged, never silently reordered.
 */
import type { ComponentEntry, Duplicate, Manifest, VariantCoverage } from './manifest.ts';

/** Stable anchor for an entry — never derived from the display name. */
export function anchorFor(id: string): string {
	return `component-${id}`;
}

/** Escape the five HTML-significant characters (every component/note-derived string is escaped). */
export function escapeHtml(s: string): string {
	return s
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

export interface CatalogMetadataComponent {
	readonly nodeId: string;
	readonly name: string;
	readonly kind?: string;
	readonly nested?: unknown;
	readonly devModeUrl?: string;
}

export interface CatalogMetadata {
	readonly fileKey: string;
	readonly nodeId: string;
	readonly components: readonly CatalogMetadataComponent[];
}

export type FigmaReferenceSource = 'figma' | 'missing-figma-node' | 'unmapped';

export interface FigmaReference {
	readonly source: FigmaReferenceSource;
	readonly nodeId: string | null;
	readonly devModeUrl: string | null;
}

export type CatalogEntryStatus = 'in-sync' | 'out-of-date' | 'unmapped' | 'unknown';

/** Render context carried alongside a preview (E-6): recorded per render, never invented. */
export interface PreviewContext {
	readonly variant: string;
	readonly state: string;
	readonly theme: string;
	readonly locale: string;
	readonly viewport: string;
}

/** One inline preview variant (the default plus any recorded variant selectors that matched). */
export interface PreviewVariant {
	readonly variant: string;
	readonly markup: string;
}

export type PreviewState = 'rendered' | 'preview-unavailable' | 'preview-error' | 'renders-nothing';

/**
 * What the preview stage produced for one entry (E-6). `markup` is the
 * sanitized default-variant sub-tree — only ever set when `state === 'rendered'`.
 * `hiddenVariantCount` counts matched variants dropped by the CLI's inline cap;
 * absent or 0 means none were hidden (the page never drops silently).
 */
export interface PreviewResult {
	readonly state: PreviewState;
	readonly nondeterministic: boolean;
	readonly markup: string | null;
	readonly reason: string | null;
	readonly error: string | null;
	readonly context: PreviewContext;
	readonly variants: readonly PreviewVariant[];
	readonly hiddenVariantCount?: number;
}

export interface CatalogEntry {
	readonly id: string;
	readonly name: string;
	readonly status: CatalogEntryStatus;
	readonly productStatus: 'unknown';
	readonly variantCoverage: VariantCoverage;
	readonly codeLocation: readonly string[];
	readonly figmaNodeId: string | null;
	readonly figmaReference: FigmaReference;
	readonly warnings: readonly string[];
	readonly order: number;
	/** Attached by the CLI after rendering; null until then. */
	readonly preview: PreviewResult | null;
}

export interface CatalogHeader {
	readonly what: string;
	readonly generatedAt: string;
	readonly generatedFrom: {
		readonly manifest: string;
		readonly state: string;
		readonly metadata: string | null;
	};
	readonly vocabulary: readonly string[];
	readonly notVerified: readonly string[];
}

export interface CatalogPage {
	readonly generatedAt: string;
	readonly entries: readonly CatalogEntry[];
	readonly warnings: readonly string[];
	readonly header: CatalogHeader;
}

export interface CatalogPageInput {
	readonly manifest: Manifest;
	/** Session-side metadata (optional — absent → all Figma-side values honestly unknown). */
	readonly metadata?: CatalogMetadata | null;
	/** The single isolated volatile field; the caller owns its value. */
	readonly generatedAt: string;
	/** Provenance labels (basename-only; never absolute paths). */
	readonly manifestLabel?: string;
	readonly stateLabel?: string;
	readonly metadataLabel?: string | null;
	/** Honest "what this page does not verify" list; defaults to the phase-skeleton list. */
	readonly notVerified?: readonly string[];
	/** Non-fatal findings from the manifest validator (e.g. missing-code-path, duplicate-node-id); rendered as page-level warnings. */
	readonly findings?: readonly string[];
}

const VOCABULARY = [
	'in-sync',
	'out-of-date',
	'unmapped',
	'unknown',
	'missing-figma-node',
	'missing-code-path',
	'manifest-hash-mismatch',
	'variant-coverage-gap',
	'duplicate-node-id',
	'unmapped-entry',
	'unknown-variant-axis',
	'match',
	'mismatch',
	'not-applicable',
	'missing-in-code',
	'missing-in-figma',
	'not-comparable',
] as const;

const SKELETON_NOT_VERIFIED = [
	'live preview (US2 — not wired in this phase)',
	'parameter-by-parameter comparison (US3 — not wired in this phase)',
	'screenshot provenance (US4 — not wired in this phase)',
	'sync-date / stale wiring (US5 — not wired in this phase)',
	'no Figma fetch — metadata enters session-side only',
] as const;

function devModeUrlFor(fileKey: string, nodeId: string): string {
	return `https://www.figma.com/design/${fileKey}?node-id=${nodeId.replace(/:/g, '-')}`;
}

function metadataByNodeId(metadata: CatalogMetadata | null | undefined): Map<string, CatalogMetadataComponent> {
	const map = new Map<string, CatalogMetadataComponent>();
	for (const comp of metadata?.components ?? []) {
		if (comp && typeof comp.nodeId === 'string' && !map.has(comp.nodeId)) map.set(comp.nodeId, comp);
	}
	return map;
}

function entryWarnings(c: ComponentEntry | null): string[] {
	const warnings: string[] = [];
	if (c === null) {
		warnings.push('missing-code-path');
		return warnings;
	}
	if (c.figmaNodeId === null) warnings.push('missing-figma-node');
	for (const d of c.duplicates ?? []) warnings.push(`duplicate-node-id: ${d.nodeId}`);
	if (c.variants.length > 0 && c.variantCoverage !== 'full') warnings.push('variant-coverage-gap');
	return warnings;
}

function safeHttpsUrl(u: string | undefined | null): string | null {
	if (!u) return null;
	// Only https URLs may be rendered as hrefs — the input is session-side and
	// never trusted; a poisoned scheme degrades to no link, never a javascript: href.
	return u.startsWith('https://') ? u : null;
}

function figmaReferenceFor(
	nodeId: string | null,
	metadata: CatalogMetadata | null | undefined,
): FigmaReference {
	if (nodeId === null) {
		return { source: 'missing-figma-node', nodeId: null, devModeUrl: null };
	}
	const meta = metadataByNodeId(metadata).get(nodeId);
	const explicit = meta?.devModeUrl;
	if (explicit !== undefined) {
		return { source: 'figma', nodeId, devModeUrl: safeHttpsUrl(explicit) };
	}
	const derived = metadata ? devModeUrlFor(metadata.fileKey, nodeId) : null;
	return { source: 'figma', nodeId, devModeUrl: derived };
}

function entryOf(c: ComponentEntry, order: number, metadata: CatalogMetadata | null | undefined): CatalogEntry {
	const reference = figmaReferenceFor(c.figmaNodeId, metadata);
	const isUnmapped = c.figmaNodeId === null;
	return {
		id: c.id,
		name: c.name,
		status: isUnmapped ? 'unmapped' : c.syncStatus,
		productStatus: 'unknown',
		variantCoverage: c.variantCoverage,
		codeLocation: [...c.codePaths],
		figmaNodeId: c.figmaNodeId,
		figmaReference: reference,
		warnings: entryWarnings(c),
		order,
		preview: null,
	};
}

function metadataOnlyEntry(comp: CatalogMetadataComponent, order: number, metadata: CatalogMetadata | null | undefined): CatalogEntry {
	return {
		id: comp.nodeId,
		name: comp.name,
		status: 'unmapped',
		productStatus: 'unknown',
		variantCoverage: 'none',
		codeLocation: [],
		figmaNodeId: comp.nodeId,
		figmaReference: figmaReferenceFor(comp.nodeId, metadata),
		warnings: entryWarnings(null),
		order,
		preview: null,
	};
}

/**
 * Build the page model. Entries: well-mapped manifest entries in manifest
 * order; code-only (null-nodeId) + metadata-only entries appended sorted by id.
 */
/**
 * Attach preview results to entries (pure — never mutates, never fetches).
 * Entries without a matching preview key keep their null preview (the skeleton
 * state); the CLI never silently drops a rendered preview.
 */
export function attachPreviews(
	page: CatalogPage,
	previews: ReadonlyMap<string, PreviewResult>,
): CatalogPage {
	return {
		...page,
		entries: page.entries.map((e) => {
			const preview = previews.get(e.id);
			return preview === undefined ? e : { ...e, preview };
		}),
	};
}

export function buildCatalogPage(input: CatalogPageInput): CatalogPage {
	const { manifest, metadata = null, generatedAt } = input;
	const metaMap = metadataByNodeId(metadata);
	const manifestNodeIds = new Set(manifest.components.filter((c) => c.figmaNodeId !== null).map((c) => c.figmaNodeId as string));

	const canonical = manifest.components.filter((c) => c.figmaNodeId !== null);
	const codeOnly = manifest.components.filter((c) => c.figmaNodeId === null);
	const metadataOnly = (metadata?.components ?? [])
		.filter((comp) => comp && typeof comp.nodeId === 'string' && !manifestNodeIds.has(comp.nodeId))
		.filter((comp, index, arr) => arr.findIndex((c) => c.nodeId === comp.nodeId) === index);

	const appended = [
		...codeOnly.map((c) => ({ key: c.id, kind: 'manifest' as const, comp: c, meta: null })),
		...metadataOnly.map((comp) => ({ key: comp.nodeId, kind: 'metadata' as const, comp: undefined as ComponentEntry | undefined, meta: comp })),
	];
	appended.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

	const entries: CatalogEntry[] = [];
	let order = 0;
	for (const c of canonical) entries.push(entryOf(c, order++, metadata));
	for (const item of appended) {
		if (item.kind === 'manifest' && item.comp) entries.push(entryOf(item.comp, order++, metadata));
		else if (item.meta) entries.push(metadataOnlyEntry(item.meta, order++, metadata));
	}

	const warnings: string[] = [];
	// display-name collisions — reported, never merged
	const byName = new Map<string, string[]>();
	for (const e of entries) {
		const ids = byName.get(e.name) ?? [];
		ids.push(e.id);
		byName.set(e.name, ids);
	}
	for (const [name, ids] of byName) {
		if (ids.length > 1) {
			warnings.push(`display-name-collision: "${name}" — ${ids.join(', ')} (reported, never merged)`);
		}
	}

	// validator findings — surfaced, never silently dropped
	for (const f of input.findings ?? []) warnings.push(f);
	warnings.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	// zero-component marker
	if (entries.length === 0) warnings.unshift('zero components');

	const header: CatalogHeader = {
		what: 'Design system catalog — deterministic coded-component inventory',
		generatedAt,
		generatedFrom: {
			manifest: input.manifestLabel ?? 'design-system.map.json',
			state: input.stateLabel ?? 'sync-state.json',
			metadata: input.metadataLabel ?? null,
		},
		vocabulary: VOCABULARY,
		notVerified: input.notVerified ?? SKELETON_NOT_VERIFIED,
	};

	return { generatedAt, entries, warnings, header };
}

// ---- T006: HTML generation (pure; styles.css inlined verbatim) ----

/** The generator-owned chrome <style> block — the plugin's real styles are inlined verbatim below it. */
export const CHROME_STYLE = `:root {
	color-scheme: light dark;
	--catalog-bg: white;
	--catalog-fg: #1a1a1a;
	--catalog-border: #d8d8d8;
	--catalog-muted: #6b6b6b;
	--catalog-accent: #0066cc;
}
@media (prefers-color-scheme: dark) {
	:root {
		--catalog-bg: #1a1a1a;
		--catalog-fg: #e8e8e8;
		--catalog-border: #3a3a3a;
		--catalog-muted: #a8a8a8;
		--catalog-accent: #5aa9ff;
	}
}
* { box-sizing: border-box; }
body {
	margin: 0;
	background: var(--catalog-bg);
	color: var(--catalog-fg);
	font-family: system-ui, -apple-system, Segoe UI, sans-serif;
	font-size: 14px;
	line-height: 1.5;
}
header, nav, main { max-width: 960px; margin: 0 auto; padding: 0 16px; }
header { padding-top: 24px; border-bottom: 1px solid var(--catalog-border); }
header h1 { font-size: 1.4rem; margin: 0 0 4px; }
header .generated-at { color: var(--catalog-muted); font-size: 0.8rem; margin: 2px 0 8px; }
header .generated-from { color: var(--catalog-muted); font-size: 0.8rem; }
header .note-list { color: var(--catalog-muted); font-size: 0.8rem; }
header dl { font-size: 0.85rem; }
header dl div { display: flex; gap: 8px; }
header dt { color: var(--catalog-muted); min-width: 120px; }
nav { padding: 12px 16px; border-bottom: 1px solid var(--catalog-border); }
nav a { display: inline-block; margin: 0 8px 8px 0; padding: 2px 8px; border: 1px solid var(--catalog-border); border-radius: 12px; color: var(--catalog-fg); text-decoration: none; font-size: 0.85rem; }
nav a:hover { border-color: var(--catalog-accent); }
main { padding: 16px; }
section { border: 1px solid var(--catalog-border); border-radius: 8px; padding: 16px; margin: 16px 0; scroll-margin-top: 8px; }
section h2 { margin: 0 0 2px; font-size: 1.1rem; }
section .id-badge { color: var(--catalog-muted); font-size: 0.8rem; margin-bottom: 8px; }
section h3 { font-size: 0.95rem; margin: 14px 0 4px; color: var(--catalog-muted); text-transform: uppercase; letter-spacing: 0.04em; }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--catalog-border); }
th { color: var(--catalog-muted); font-weight: 600; }
.code-location code { background: rgba(127,127,127,0.12); padding: 1px 5px; border-radius: 4px; font-size: 0.85rem; }
.figma-ref a { color: var(--catalog-accent); }
.placeholder { color: var(--catalog-muted); font-style: italic; border: 1px dashed var(--catalog-border); border-radius: 6px; padding: 12px; margin: 8px 0; }
.preview { margin: 8px 0; border: 1px solid var(--catalog-border); border-radius: 8px; overflow: hidden; }
.preview figcaption { padding: 6px 12px; font-size: 0.8rem; color: var(--catalog-muted); background: var(--catalog-bg); border-bottom: 1px solid var(--catalog-border); }
.preview-frame { padding: 16px; overflow-x: auto; }
.preview-fallback { border: 1px dashed var(--catalog-border); border-radius: 8px; padding: 12px; margin: 8px 0; color: var(--catalog-muted); }
.preview-fallback p { margin: 0; }
.preview-marker { border: 1px solid var(--catalog-accent); border-radius: 6px; color: var(--catalog-fg); padding: 8px 12px; margin: 8px 0; font-size: 0.85rem; }
.more-variants { color: var(--catalog-muted); font-size: 0.85rem; margin: 8px 0; }
.warnings { font-size: 0.85rem; }
.warnings li { color: var(--catalog-fg); }
.zero-components { text-align: center; color: var(--catalog-muted); border: 1px dashed var(--catalog-border); border-radius: 8px; padding: 32px; margin: 16px 0; }
`;

function renderEntryHeader(entry: CatalogEntry): string {
	const ref = entry.figmaReference;
	const refText = ref.source === 'figma'
		? escapeHtml(`Figma — ${ref.nodeId ?? 'unknown'}`)
		: escapeHtml(ref.source); // missing-figma-node / unmapped
	const refLink = ref.source === 'figma' && ref.devModeUrl
		? `<a href="${escapeHtml(ref.devModeUrl)}">${refText}</a>`
		: `<span class="figma-ref">${refText}</span>`;
	const codeLocation = entry.codeLocation.length > 0
		? entry.codeLocation.map((p) => `<code>${escapeHtml(p)}</code>`).join(' ')
		: '<span class="placeholder">no code paths recorded</span>';
	return `<h2>${escapeHtml(entry.name)}</h2>
<div class="id-badge">id: <code>${escapeHtml(entry.id)}</code></div>
<dl>
<div><dt>product status</dt><dd>${escapeHtml(entry.productStatus)}</dd></div>
<div><dt>status</dt><dd>${escapeHtml(entry.status)}</dd></div>
<div><dt>variant coverage</dt><dd>${escapeHtml(entry.variantCoverage)}</dd></div>
<div><dt>code location</dt><dd class="code-location">${codeLocation}</dd></div>
<div><dt>figma reference</dt><dd>${refLink}</dd></div>
</dl>`;
}

function renderWarnings(warnings: readonly string[]): string {
	if (warnings.length === 0) return '<p class="placeholder">no warnings</p>';
	return `<ul class="warnings">${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`;
}

/**
 * Render the live-preview region (US2). A rendered preview is a `<figure>` per
 * shown variant with a `<figcaption>` carrying the honest alt-label context
 * (variant + state + theme + locale + viewport); a `nondeterministic` marker
 * is shown whenever the render could not be made reproducible — never claimed
 * reproducible. Every non-rendered state renders an explicit marker with its
 * reason — never a fabricated image.
 */
function renderPreviewRegion(preview: PreviewResult | null): string {
	if (preview === null) {
		return '<h3>live preview</h3>\n<div class="placeholder">live preview: not wired</div>';
	}
	if (preview.state !== 'rendered' || preview.variants.length === 0) {
		const reason = preview.reason ?? 'no reason recorded';
		const detail = preview.error ? ` — ${escapeHtml(preview.error)}` : '';
		return `<h3>live preview</h3>\n<div class="preview-fallback" data-state="${escapeHtml(preview.state)}">\n<p>${escapeHtml(preview.state)} — ${escapeHtml(reason)}${detail}</p>\n</div>`;
	}
	const marker = preview.nondeterministic
		? '<p class="preview-marker">nondeterministic — never claimed reproducible</p>\n'
		: '';
	const figures = preview.variants
		.map(
			(v) => `<figure class="preview">\n<figcaption>${escapeHtml(v.variant)} · state: ${escapeHtml(preview.context.state)} · theme: ${escapeHtml(preview.context.theme)} · locale: ${escapeHtml(preview.context.locale)} · viewport: ${escapeHtml(preview.context.viewport)}</figcaption>\n<div class="preview-frame">${v.markup}</div>\n</figure>`,
		)
		.join('\n');
	const hidden = preview.hiddenVariantCount ?? 0;
	const more = hidden > 0 ? `\n<p class="more-variants">+${hidden} more</p>` : '';
	return `<h3>live preview</h3>\n${marker}${figures}${more}`;
}

function renderSection(entry: CatalogEntry): string {
	return `<section id="${escapeHtml(anchorFor(entry.id))}" data-anchor="${escapeHtml(anchorFor(entry.id))}" data-component-id="${escapeHtml(entry.id)}" data-status="${escapeHtml(entry.status)}" data-verdict="unknown">
${renderEntryHeader(entry)}
${renderPreviewRegion(entry.preview)}
<h3>parameter comparison</h3>
<div class="placeholder">parameter comparison: not wired (US3 — Phase 5)</div>
<h3>screenshot</h3>
<div class="placeholder">screenshot: not wired (US4 — Phase 6)</div>
<h3>sync date + stale</h3>
<div class="placeholder">sync date + stale: not wired (US5 — Phase 7)</div>
<h3>warnings</h3>
${renderWarnings(entry.warnings)}
</section>`;
}

/** Render the full self-contained page. `stylesCss` is inlined verbatim (the only permitted second <style>). */
export function renderPage(page: CatalogPage, stylesCss: string): string {
	const metaLine = `<meta name="generated-at" content="${escapeHtml(page.generatedAt)}">`;
	const entriesHtml = page.entries.map(renderSection).join('\n');
	const navHtml = page.entries
		.map((e) => `<a href="#${escapeHtml(anchorFor(e.id))}">${escapeHtml(e.name)}</a>`)
		.join('\n');
	const headerHtml = `<header>
<h1>${escapeHtml(page.header.what)}</h1>
<p class="generated-at">generated <time datetime="${escapeHtml(page.generatedAt)}">${escapeHtml(page.generatedAt)}</time></p>
<p class="generated-from">generated from ${escapeHtml(page.header.generatedFrom.manifest)} + ${escapeHtml(page.header.generatedFrom.state)}${page.header.generatedFrom.metadata === null ? ' — no session-side metadata passed' : ` + ${escapeHtml(page.header.generatedFrom.metadata)}`}</p>
<p>comparison / marker vocabulary: ${page.header.vocabulary.map((v) => escapeHtml(v)).join(', ')}</p>
<p class="not-verified">not verified: ${page.header.notVerified.map((v) => escapeHtml(v)).join('; ')}</p>
</header>`;
	const zeroMarker = page.entries.length === 0
		? '<p class="zero-components">zero components</p>\n'
		: '';
	const shell = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${metaLine}
<title>Design system catalog</title>
<style>${CHROME_STYLE}</style>
<style>${stylesCss}</style>
</head>
<body>
${headerHtml}
<nav aria-label="Components">
${navHtml}
</nav>
<main>
${zeroMarker}${entriesHtml}
</main>
</body>
</html>
`;
	return shell;
}
