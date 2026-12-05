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
import type { ComponentEntry, Manifest, VariantCoverage } from './manifest.ts';
import { devModeUrlFor, type DriftComponent, type SyncStateComponent } from './drift.ts';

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

/** One session-side Figma parameter (E-4) — absent fields mean "not known", never invented. */
export interface CatalogMetadataParameter {
	readonly name: string;
	readonly value?: string | null;
	readonly token?: string | null;
	readonly resolvedValue?: string | null;
	readonly provenance?: string | null;
	readonly mode?: string | null;
}

/** One session-side screenshot record (E-4) — absent fields mean "not known", never invented. */
export interface CatalogMetadataScreenshot {
	/** Declared by the session — used only to surface disagreements with the resolved path, never for the <img> src. */
	readonly src?: string | null;
	readonly capturedAt?: string | null;
	readonly scale?: number | string | null;
	readonly size?: string | null;
	readonly variant?: string | null;
	readonly mode?: string | null;
	readonly hiddenLayers?: readonly string[];
	readonly relationshipToSync?: string | null;
}

export interface CatalogNestedFill {
	/** Hex or CSS color captured from the element — never invented. */
	readonly value: string;
	readonly opacity?: number | null;
}

/** One nested element captured for the default variant — never descended past nested instances/components. */
export interface CatalogNestedElement {
	readonly name: string;
	/** Figma node type (INSTANCE, FRAME, TEXT, SLOT, VECTOR, …) — recorded verbatim. */
	readonly kind: string;
	readonly nodeId?: string | null;
	/** 1-based depth: 1 = direct child of the default variant root. */
	readonly depth: number;
	readonly width?: number | null;
	readonly height?: number | null;
	readonly borderRadius?: number | null;
	readonly gap?: number | null;
	/** [left, right, top, bottom] — absent fields stay honestly absent. */
	readonly padding?: readonly [number, number, number, number] | null;
	readonly layoutMode?: string | null;
	readonly fill?: CatalogNestedFill | null;
	readonly stroke?: CatalogNestedFill | null;
	readonly strokeWeight?: number | null;
	readonly fontFamily?: string | null;
	readonly fontStyle?: string | null;
	readonly fontSize?: number | null;
	readonly lineHeight?: string | null;
	readonly opacity?: number | null;
	readonly letterSpacing?: number | string | null;
	/** Honest stop note for nested instances/components (and any capture caveat). */
	readonly note?: string | null;
}

/** Per-variant record — Figma-side parameters captured per variant (default variant also lands in `parameters`). */
export interface CatalogVariantRecord {
	readonly name: string;
	readonly nodeId?: string | null;
	readonly default?: boolean;
	readonly parameters?: readonly CatalogMetadataParameter[];
}

export interface CatalogMetadataComponent {
	readonly nodeId: string;
	readonly name: string;
	readonly kind?: string;
	readonly nested?: unknown;
	readonly devModeUrl?: string;
	/** Name of the default variant (component sets) — absent for single components. */
	readonly defaultVariant?: string | null;
	/** Optional — metadata without parameters renders the Figma side honestly as unknown. */
	readonly parameters?: readonly CatalogMetadataParameter[];
	/** Nested elements of the DEFAULT variant — instances/components recorded as instances, never descended. */
	readonly nestedElements?: readonly CatalogNestedElement[];
	/** Per-variant captured parameters (component sets). Absent for single components. */
	readonly variants?: readonly CatalogVariantRecord[];
	/** Honest capture note (coverage caveat, deduplication, stop rule) — rendered verbatim. */
	readonly note?: string | null;
	/** Optional — absent → the screenshot region honestly marks provenance incomplete. */
	readonly screenshot?: CatalogMetadataScreenshot | null;
}

/** Session-side duplicate record — passed to the 004 drift report verbatim (never re-derived). */
export interface CatalogMetadataDuplicate {
	readonly nodeId: string;
	readonly pairedWith?: string;
	readonly note?: string;
}

export interface CatalogMetadata {
	readonly fileKey: string;
	readonly nodeId: string;
	readonly components: readonly CatalogMetadataComponent[];
	/** Session-side duplicates — optional; absent → never invented. */
	readonly duplicates?: readonly CatalogMetadataDuplicate[];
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
	/** Session-side metadata component for this entry's node — null when absent (honest unknown). */
	readonly metadata: CatalogMetadataComponent | null;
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
	/** Attached by the CLI after comparison; null until then. */
	readonly comparison: readonly ParameterVerdict[] | null;
	/** Unparsed rules collected during style extraction (T011) — listed honestly in the region; null until wired. */
	readonly unparsed: readonly UnparsedRule[] | null;
	/** Attached by the CLI after the screenshot stage; null until then. */
	readonly screenshot: ScreenshotRef | null;
	/** Attached by the CLI after the sync stage; null until then. */
	readonly sync: SyncEntryView | null;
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

export const SKELETON_NOT_VERIFIED = [
	'no Figma fetch — metadata enters session-side only',
	'preview theme — Obsidian variables shimmed by the catalog with approximate default values (see docs/catalog.md)',
] as const;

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
	const meta = c.figmaNodeId ? (metadataByNodeId(metadata).get(c.figmaNodeId) ?? null) : null;
	return {
		id: c.id,
		name: c.name,
		metadata: meta,
		status: isUnmapped ? 'unmapped' : c.syncStatus,
		productStatus: 'unknown',
		variantCoverage: c.variantCoverage,
		codeLocation: [...c.codePaths],
		figmaNodeId: c.figmaNodeId,
		figmaReference: reference,
		warnings: entryWarnings(c),
		order,
		preview: null,
		comparison: null,
		unparsed: null,
		screenshot: null,
		sync: null,
	};
}

function metadataOnlyEntry(comp: CatalogMetadataComponent, order: number, metadata: CatalogMetadata | null | undefined): CatalogEntry {
	return {
		id: comp.nodeId,
		name: comp.name,
		metadata: comp,
		status: 'unmapped',
		productStatus: 'unknown',
		variantCoverage: 'none',
		codeLocation: [],
		figmaNodeId: comp.nodeId,
		figmaReference: figmaReferenceFor(comp.nodeId, metadata),
		warnings: entryWarnings(null),
		order,
		preview: null,
		comparison: null,
		unparsed: null,
		screenshot: null,
		sync: null,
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
export interface ComparisonPayload {
	readonly comparison: readonly ParameterVerdict[];
	readonly unparsed: readonly UnparsedRule[];
}

export function attachComparison(
	page: CatalogPage,
	comparisons: ReadonlyMap<string, ComparisonPayload>,
): CatalogPage {
	return {
		...page,
		entries: page.entries.map((e) => {
			const payload = comparisons.get(e.id);
			return payload === undefined ? e : { ...e, comparison: payload.comparison, unparsed: payload.unparsed };
		}),
	};
}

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


// ---- T014: screenshot region (US4) — pure state machine + rendering ----

/** Internal capture state (E-8); displayed only after the CLI validates the referenced file. */
export type ScreenshotState = 'available' | 'screenshot-unavailable' | 'screenshot-missing' | 'screenshot-failed' | 'not-applicable';

/** The metadata-carried provenance for one screenshot (E-8) — every absent field stays unknown, never invented. */
export interface ScreenshotProvenance {
	readonly sourceFileKey: string;
	readonly nodeId: string;
	readonly variant: string | null;
	readonly mode: string | null;
	readonly scale: number | string | null;
	readonly size: string | null;
	readonly capturedAt: string | null;
	readonly relationshipToSync: string | null;
	readonly hiddenLayers: readonly string[];
}

/** One screenshot reference, attached to an entry by the CLI (E-8). */
export interface ScreenshotRef {
	/** Relative path `screenshots/<component-id>.png` — null when not applicable. Always component-id naming, never node-id. */
	readonly src: string | null;
	readonly state: ScreenshotState;
	readonly reason: string | null;
	readonly provenance: ScreenshotProvenance | null;
	readonly notes: readonly string[];
	/** Accessibility alt text — always present on the referenced image; never empty. */
	readonly alt: string;
}

/** The CLI-derived file check for the referenced path — the fs boundary lives in sync/lib/io.ts. */
export interface ScreenshotFileCheck {
	readonly exists: boolean;
	readonly sizeBytes: number;
	readonly magicOk: boolean;
	/** Set when the file exists but could not be read (EACCES/EPERM) — the reason is honest, not faked. */
	readonly unreadableReason?: string;
}

/** Component-id → relative screenshot path; null when the id is not a safe filename. */
export function derivedScreenshotPath(id: string): string | null {
	if (typeof id !== 'string' || id.trim() === '') return null;
	if (id.includes('/') || id.includes('\\') || id.includes('..') || id.includes('\0')) return null;
	return `screenshots/${id}.png`;
}

function filenameUnsafeReason(id: string): string {
	return `component id "${id}" is not a safe filename`;
}

/**
 * Build the screenshot reference for one entry (US4). Pure: the CLI passes the
 * fs-derived file check and the preview for the apples-to-apples variant/mode
 * comparison. `metadata` may be null (degraded run) — provenance is then marked
 * incomplete, never fabricated. Never evidence of `match`; never embedded base64.
 */
export function buildScreenshotRef(input: {
	entry: CatalogEntry;
	metadata: CatalogMetadata | null;
	file: ScreenshotFileCheck;
	preview: PreviewResult | null;
	isMetadataOnly: boolean;
}): ScreenshotRef {
	const { entry, metadata, file, isMetadataOnly } = input;
	const preview = input.preview ?? entry.preview ?? null;
	const base: { src: string | null; state: ScreenshotState; reason: string | null; provenance: ScreenshotProvenance | null; notes: string[] } = {
		src: null,
		state: 'available',
		reason: null,
		provenance: null,
		notes: [],
	};

	// Honest defaults: code-only and unmapped entries have no Figma counterpart.
	if (entry.figmaNodeId === null || entry.figmaReference.source !== 'figma') {
		return { ...base, state: 'not-applicable', reason: 'no Figma counterpart', alt: `Figma screenshot — ${entry.name}` };
	}

	// Metadata-only entries (no manifest counterpart) have no component-id to name the asset — never node-id.
	if (isMetadataOnly) {
		return { ...base, state: 'screenshot-unavailable', reason: 'no component-id available — screenshot reference cannot resolve (metadata-only entry)', alt: `Figma screenshot — ${entry.name}` };
	}

	const src = derivedScreenshotPath(entry.id);
	if (src === null) {
		return { ...base, state: 'screenshot-unavailable', reason: filenameUnsafeReason(entry.id), alt: `Figma screenshot — ${entry.name}` };
	}

	// Provenance from session metadata — every absent field stays unknown.
	const comp = metadata?.components.find((c) => c.nodeId === entry.figmaNodeId) ?? null;
	const sc = comp?.screenshot ?? null;
	let provenance: ScreenshotProvenance | null = null;
	const notes: string[] = [];
	if (metadata === null) {
		notes.push('provenance incomplete — no session-side metadata passed');
	} else if (comp === null) {
		notes.push(`provenance incomplete — component not present in session-side metadata (node ${entry.figmaNodeId})`);
	} else if (sc === null || typeof sc !== 'object') {
		notes.push('provenance incomplete — no screenshot block recorded for this component');
	} else {
		provenance = {
			sourceFileKey: metadata.fileKey,
			nodeId: entry.figmaNodeId,
			variant: typeof sc.variant === 'string' && sc.variant.trim() !== '' ? sc.variant : null,
			mode: typeof sc.mode === 'string' && sc.mode.trim() !== '' ? sc.mode : null,
			scale: typeof sc.scale === 'number' && Number.isFinite(sc.scale) ? sc.scale : (typeof sc.scale === 'string' && sc.scale.trim() !== '' ? sc.scale : null),
			size: typeof sc.size === 'string' && sc.size.trim() !== '' ? sc.size : null,
			capturedAt: typeof sc.capturedAt === 'string' && sc.capturedAt.trim() !== '' ? sc.capturedAt : null,
			relationshipToSync: typeof sc.relationshipToSync === 'string' && sc.relationshipToSync.trim() !== '' ? sc.relationshipToSync : null,
			hiddenLayers: Array.isArray(sc.hiddenLayers) ? sc.hiddenLayers.filter((l) => typeof l === 'string') : [],
		};
		const missing = (['variant', 'mode', 'scale', 'size', 'capturedAt', 'relationshipToSync'] as const).filter((k) => provenance![k] === null);
		if (missing.length > 0) notes.push(`provenance incomplete — missing: ${missing.join(', ')}`);
		if (provenance.hiddenLayers.length > 0) notes.push(`hidden layers recorded: ${provenance.hiddenLayers.join(', ')} — never claims clean visual verification`);
		if (typeof sc.src === 'string' && sc.src.trim() !== '' && sc.src.trim() !== src) {
			notes.push(`session metadata src "${sc.src}" disagrees with resolved path "${src}" — resolved path shown`);
		}
	}

	// State machine — never a broken image presented as a screenshot.
	if (file.unreadableReason) {
		return { src, state: 'screenshot-unavailable', reason: `screenshot file unreadable (${file.unreadableReason})`, provenance, notes, alt: `Figma screenshot — ${entry.name}` };
	}
	if (!file.exists) {
		return { src, state: 'screenshot-missing', reason: `screenshot file not found: ${src}`, provenance, notes, alt: `Figma screenshot — ${entry.name}` };
	}
	if (file.sizeBytes === 0) {
		return { src, state: 'screenshot-failed', reason: 'screenshot file is empty', provenance, notes, alt: `Figma screenshot — ${entry.name}` };
	}
	if (!file.magicOk) {
		return { src, state: 'screenshot-failed', reason: 'screenshot file is not a valid PNG', provenance, notes, alt: `Figma screenshot — ${entry.name}` };
	}

	// File valid — apples-to-apples comparison vs the live preview when both sides carry a real value.
	if (preview && preview.state === 'rendered' && provenance !== null) {
		if (provenance.variant !== null && preview.context.variant && preview.context.variant !== provenance.variant) {
			notes.push(`screenshot variant "${provenance.variant}" differs from the previewed variant "${preview.context.variant}" — not an apples-to-apples comparison`);
		}
		if (provenance.mode !== null && preview.context.theme !== 'unspecified' && provenance.mode !== preview.context.theme) {
			notes.push(`screenshot mode "${provenance.mode}" differs from the previewed theme "${preview.context.theme}" — not an apples-to-apples comparison`);
		}
	}

	// FR-040: a rendered artifact must be labeled stale — staleness is the US5
	// boundary, reported per-entry in the sync date + stale region; the screenshot
	// itself never claims it, and age is never derived from capturedAt.
	notes.push('staleness is shown per-entry in the sync date + stale region (drift-state-driven); age is never derived from capturedAt');

	const variantBit = provenance?.variant ? ` (${provenance.variant}${provenance.mode ? `, ${provenance.mode}` : ''})` : '';
	const alt = `Figma screenshot — ${entry.name}${variantBit}`;
	return { src, state: 'available', reason: null, provenance, notes, alt };
}

/**
 * Attaches the pre-built screenshot refs (aligned by entry order) — index-keyed
 * so a metadata-only entry whose id collides with a manifest component cannot
 * clobber the canonical ref.
 */
export function attachScreenshots(
	page: CatalogPage,
	screenshots: ReadonlyArray<ScreenshotRef | null | undefined>,
): CatalogPage {
	return {
		...page,
		entries: page.entries.map((e, i) => {
			const ref = screenshots[i];
			return ref == null ? e : { ...e, screenshot: ref };
		}),
	};
}

// ---- T015: sync date/status region (US5) — pure state machine + rendering ----
//
// Date marker semantics (FR-045/046/049, R-12, SC-005): manifest lastSyncedAt is
// authoritative (last successful sync — never the last attempt, never now, never
// epoch 0); the sync-state per-component value surfaces only when the manifest
// has none (disclosed, never merged); an unparsable/wrong-type raw value is
// preserved and flagged, never corrected; future timestamps are flagged, never
// corrected. Staleness is drift-state-driven only — a date is never the basis
// for stale. generated-at (header) is kept separate from this region.

export type SyncDateMarker = 'not-applicable' | 'never' | 'unknown' | 'invalid' | 'valid';
export type SyncStatusMarker = 'not-applicable' | 'in-sync' | 'stale' | 'unmapped' | 'syncing' | 'partial' | 'failed' | 'unknown';

export interface SyncDateView {
	readonly marker: SyncDateMarker;
	/** Normalized UTC ISO-8601 — null unless marker === 'valid'. */
	readonly normalized: string | null;
	/** Raw value from the record — retained even when invalid, never corrected. */
	readonly original: string | null;
	/** True when the parsed date is strictly after the reference clock. */
	readonly future: boolean;
}

export interface SyncStatusView {
	readonly marker: SyncStatusMarker;
	/** The raw recorded status — preserved verbatim; never corrected. */
	readonly original: string | null;
}

export interface SyncEntryView {
	readonly date: SyncDateView;
	readonly status: SyncStatusView;
	/** True when the drift state says stale (fresh === false or out-of-date) — never timestamp-derived. */
	readonly stale: boolean;
	/** Per-side date disagreement — shown per entry, never merged, never silently resolved. */
	readonly conflictNote: string | null;
	/** Recorded reasons for this entry (manifest-hash-mismatch, missing-figma-node, …) — honest, never fabricated. */
	readonly reasons: readonly string[];
	/** Per-parameter sync provenance is never available in the data — honestly unknown. */
	readonly perParameterProvenance: 'unknown';
	/** Whether session-side Figma metadata was passed — echoed honestly. */
	readonly metadataPassed: boolean;
	/** Whether the entry has any per-component record (a manifest component or a sync-state record). */
	readonly hasPerEntryRecord: boolean;
}

export interface SyncEntryInput {
	readonly entry: CatalogEntry;
	/** The manifest component (null for a metadata-only entry). */
	readonly manifest: ComponentEntry | null;
	/** The sync-state per-component record (null when absent). */
	readonly stateRecord: SyncStateComponent | null;
	/** The drift report's per-entry slice (null when metadata was absent — never invented). */
	readonly drift: DriftComponent | null;
	/** Page-level freshness — from the drift report or the honest local fallback (hashManifest === manifestHash). */
	readonly fresh: boolean;
	/** The reference clock for the future-flag check (the generation time) — never embedded in the page. */
	readonly referenceNow: string;
	readonly metadataPassed: boolean;
}

function mapRecordedStatus(recorded: string): SyncStatusMarker {
	// 004 vocabulary verbatim (R-14); recorded syncing/partial/failed preserved;
	// anything else is unknown with the raw value preserved.
	if (recorded === 'in-sync') return 'in-sync';
	if (recorded === 'out-of-date') return 'stale';
	if (recorded === 'unmapped') return 'unmapped';
	if (recorded === 'syncing' || recorded === 'partial' || recorded === 'failed') return recorded;
	return 'unknown';
}

/** Strict ISO-8601-ish day existence check — JS silently rolls out-of-range days
 *  over (e.g. 2025-02-29 parses as 2025-03-01), which would silently correct the
 *  raw value; the honest rendering is invalid + raw preserved. */
function isStrictIsoDate(raw: string): boolean {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
	if (!m) return false;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	if (month < 1 || month > 12 || day < 1 || day > 31) return false;
	// days in the month (local-based construction is sufficient — year/month are fully recorded)
	const daysIn = new Date(year, month, 0).getDate();
	if (day > daysIn) return false;
	return true;
}

const INVALID_RAW = (raw: unknown): string => {
	if (raw === null || raw === undefined) return '';
	if (typeof raw === 'string') return raw;
	try {
		const s = JSON.stringify(raw);
		// JSON.stringify returns undefined (not throws) for functions/symbols.
		return s === undefined ? '[unserializable]' : s;
	} catch {
		return '[unserializable]';
	}
};

export function buildSyncEntryView(input: SyncEntryInput): SyncEntryView {
	const { entry, manifest, stateRecord, drift, fresh, referenceNow, metadataPassed } = input;
	const reasons: string[] = [];

	// --- status / stale (drift-state-driven only — never timestamp-derived) ---
	let statusMarker: SyncStatusMarker;
	let statusOriginal: string | null = null;
	const notApplicable = entry.figmaNodeId === null;
	if (notApplicable) {
		statusMarker = 'not-applicable';
		statusOriginal = null;
	} else if (drift !== null) {
		statusOriginal = drift.status;
		if (drift.status === 'out-of-date' || fresh === false) {
			statusMarker = 'stale';
		} else {
			statusMarker = mapRecordedStatus(drift.status);
		}
		for (const r of drift.reasons) reasons.push(r);
	} else {
		// Honest local fallback — sync-state only, never Figma-derived reasons.
		const recorded = typeof stateRecord?.status === 'string' ? stateRecord.status : null;
		if (!fresh) reasons.push('manifest-hash-mismatch');
		if (!fresh) {
			statusMarker = 'stale';
			statusOriginal = recorded;
		} else if (recorded === null) {
			statusMarker = 'unknown';
			statusOriginal = null;
		} else {
			statusMarker = mapRecordedStatus(recorded);
			statusOriginal = recorded;
		}
	}
	const stale = statusMarker === 'stale';

	// --- date (manifest authoritative; state surfaces only when manifest absent — disclosed) ---
	const manifestValue = manifest?.lastSyncedAt ?? null;
	const stateValue = stateRecord?.lastSyncedAt ?? null;
	const manifestDeclaredNever = manifest !== null && manifest.lastSyncedAt === null;
	const stateDeclaredNever = stateRecord !== null && stateRecord.lastSyncedAt === null;
	// A non-null manifest value is authoritative even when its type is wrong —
	// wrong-typed raw values are preserved and flagged invalid, never corrected
	// by falling back to the state record. An explicit null is authoritative too:
	// the manifest records "never synced" and the state record's date is dis
	// closed as a conflict, never silently surfaced as valid.
	const chosen = manifestValue !== null && manifestValue !== undefined
		? manifestValue
		: (stateValue !== null && stateValue !== undefined ? stateValue : null);
	const chosenFrom = (manifestValue !== null && manifestValue !== undefined) ? 'manifest' : (chosen !== null ? 'state' : null);

	const stateValuePresent = typeof stateValue === 'string' && stateValue.trim() !== '';
	let conflictNote: string | null = null;
	if (manifest !== null && manifestDeclaredNever && stateValuePresent) {
		// The manifest is authoritative (FR-046): explicit never + a state record
		// with a date → never + the semantic disagreement disclosed, never merged.
		conflictNote = `manifest records never-synced vs sync-state lastSyncedAt "${stateValue}" — manifest shown, never merged`;
	} else if (manifest === null && stateValuePresent) {
		conflictNote = 'no manifest record — sync-state lastSyncedAt shown, never merged';
	} else if (chosenFrom === 'manifest' && stateValuePresent && stateValue !== manifestValue) {
		conflictNote = `manifest lastSyncedAt "${manifestValue}" disagrees with sync-state lastSyncedAt "${stateValue}" — manifest shown; conflict shown, never merged`;
	}

	let marker: SyncDateMarker;
	let normalized: string | null = null;
	let original: string | null = null;
	let future = false;
	if (notApplicable) {
		marker = 'not-applicable';
	} else if (manifestDeclaredNever) {
		// manifest records never-synced — never/epoch 0/now are all refused
		marker = 'never';
	} else if (chosen !== null) {
		if (typeof chosen !== 'string' || chosen.trim() === '') {
			marker = 'invalid';
			original = INVALID_RAW(chosen);
		} else if (!isStrictIsoDate(chosen)) {
			marker = 'invalid';
			original = chosen;
		} else {
			const d = new Date(chosen);
			if (Number.isNaN(d.getTime())) {
				marker = 'invalid';
				original = chosen;
			} else {
				marker = 'valid';
				normalized = d.toISOString();
				original = chosen;
				// future flagged, never corrected
				future = d.getTime() > new Date(referenceNow).getTime();
			}
		}
	} else if (stateDeclaredNever) {
		marker = 'never';
	} else {
		marker = 'unknown';
	}

	return {
		date: { marker, normalized, original, future },
		status: { marker: statusMarker, original: statusOriginal },
		stale,
		conflictNote,
		reasons,
		perParameterProvenance: 'unknown',
		metadataPassed,
		hasPerEntryRecord: manifest !== null || stateRecord !== null,
	};
}

/**
 * Render the sync date/status region (US5). Never embeds runId or the
 * generation timestamp — generated-at stays isolated in the header.
 */
export function renderSyncRegion(view: SyncEntryView | null): string {
	const h3 = '<h3>sync date + stale</h3>';
	if (view === null) {
		return `${h3}
<div class="placeholder">sync date + stale: not wired</div>`;
	}
	const d = view.date;
	let dateCell: string;
	switch (d.marker) {
		case 'not-applicable':
			dateCell = 'not-applicable — no Figma counterpart';
			break;
		case 'never':
			dateCell = 'never — no successful sync recorded';
			break;
		case 'unknown':
			dateCell = 'unknown — no sync record';
			break;
		case 'invalid':
			dateCell = `invalid — raw ${escapeHtml(d.original ?? '')} preserved, never corrected`;
			break;
		case 'valid':
			dateCell = `<time datetime="${escapeHtml(d.normalized ?? '')}">${escapeHtml(d.normalized ?? '')}</time><span class="original">original: ${escapeHtml(d.original ?? '')}</span>${d.future ? '<span class="future"> — future, never corrected</span>' : ''}`;
			break;
	}
	const st = view.status;
	let statusCell: string;
	if (st.marker === 'not-applicable') {
		statusCell = 'not-applicable — no Figma counterpart';
	} else if (st.marker === 'unknown' && st.original !== null && st.original !== 'unknown') {
		statusCell = `unknown — recorded "${escapeHtml(st.original)}", unrecognized, preserved verbatim`;
	} else if (st.marker === 'stale') {
		const reasonText = view.reasons.length > 0 ? ` — ${escapeHtml(view.reasons.join(', '))}` : '';
		statusCell = `stale${reasonText}`;
	} else {
		statusCell = escapeHtml(st.marker);
	}
	const freshCell = view.stale
		? `stale — ${escapeHtml(view.reasons.length > 0 ? view.reasons.join(', ') : 'recorded drift state disagrees with the manifest')}`
		: view.status.marker === 'not-applicable'
			? 'not-applicable — no Figma counterpart'
			: !view.hasPerEntryRecord
				? 'fresh — page-level hash match; no per-entry record'
				: 'fresh — recorded state agrees with the manifest';
	const conflict = view.conflictNote
		? `\n<p class="sync-conflict">conflict: ${escapeHtml(view.conflictNote)}</p>`
		: '';
	const metaNote = view.metadataPassed
		? ''
		: '\n<p class="sync-note">metadata not passed — no Figma-derived values shown</p>';
	return `${h3}
<dl class="sync-section">
<div><dt>sync date</dt><dd data-marker="${escapeHtml(d.marker)}">${dateCell}</dd></div>
<div><dt>sync status</dt><dd data-status="${escapeHtml(st.marker)}">${statusCell}</dd></div>
<div><dt>freshness</dt><dd>${freshCell}</dd></div>
<div><dt>per-parameter provenance</dt><dd>unknown — per-parameter sync data never available, never invented</dd></div>
</dl>${conflict}${metaNote}`;
}

/**
 * Index-aligned attach — a metadata-only entry whose id collides with a
 * manifest component cannot clobber the canonical sync view.
 */
export function attachSync(
	page: CatalogPage,
	views: ReadonlyArray<SyncEntryView | null | undefined>,
): CatalogPage {
	return {
		...page,
		entries: page.entries.map((e, i) => {
			const view = views[i];
			return view == null ? e : { ...e, sync: view };
		}),
	};
}


// ---- T011: code-side style extraction (light-weight, regex-based — the same
// approach the 004 token guard uses in sync/domain/tokens.ts) ----

/** One declaration site for a property, with provenance. Never cascade-resolved. */
export interface CodeDeclaration {
	readonly property: string;
	readonly value: string;
	readonly selector: string;
	readonly line: number;
	/** var(--…) name(s) referenced in the value (joined with ", ") — null when plain. */
	readonly token: string | null;
	/** Fully-resolved value via the stylesheet's custom-prop definitions — null when the token is missing/cyclic/unresolvable. */
	readonly resolvedValue: string | null;
}

/** A rule that could not be cleanly parsed — never dropped, always shown. */
export interface UnparsedRule {
	readonly header: string;
	readonly line: number;
}

export interface ExtractedStyles {
	readonly declarations: readonly CodeDeclaration[];
	readonly unparsed: readonly UnparsedRule[];
}

const DECLARATION_SPLIT_RE = /;/;
const VAR_REF_RE = /var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g;
const CUSTOM_PROP_DEF_RE = /(--[\w-]+)\s*:\s*([^;{}]+)/g;

function stripCssComments(css: string): string {
	// Replace comment chars with spaces, preserving newlines for line numbers
	return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function lineOf(text: string, index: number): number {
	let line = 1;
	for (let i = 0; i < index && i < text.length; i++) if (text[i] === '\n') line++;
	return line;
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Split a concatenated string by the first colon only. */
function splitPropertyOnColon(text: string): [string, string] | null {
	const idx = text.indexOf(':');
	if (idx === -1) return null;
	return [text.slice(0, idx).trim(), text.slice(idx + 1).trim()];
}

interface TopLevelRule {
	header: string;
	body: string;
	/** index of the rule's opening brace (for provenance) */
	openBrace: number;
}

/**
 * Depth-tracking split of the stylesheet into top-level rules. Nested braces
 * (e.g. an @media block containing rules) are treated as ONE block whose
 * header starts with "@" — the honest "unparsed" case, never a guess.
 */
function topLevelRules(stripped: string): TopLevelRule[] {
	const rules: TopLevelRule[] = [];
	const n = stripped.length;
	let i = 0;
	while (i < n) {
		const open = stripped.indexOf('{', i);
		if (open === -1) break;
		const closing = stripped.lastIndexOf('}', open - 1);
		const header = stripped.slice(Math.max(0, closing + 1), open).replace(/\s+/g, ' ').trim();
		let depth = 1;
		let j = open + 1;
		while (j < n && depth > 0) {
			if (stripped[j] === '{') depth++;
			else if (stripped[j] === '}') depth--;
			j++;
		}
		if (depth > 0) {
			// Unbalanced braces — the rest of the stylesheet is unparsed.
			rules.push({ header: `(unbalanced block starting here)`, body: stripped.slice(open + 1), openBrace: open });
			break;
		}
		rules.push({ header, body: stripped.slice(open + 1, j - 1), openBrace: open });
		i = j;
	}
	return rules;
}

/** All custom-prop definitions in the stylesheet (last-wins). */
function customPropDefs(stripped: string): Map<string, string> {
	const defs = new Map<string, string>();
	for (const m of stripped.matchAll(CUSTOM_PROP_DEF_RE)) {
		defs.set(m[1]!, m[2]!.trim());
	}
	return defs;
}

/**
 * Resolve all var(--…) references against the stylesheet's custom-prop
 * definitions, recursively with a cycle guard. Returns null when a reference
 * cannot be resolved (missing token or cycle) — unknown, never a forced match.
 */
function resolveVars(value: string, defs: Map<string, string>, seen: Set<string>): string | null {
	const matches = [...value.matchAll(VAR_REF_RE)];
	if (matches.length === 0) return value;
	let out = value;
	for (const m of matches) {
		const name = m[1]!;
		const fallback = m[2] !== undefined ? m[2].trim() : undefined;
		if (seen.has(name)) return null; // cycle — broken token
		const def = defs.get(name);
		if (def === undefined) {
			if (fallback !== undefined) {
				const inner = resolveVars(fallback, defs, new Set(seen).add(name));
				if (inner === null) return null;
				out = out.replace(m[0], inner);
			} else {
				return null; // missing token, no fallback — unknown
			}
			continue;
		}
		const inner = resolveVars(def, defs, new Set(seen).add(name));
		if (inner === null) return null;
		out = out.replace(m[0], inner);
	}
	return out;
}

/**
 * Extract the declarations of the component's matching selectors from a
 * stylesheet, grouped with provenance. Pure — never reads files, never fetches.
 *
 * Only simple top-level rules are parsed; anything else (e.g. `@media`
 * blocks, malformed bodies) is listed in the honest "unparsed" list — never
 * dropped, never fabricated. Cascade/inherited/computed values are NOT shown
 * — only source declarations.
 */
export function extractCodeStyles(css: string, classNames: readonly string[]): ExtractedStyles {
	const classes = classNames.filter((c) => typeof c === 'string' && c.length > 0);
	const stripped = stripCssComments(css);
	const defs = customPropDefs(stripped);
	const declarations: CodeDeclaration[] = [];
	const unparsed: UnparsedRule[] = [];

	if (classes.length === 0) {
		return { declarations, unparsed };
	}

	const classMatchers = classes.map((c) => new RegExp(`\\.${escapeRegExp(c)}(?![\\w-])`, 'g'));
	const matchesAny = (headerOrBody: string): boolean => classMatchers.some((r) => { r.lastIndex = 0; return r.test(headerOrBody); });

	for (const rule of topLevelRules(stripped)) {
		if (!matchesAny(rule.header) && !matchesAny(rule.header + rule.body)) continue;

		// A rule whose header is an at-keyword (or starts with one) is never
		// parsed in-place — list it honestly. Match on the whole block: the
		// component class may live inside the nested body (e.g. under @media).
		const headerStart = rule.header.trim().charAt(0);
		if (headerStart === '@') {
			unparsed.push({ header: rule.header, line: lineOf(stripped, rule.openBrace) });
			continue;
		}

		const segments = rule.header.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
		const matchedSegments = segments.filter((s) => matchesAny(s));
		if (matchedSegments.length === 0) continue;
		for (const segment of matchedSegments) {
			const bodyOffset = rule.openBrace + 1;
			let cursor = 0;
			for (const raw of rule.body.split(DECLARATION_SPLIT_RE)) {
				const firstNonSpace = raw.search(/\S/);
				const declLine = firstNonSpace === -1
					? lineOf(stripped, bodyOffset + cursor)
					: lineOf(stripped, bodyOffset + cursor + firstNonSpace);
				cursor += raw.length + 1;
				const decl = splitPropertyOnColon(raw);
				if (decl === null) {
					const fragment = raw.trim();
					if (fragment.length > 0) {
						unparsed.push({ header: `${segment}: unparseable declaration (${fragment.slice(0, 80)})`, line: declLine });
					}
					continue;
				}
				const [property, value] = decl;
				if (property.length === 0 || value.length === 0) {
					unparsed.push({ header: `${segment}: empty declaration`, line: declLine });
					continue;
				}
				const tokenNames = [...new Set([...value.matchAll(VAR_REF_RE)].map((m) => m[1]!))];
				const resolved = tokenNames.length > 0 ? resolveVars(value, defs, new Set()) : null;
				declarations.push({
					property,
					value,
					selector: segment,
					line: declLine,
					token: tokenNames.length > 0 ? tokenNames.join(', ') : null,
					resolvedValue: resolved,
				});
			}
		}
	}
	return { declarations, unparsed };
}



// ---- T012: parameter comparison engine (R-7) ----
//
// Pure: metadata + declarations are inputs; preview/screenshot output is never
// an input (FR-022/FR-041 — preview is never evidence of match).
//
// Verdict vocabulary (E-7, exhaustive): match | mismatch | unknown |
// not-applicable | missing-in-code | missing-in-figma | not-comparable.
// Only the documented normalization rules below can produce `match`:
// whitespace/case collapse for both-sides-CSS values; hex short↔long only
// when exactly convertible; `transparent` ↔ `rgba(0,0,0,0)`; currentColor
// literal (never equated to a value); `0` ↔ `0px` only; `0%` is not `0`; no
// other unit conversion; no forced rounding; NaN/±Infinity never match;
// negative zero shown as-is, never equated with positive 0; `0.0` is not `0`;
// lists order-sensitive except shadow/effect lists (declared
// order-insensitive), whose layers are compared as multisets; font fallback
// chains are sensitive; inherited/unset keywords shown literally; and absence/
// empty/not-set are distinct. Everything not in this table yields mismatch or
// unknown, never a forced match.

export type ParameterVerdictKind =
	| 'match'
	| 'mismatch'
	| 'unknown'
	| 'not-applicable'
	| 'missing-in-code'
	| 'missing-in-figma'
	| 'not-comparable';

/** Session-side Figma parameter (E-4) — absent fields mean "not known", never invented. */
export interface FigmaParameterInput {
	readonly name: string;
	readonly value?: string | null;
	readonly token?: string | null;
	readonly resolvedValue?: string | null;
	readonly provenance?: string | null;
	readonly mode?: string | null;
}

export interface ParameterVerdict {
	readonly name: string;
	readonly codeValue: string | null;
	readonly codeToken: string | null;
	readonly codeResolvedValue: string | null;
	readonly codeSource: string | null;
	readonly figmaValue: string | null;
	readonly figmaToken: string | null;
	readonly figmaResolvedValue: string | null;
	readonly figmaProvenance: string | null;
	readonly verdict: ParameterVerdictKind;
	readonly provenanceNote: string | null;
}

interface CodeParam {
	readonly property: string;
	readonly value: string;
	readonly selector: string;
	readonly line: number;
	readonly token: string | null;
	readonly resolvedValue: string | null;
	/** Other selectors that set the same property — noted, never merged. */
	readonly alsoSetIn: readonly string[];
}

const ORDER_INSENSITIVE_PROPERTIES = new Set(['box-shadow', 'text-shadow']);

function isPseudoSelector(selector: string): boolean {
	// A selector with a pseudo-class/element (`:hover`, `::before`) is not the default-context declaration.
	return selector.includes(':');
}

function groupCodeDeclarations(declarations: readonly CodeDeclaration[]): Map<string, CodeParam> {
	const groups = new Map<string, CodeDeclaration[]>();
	for (const d of declarations) {
		const key = d.property.toLowerCase();
		const group = groups.get(key) ?? [];
		group.push(d);
		groups.set(key, group);
	}
	const out = new Map<string, CodeParam>();
	for (const [property, group] of groups) {
		// Cascade: same-specificity base rules — last declaration wins (CSS cascade),
		// never the first. Pseudo-class rules (:hover etc.) are never the chosen value.
		const base = group.filter((d) => !isPseudoSelector(d.selector));
		const chosen = base.length > 0 ? base[base.length - 1]! : group[group.length - 1]!;
		const alsoSetIn = group.filter((d) => d !== chosen).map((d) => `${d.selector} (line ${d.line})`);
		out.set(property, {
			property,
			value: chosen.value,
			selector: chosen.selector,
			line: chosen.line,
			token: chosen.token,
			resolvedValue: chosen.resolvedValue,
			alsoSetIn,
		});
	}
	return out;
}

function collapseWhitespace(s: string): string {
	return s.trim().replace(/\s+/g, ' ');
}

function lower(s: string): string {
	return collapseWhitespace(s).toLowerCase();
}

/** Paren-aware split of a value on whitespace (respects nesting). */
function tokenize(value: string): string[] {
	const tokens: string[] = [];
	let depth = 0;
	let current = '';
	for (const ch of value) {
		if (ch === '(') depth++;
		else if (ch === ')') depth = Math.max(0, depth - 1);
		if (/\s/.test(ch) && depth === 0) {
			if (current) { tokens.push(current); current = ''; }
		} else {
			current += ch;
		}
	}
	if (current) tokens.push(current);
	return tokens;
}

interface HexColor { r: number; g: number; b: number; a: number }

function parseHexColor(value: string): HexColor | null {
	const m = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(value.trim());
	if (!m) return null;
	const h = m[1]!;
	if (h.length === 3) {
		return { r: parseInt(h[0]! + h[0]!, 16), g: parseInt(h[1]! + h[1]!, 16), b: parseInt(h[2]! + h[2]!, 16), a: 1 };
	}
	if (h.length === 4) {
		return {
			r: parseInt(h[0]! + h[0]!, 16),
			g: parseInt(h[1]! + h[1]!, 16),
			b: parseInt(h[2]! + h[2]!, 16),
			a: parseInt(h[3]! + h[3]!, 16) / 255,
		};
	}
	if (h.length === 6) {
		return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
	}
	if (h.length === 8) {
		return {
			r: parseInt(h.slice(0, 2), 16),
			g: parseInt(h.slice(2, 4), 16),
			b: parseInt(h.slice(4, 6), 16),
			a: parseInt(h.slice(6, 8), 16) / 255,
		};
	}
	return null;
}

type ColorKind = 'hex' | 'transparent' | 'currentColor' | 'functional' | 'other';

function colorKind(value: string): ColorKind {
	const v = value.trim();
	if (/^#/.test(v)) return 'hex'; // parse failure signals unknown, never match
	if (/^currentColor$/i.test(v)) return 'currentColor';
	if (/^transparent$/i.test(v)) return 'transparent';
	if (/^(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|hwb|color)\(/i.test(v)) return 'functional';
	return 'other';
}

function parseRgbaZero(value: string): boolean {
	// rgba(0,0,0,0) — the one functional form understood (R-7).
	const m = /^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/i.exec(value.trim());
	return m !== null;
}

function isBrokenFunctional(value: string): boolean {
	// A functional form that does not even match the shape — or is empty — is unparseable.
	const m = /^([a-z]+)\(([^()]*)\)$/i.exec(value.trim());
	if (!m) return true;
	return m[2]!.trim().length === 0;
}

interface NumberToken { value: number; unit: string; isNegativeZero: boolean; isZero: boolean }

function parseNumberToken(token: string): NumberToken | null {
	const m = /^(-?)(\d+(?:\.\d+)?)([a-z%]*)$/.exec(token.trim());
	if (!m) return null;
	const sign = m[1]!;
	const digits = m[2]!;
	const unit = m[3]!;
	const value = Number(`${sign}${digits}`);
	if (!Number.isFinite(value)) return null;
	return { value, unit, isNegativeZero: sign === '-' && value === 0, isZero: value === 0 };
}

function isSpecialNumberWord(token: string): boolean {
	const t = token.trim().toLowerCase();
	return t === 'nan' || t === 'inf' || t === '+inf' || t === '-inf' || t === 'infinity' || t === '+infinity' || t === '-infinity';
}

function normalizeHexTokens(value: string): string {
	// Hex short↔long normalization applied to any #-token inside the value (R-7).
	return value.replace(/#[0-9a-fA-F]{3,8}/g, (m) => {
		const p = parseHexColor(m);
		if (!p) return m;
		const hex = (n: number) => n.toString(16).padStart(2, '0');
		const alpha = p.a >= 1 ? '' : hex(Math.round(p.a * 255));
		return `#${hex(p.r)}${hex(p.g)}${hex(p.b)}${alpha}`;
	});
}

/** Split on top-level commas (not inside parens) — one shadow/effect layer per piece. */
function splitLayers(value: string): string[] {
	const layers: string[] = [];
	let depth = 0;
	let current = '';
	for (const ch of value) {
		if (ch === '(') depth++;
		else if (ch === ')') depth = Math.max(0, depth - 1);
		if (ch === ',' && depth === 0) {
			const l = current.trim();
			if (l) layers.push(l);
			current = '';
		} else {
			current += ch;
		}
	}
	const l = current.trim();
	if (l) layers.push(l);
	return layers;
}

function arraysEqual<T>(a: readonly T[], b: readonly T[]): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

function valuesEqualRaw(property: string, a: string, b: string): boolean | null {
	const aLow = lower(a);
	const bLow = lower(b);
	if (aLow === bLow) {
		// Identical literal — but NaN/±Infinity never match (R-7).
		return !isSpecialNumberWord(aLow) && !isSpecialNumberWord(bLow);
	}

	// Shadow/effect lists — declared order-insensitive: layers compared as a multiset.
	if (ORDER_INSENSITIVE_PROPERTIES.has(property.toLowerCase())) {
		const layersOf = (v: string) => splitLayers(v).map((layer) => normalizeHexTokens(lower(layer))).sort();
		return arraysEqual(layersOf(a), layersOf(b));
	}

	// `calc()` is shown literally — no engine resolution (R-7). Literals differ → mismatch.
	if (aLow.startsWith('calc(') || bLow.startsWith('calc(')) return false;

	const aTokens = tokenize(aLow).map((t) => normalizeHexTokens(t));
	const bTokens = tokenize(bLow).map((t) => normalizeHexTokens(t));
	if (aTokens.length !== bTokens.length) return false;

	for (let i = 0; i < aTokens.length; i++) {
		const at = aTokens[i]!;
		const bt = bTokens[i]!;
		if (at === bt) continue;
		if (isSpecialNumberWord(at) || isSpecialNumberWord(bt)) return false;
		// Any #-token in the raw path must parse (R-7).
		if (at.startsWith('#') && !parseHexColor(at)) return null;
		if (bt.startsWith('#') && !parseHexColor(bt)) return null;
		const an = parseNumberToken(at);
		const bn = parseNumberToken(bt);
		if (an && bn) {
			if (an.isNegativeZero || bn.isNegativeZero) return false; // never equated
			if (an.isZero && bn.isZero) {
				// 0 ↔ 0px only (R-7); everything else with zero values → literal compare (already failed).
				const zeroPair = (an.unit === '' && bn.unit === 'px') || (an.unit === 'px' && bn.unit === '');
				if (!zeroPair) return false;
				continue;
			}
			if (an.unit !== bn.unit) return false;
			if (an.value !== bn.value) return false;
			continue;
		}
		// One side numeric and the other not (or neither): literal comparison only.
		return false;
	}
	return true;
}

function colorValuesEqual(a: string, b: string): boolean | null {
	const aKind = colorKind(a);
	const bKind = colorKind(b);
	const aTrimmed = a.trim();
	const bTrimmed = b.trim();

	// transparent ↔ rgba(0,0,0,0), and identical transparency (R-7).
	if (aKind === 'transparent' || bKind === 'transparent') {
		const other = aKind === 'transparent' ? bTrimmed : aTrimmed;
		const otherKind = colorKind(other);
		if (otherKind === 'transparent') return true;
		if (otherKind === 'functional' && parseRgbaZero(other)) return true;
		return false;
	}

	// currentColor shown literally, never equated with a value (R-7). Identical literals match.
	if (aKind === 'currentColor' || bKind === 'currentColor') {
		return aKind === 'currentColor' && bKind === 'currentColor';
	}

	// One side hex, other functional/keyword — shown literally, never equated.
	if (aKind === 'hex' && bKind !== 'hex') {
		const pa = parseHexColor(aTrimmed);
		if (!pa) return null; // unparseable hex → unknown
		return lower(aTrimmed) === lower(bTrimmed);
	}
	if (bKind === 'hex' && aKind !== 'hex') {
		const pb = parseHexColor(bTrimmed);
		if (!pb) return null;
		return lower(aTrimmed) === lower(bTrimmed);
	}

	// Hex vs hex — short↔long only (components compared, never converted).
	if (aKind === 'hex' && bKind === 'hex') {
		const pa = parseHexColor(aTrimmed);
		const pb = parseHexColor(bTrimmed);
		if (!pa || !pb) return null; // unparseable color → unknown (R-7)
		return pa.r === pb.r && pa.g === pb.g && pa.b === pb.b && pa.a === pb.a;
	}

	// Functional forms — literal compare (no conversion); broken → unknown.
	if (aKind === 'functional' || bKind === 'functional') {
		if (isBrokenFunctional(aTrimmed) || isBrokenFunctional(bTrimmed)) return null;
		return lower(aTrimmed) === lower(bTrimmed);
	}

	// Non-color-shaped values compared as literals.
	return lower(aTrimmed) === lower(bTrimmed);
}

function valueMatches(aValue: string, bValue: string, property: string): boolean | null {
	const aTrimmed = aValue.trim();
	const bTrimmed = bValue.trim();
	if (aTrimmed === '' || bTrimmed === '') return null;

	const aKind = colorKind(aTrimmed);
	const bKind = colorKind(bTrimmed);
	if (aKind !== 'other' || bKind !== 'other') {
		return colorValuesEqual(aTrimmed, bTrimmed);
	}
	return valuesEqualRaw(property, aTrimmed, bTrimmed);
}

function codeSource(param: CodeParam): string {
	return `${param.selector} (line ${param.line})`;
}

export interface CompareOptions {
	/** False when the Figma side is absent entirely (metadata not passed). Defaults to true. */
	readonly metadataPassed?: boolean;
}

export function compareParameters(
	declarations: readonly CodeDeclaration[],
	figmaParameters: readonly FigmaParameterInput[],
	options: CompareOptions = {},
): ParameterVerdict[] {
	const metadataPassed = options.metadataPassed !== false;
	const codeGroups = groupCodeDeclarations(declarations);
	const figmaByName = new Map<string, FigmaParameterInput>();
	for (const p of figmaParameters) {
		const key = p.name.trim().toLowerCase();
		if (key.length > 0 && !figmaByName.has(key)) figmaByName.set(key, p);
	}

	const names = new Set<string>([...codeGroups.keys(), ...figmaByName.keys()]);
	const sortedNames = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

	const out: ParameterVerdict[] = [];
	for (const name of sortedNames) {
		const code = codeGroups.get(name) ?? null;
		const figma = figmaByName.get(name) ?? null;

		// --- Metadata absent: every code-side row is unknown with an honest reason ----
		if (!metadataPassed) {
			if (code === null) continue; // nothing honest to show — no code value, no metadata
			out.push({
				name,
				codeValue: code.value,
				codeToken: code.token,
				codeResolvedValue: code.resolvedValue,
				codeSource: codeSource(code),
				figmaValue: null,
				figmaToken: null,
				figmaResolvedValue: null,
				figmaProvenance: null,
				verdict: 'unknown',
				provenanceNote: 'metadata not passed',
			});
			continue;
		}

		// --- Figma-only parameter (no code declaration) ------------------------------
		if (code === null && figma !== null) {
			const figmaOnly = figma.mode === 'figma-only';
			out.push({
				name,
				codeValue: null,
				codeToken: null,
				codeResolvedValue: null,
				codeSource: null,
				figmaValue: figma.value ?? null,
				figmaToken: figma.token ?? null,
				figmaResolvedValue: figma.resolvedValue ?? null,
				figmaProvenance: figma.provenance ?? figma.mode ?? null,
				verdict: figmaOnly ? 'not-comparable' : 'missing-in-code',
				provenanceNote: figmaOnly ? 'figma-only concept — no code equivalent' : null,
			});
			continue;
		}

		// --- Code-only parameter (no Figma parameter) --------------------------------
		if (figma === null && code !== null) {
			out.push({
				name,
				codeValue: code.value,
				codeToken: code.token,
				codeResolvedValue: code.resolvedValue,
				codeSource: codeSource(code),
				figmaValue: null,
				figmaToken: null,
				figmaResolvedValue: null,
				figmaProvenance: null,
				verdict: 'missing-in-figma',
				provenanceNote: null,
			});
			continue;
		}

		// --- Both sides present ------------------------------------------------------
		const figmaMode = figma?.mode ?? null;
		if (figmaMode === 'not-applicable') {
			out.push({
				name,
				codeValue: code!.value,
				codeToken: code!.token,
				codeResolvedValue: code!.resolvedValue,
				codeSource: codeSource(code!),
				figmaValue: figma!.value ?? null,
				figmaToken: figma!.token ?? null,
				figmaResolvedValue: figma!.resolvedValue ?? null,
				figmaProvenance: figma!.provenance ?? figma!.mode ?? null,
				verdict: 'not-applicable',
				provenanceNote: null,
			});
			continue;
		}
		if (figmaMode === 'figma-only') {
			out.push({
				name,
				codeValue: code!.value,
				codeToken: code!.token,
				codeResolvedValue: code!.resolvedValue,
				codeSource: codeSource(code!),
				figmaValue: figma!.value ?? null,
				figmaToken: figma!.token ?? null,
				figmaResolvedValue: figma!.resolvedValue ?? null,
				figmaProvenance: figma!.provenance ?? figma!.mode ?? null,
				verdict: 'not-comparable',
				provenanceNote: 'figma-only concept — no code equivalent',
			});
			continue;
		}

		const codeValue = code!.value;
		const figmaValue = figma!.value ?? null;
		const codeToken = code!.token;
		const codeResolved = code!.resolvedValue;
		const figmaToken = figma!.token ?? null;
		const figmaResolved = figma!.resolvedValue ?? null;
		const figmaProvenance = figma!.provenance ?? figma!.mode ?? null;

		const codeEmpty = codeValue === null || codeValue.trim() === '';
		const figmaEmpty = figmaValue === null || figmaValue.trim() === '';
		if (codeEmpty || figmaEmpty) {
			const sides = [codeEmpty ? 'code' : null, figmaEmpty ? 'figma' : null].filter((s) => s !== null);
			out.push({
				name,
				codeValue,
				codeToken,
				codeResolvedValue: codeResolved,
				codeSource: codeSource(code!),
				figmaValue,
				figmaToken,
				figmaResolvedValue: figmaResolved,
				figmaProvenance,
				verdict: 'unknown',
				provenanceNote: sides.length === 2 ? 'both sides have an empty value' : `${sides[0]} side has an empty value`,
			});
			continue;
		}

		const codeTokenName = codeToken ?? extractVarName(codeValue);
		const figmaTokenName = figmaToken ?? extractVarName(figmaValue);
		const isDefault = figmaMode === 'default';
		const alsoSetNote = code!.alsoSetIn.length > 0 ? `also set in: ${code!.alsoSetIn.join(', ')}` : null;

		if (codeTokenName && figmaTokenName) {
			// Both sides token-bound — reported separately from raw value equality.
			if (codeTokenName !== figmaTokenName) {
				out.push({
					name,
					codeValue,
					codeToken: codeTokenName,
					codeResolvedValue: codeResolved,
					codeSource: codeSource(code!),
					figmaValue,
					figmaToken: figmaTokenName,
					figmaResolvedValue: figmaResolved,
					figmaProvenance,
					verdict: 'mismatch',
					provenanceNote: `tokens differ — code references ${codeTokenName}, Figma references ${figmaTokenName}`,
				});
				continue;
			}
			// Same token — resolved values compared; a broken/missing token is never match (R-7).
			if (codeResolved === null || figmaResolved === null) {
				const sides = [codeResolved === null ? 'code' : null, figmaResolved === null ? 'figma' : null].filter((s) => s !== null);
				const note = sides.length === 2 ? 'code and figma sides' : `${sides[0]!} side`;
				out.push({
					name,
					codeValue,
					codeToken: codeTokenName,
					codeResolvedValue: codeResolved,
					codeSource: codeSource(code!),
					figmaValue,
					figmaToken: figmaTokenName,
					figmaResolvedValue: figmaResolved,
					figmaProvenance,
					verdict: 'unknown',
					provenanceNote: `token ${codeTokenName} is not resolvable on the ${note}`,
				});
				continue;
			}
			const resolvedEqual = valueMatches(codeResolved, figmaResolved, name); // boolean | null
			const noteParts = [`token-bound: ${codeTokenName}`];
			if (isDefault && resolvedEqual === true) noteParts.push('default vs explicitly-set-equal');
			if (alsoSetNote) noteParts.push(alsoSetNote);
			if (resolvedEqual === false) noteParts.push(`conflict — code resolves to ${codeResolved}, Figma resolves to ${figmaResolved}`);
			out.push({
				name,
				codeValue,
				codeToken: codeTokenName,
				codeResolvedValue: codeResolved,
				codeSource: codeSource(code!),
				figmaValue,
				figmaToken: figmaTokenName,
				figmaResolvedValue: figmaResolved,
				figmaProvenance,
				verdict: resolvedEqual === true ? 'match' : resolvedEqual === null ? 'unknown' : 'mismatch',
				provenanceNote: noteParts.join('; '),
			});
			continue;
		}

		// Mixed — one side token-bound, the other raw: resolved value is compared, noted as such.
		if (codeTokenName || figmaTokenName) {
			const tokenSide = codeTokenName
				? { name: codeTokenName, resolved: codeResolved, raw: codeValue, side: 'code' }
				: { name: figmaTokenName, resolved: figmaResolved, raw: figmaValue, side: 'figma' };
			const otherRaw = codeTokenName ? figmaValue : codeValue;
			if (tokenSide.resolved === null) {
				out.push({
					name,
					codeValue,
					codeToken: codeTokenName,
					codeResolvedValue: codeResolved,
					codeSource: codeSource(code!),
					figmaValue,
					figmaToken: figmaTokenName,
					figmaResolvedValue: figmaResolved,
					figmaProvenance,
					verdict: 'unknown',
					provenanceNote: `token ${tokenSide.name} is not resolvable (${tokenSide.side} side)`,
				});
				continue;
			}
			const equivalent = valueMatches(tokenSide.resolved, otherRaw, name); // boolean | null
			const noteParts = [`token-bound ${tokenSide.side}-side resolves to ${tokenSide.resolved}; other side declares "${otherRaw}"`];
			if (isDefault && equivalent === true) noteParts.push('default vs explicitly-set-equal');
			if (alsoSetNote) noteParts.push(alsoSetNote);
			if (equivalent === false) noteParts.push(`conflict — ${tokenSide.side} side resolves to ${tokenSide.resolved}, other side declares "${otherRaw}"`);
			out.push({
				name,
				codeValue,
				codeToken: codeTokenName,
				codeResolvedValue: codeResolved,
				codeSource: codeSource(code!),
				figmaValue,
				figmaToken: figmaTokenName,
				figmaResolvedValue: figmaResolved,
				figmaProvenance,
				verdict: equivalent === true ? 'match' : equivalent === null ? 'unknown' : 'mismatch',
				provenanceNote: noteParts.join('; '),
			});
			continue;
		}

		// Raw vs raw — the documented normalization set only.
		const equal = valueMatches(codeValue, figmaValue, name);
		const noteParts: string[] = [];
		if (isDefault && equal === true) noteParts.push('default vs explicitly-set-equal');
		if (alsoSetNote) noteParts.push(alsoSetNote);
		if (equal === false) noteParts.push(`conflict — code declares "${codeValue}", Figma declares "${figmaValue}"`);
		out.push({
			name,
			codeValue,
			codeToken: null,
			codeResolvedValue: null,
			codeSource: codeSource(code!),
			figmaValue,
			figmaToken: null,
			figmaResolvedValue: null,
			figmaProvenance,
			verdict: equal === true ? 'match' : equal === null ? 'unknown' : 'mismatch',
			provenanceNote: noteParts.length > 0 ? noteParts.join('; ') : null,
		});
	}
	return out;
}

function extractVarName(value: string | null): string | null {
	if (!value) return null;
	const m = /var\(\s*(--[\w-]+)/.exec(value);
	return m ? m[1]! : null;
}

/** Conjunction rule for the component-level verdict (FR-025/FR-036). */
export function componentVerdict(verdicts: readonly ParameterVerdict[]): ParameterVerdictKind {
	// not-applicable rows are excluded from the requirement — their verdict is the whole basis of the row.
	const required = verdicts.filter((v) => v.verdict !== 'not-applicable');
	if (required.length === 0) return 'unknown';
	if (required.every((v) => v.verdict === 'match')) return 'match';
	if (required.some((v) => v.verdict === 'mismatch')) return 'mismatch';
	return 'unknown'; // missing-in-*, unknown, not-comparable — not match; nothing verifiable
}

export function buildCatalogPage(input: CatalogPageInput): CatalogPage {
	const { manifest, metadata = null, generatedAt } = input;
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

/**
 * The generator-owned chrome <style> block — the plugin's real styles are inlined verbatim below it.
 *
 * styles.css is built on Obsidian's runtime CSS variables (e.g. --background-primary,
 * --interactive-accent, --size-4-*), which are undefined in a standalone page — every var()
 * reference would be invalid at computed-value time and the preview would render as bare
 * text. The chrome therefore defines a documented shim of those variables with approximate
 * Obsidian default values (light + dark). This is NOT a pixel-perfect Obsidian render; it is
 * the honest "render the real markup + real plugin CSS with a documented default theme" path.
 * The shim is noted in the page header and in docs/catalog.md. It never defines --usm-*
 * (runtime properties the renderer sets inline) or Figma-derived values.
 */
export const CHROME_STYLE = `:root {
	color-scheme: light dark;
	--catalog-bg: white;
	--catalog-fg: #1a1a1a;
	--catalog-border: #d8d8d8;
	--catalog-muted: #6b6b6b;
	--catalog-accent: #0066cc;
	--background-primary: #ffffff;
	--background-primary-alt: #fafafa;
	--background-secondary: #f5f5f5;
	--background-modifier-border: #e0e0e0;
	--background-modifier-hover: #ededed;
	--text-normal: #383838;
	--text-muted: #8b8b8b;
	--text-faint: #b5b5b5;
	--interactive-accent: #5865f2;
	--link-color: #5865f2;
	--size-4-1: 4px;
	--size-4-2: 8px;
	--size-4-3: 12px;
	--radius-s: 4px;
	--radius-m: 8px;
	--font-smaller: 0.75rem;
	--font-small: 0.85rem;
	--font-ui-small: 0.8rem;
	--font-semibold: 600;
	--font-medium: 500;
	--font-bold: 700;
	--font-monospace: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
	:root {
		--catalog-bg: #1a1a1a;
		--catalog-fg: #e8e8e8;
		--catalog-border: #3a3a3a;
		--catalog-muted: #a8a8a8;
		--catalog-accent: #5aa9ff;
		--background-primary: #1e1e1e;
		--background-primary-alt: #181818;
		--background-secondary: #262626;
		--background-modifier-border: #3a3a3a;
		--background-modifier-hover: #333333;
		--text-normal: #e8e8e8;
		--text-muted: #a8a8a8;
		--text-faint: #7a7a7a;
		--interactive-accent: #7c9eff;
		--link-color: #7c9eff;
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
.capture-note { color: var(--catalog-muted); font-size: 0.85rem; font-style: italic; margin: 8px 0; }
.variant-panel { margin: 8px 0; border: 1px solid var(--catalog-border); border-radius: 8px; background: var(--catalog-bg); padding: 6px 12px; }
.variant-panel summary { cursor: pointer; font-weight: 600; font-size: 0.95rem; display: flex; align-items: center; gap: 8px; padding: 6px 0; list-style: none; }
.variant-panel summary::-webkit-details-marker { display: none; }
.variant-panel summary::before { content: '›'; display: inline-block; transition: transform 0.12s ease; color: var(--catalog-muted); margin-right: 6px; }
.variant-panel[open] summary::before { transform: rotate(90deg); }
.variant-default { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--catalog-accent); border: 1px solid var(--catalog-accent); border-radius: 6px; padding: 1px 6px; }
.variant-note { color: var(--catalog-muted); font-size: 0.8rem; margin: 4px 0 6px; }
.variant-panel .variant-params { margin-bottom: 8px; }
.variant-params { display: grid; grid-template-columns: 1fr; gap: 2px; margin: 0; }
.variant-row { display: grid; grid-template-columns: 140px 1fr; gap: 8px; font-size: 0.85rem; }
.variant-row dt { color: var(--catalog-muted); }
.variant-row dd { margin: 0; font-family: var(--font-monospace, ui-monospace, monospace); }
.nested-elements { list-style: none; padding: 0; margin: 6px 0 0; }
.nested-elements li { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; padding: 6px 10px; border: 1px solid var(--catalog-border); border-radius: 6px; margin: 4px 0; font-size: 0.85rem; }
.nested-elements .nested-name { font-weight: 600; }
.nested-elements .nested-kind { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--catalog-accent); }
.nested-elements .nested-depth { color: var(--catalog-muted); font-size: 0.75rem; }
.nested-elements .nested-props { color: var(--catalog-muted); font-family: var(--font-monospace, ui-monospace, monospace); font-size: 0.8rem; }
.nested-elements .nested-stop .nested-props { color: var(--catalog-muted); }
.nested-note { color: var(--catalog-muted); font-size: 0.8rem; margin: 2px 0 6px; }
.warnings { font-size: 0.85rem; }
.warnings li { color: var(--catalog-fg); }
.zero-components { text-align: center; color: var(--catalog-muted); border: 1px dashed var(--catalog-border); border-radius: 8px; padding: 32px; margin: 16px 0; }
`;

function renderEntryDefaultVariant(entry: CatalogEntry): string {
	const def = entry.metadata?.defaultVariant;
	if (!def) return '';
	return `<div><dt>default variant</dt><dd>${escapeHtml(def)}</dd></div>`;
}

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
${renderEntryDefaultVariant(entry)}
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

function formatNestedFill(f: CatalogNestedFill | null | undefined): string | null {
	if (!f || !f.value) return null;
	const op = f.opacity === undefined || f.opacity === null || f.opacity === 1 ? '' : ` @ ${f.opacity}`;
	return `${f.value}${op}`;
}

function formatNestedPadding(p: readonly [number, number, number, number] | null | undefined): string | null {
	if (!p) return null;
	const [l, r, t, b] = p;
	if (l === 0 && r === 0 && t === 0 && b === 0) return null;
	if (t === b && l === r) return t === l ? `${t}px` : `${t}px ${l}px`;
	return `${t}px ${r}px ${b}px ${l}px`;
}

function formatNestedProps(n: CatalogNestedElement): string {
	const parts: string[] = [];
	if (n.width !== undefined && n.width !== null && n.height !== undefined && n.height !== null) {
		parts.push(`${n.width}×${n.height}`);
	} else if (n.width !== undefined && n.width !== null) {
		parts.push(`${n.width}×`);
	} else if (n.height !== undefined && n.height !== null) {
		parts.push(`×${n.height}`);
	}
	if (n.borderRadius) parts.push(`radius ${n.borderRadius}px`);
	if (n.gap) parts.push(`gap ${n.gap}px`);
	const pad = formatNestedPadding(n.padding);
	if (pad) parts.push(`padding ${pad}`);
	if (n.layoutMode) parts.push(n.layoutMode.toLowerCase());
	const fill = formatNestedFill(n.fill);
	if (fill) parts.push(`fill ${fill}`);
	const stroke = formatNestedFill(n.stroke);
	if (stroke) parts.push(`stroke ${stroke}${n.strokeWeight ? ` ${n.strokeWeight}px` : ''}`);
	if (n.strokeWeight && !stroke) parts.push(`stroke-width ${n.strokeWeight}px`);
	if (n.fontFamily) parts.push(`${n.fontFamily}${n.fontStyle ? ` ${n.fontStyle}` : ''}${n.fontSize ? ` ${n.fontSize}px` : ''}`);
	if (n.lineHeight) parts.push(`line-height ${n.lineHeight}`);
	if (n.opacity !== undefined && n.opacity !== null && n.opacity !== 1) parts.push(`opacity ${n.opacity}`);
	return parts.join(' · ');
}

/**
 * Render the nested-elements inventory (default variant) — the captured
 * structure inside the component, honestly listed: kind, depth, and the
 * captured props. Nested instances/components are recorded as instances with
 * their stop note — never descended, never fabricated. This is NOT a CSS-class
 * mapping; it shows what was captured, not what renders.
 */
export function renderNestedElements(comp: CatalogMetadataComponent | null): string {
	if (!comp) {
		return '<h3>nested elements</h3>\n<div class="placeholder">nested elements: no session-side metadata</div>';
	}
	if (!comp.nestedElements || comp.nestedElements.length === 0) {
		return '<h3>nested elements</h3>\n<div class="placeholder">nested elements: none captured</div>';
	}
	const defaultNote = comp.defaultVariant ? `: ${escapeHtml(comp.defaultVariant)}` : '';
	const items = comp.nestedElements.map((n) => {
		const props = formatNestedProps(n);
		const isStop = n.note !== undefined && n.note !== null && (n.kind === 'INSTANCE' || n.kind === 'COMPONENT' || n.kind === 'COMPONENT_SET');
		const stop = isStop ? `<span class="cell-note">${escapeHtml(n.note ?? '')}</span>` : '';
		const propsLine = props ? `<span class="nested-props">${escapeHtml(props)}</span>` : '';
		return `<li class="nested-element${isStop ? ' nested-stop' : ''}"><span class="nested-name">${escapeHtml(n.name)}</span><span class="nested-kind">${escapeHtml(n.kind)}</span><span class="nested-depth">depth ${n.depth}</span>${propsLine}${stop}</li>`;
	}).join('\n');
	return `<h3>nested elements — default variant${defaultNote}</h3>\n<p class="nested-note">captured structure of the default variant only; nested instances are recorded as instances, never descended</p>\n<ul class="nested-elements">\n${items}\n</ul>`;
}

function formatVariantParams(params: readonly CatalogMetadataParameter[] | undefined): string {
	if (!params || params.length === 0) return '<span class="cell-missing">no parameters captured</span>';
	return params.map((p) => {
		const v = p.value ?? p.resolvedValue ?? null;
		return `<div class="variant-row"><dt>${escapeHtml(p.name)}</dt><dd>${v === null ? '<span class="cell-missing">not captured</span>' : escapeHtml(v)}</dd></div>`;
	}).join('\n');
}

/**
 * Render the per-variant inventory (component sets) — one <details> per
 * captured variant holding that variant's captured Figma-side parameters.
 * The default variant is open; the rest are collapsed. No JavaScript — the
 * page stays a static, self-contained document. Live preview still renders
 * only the default variant; the panels honestly show what was captured per
 * variant. Default parameters for the headline comparison stay in the
 * default variant only.
 */
export function renderVariantSwitcher(comp: CatalogMetadataComponent | null, entryId: string): string {
	if (!comp || !comp.variants || comp.variants.length === 0) {
		const note = comp?.note;
		return note ? `<p class="capture-note">capture note: ${escapeHtml(note)}</p>` : '';
	}
	const defaultIndex = Math.max(0, comp.variants.findIndex((v) => v.default === true));
	const defName = comp.defaultVariant ?? comp.variants[defaultIndex]?.name ?? '';
	const panels = comp.variants.map((v, i) => {
		const isDefault = i === defaultIndex;
		const open = isDefault ? ' open' : '';
		const badge = isDefault ? '<span class="variant-default">default</span>' : '';
		return `<details class="variant-panel" data-variant-index="${i}"${open}>\n<summary>${escapeHtml(v.name)} ${badge}</summary>\n<p class="variant-note">Figma-side root parameters — captured for this variant. Live preview renders only the default variant (${escapeHtml(defName)}).</p>\n<dl class="variant-params">${formatVariantParams(v.parameters)}</dl>\n</details>`;
	}).join('\n');
	const note = comp.note ? `<p class="capture-note">capture note: ${escapeHtml(comp.note)}</p>` : '';
	return `<div class="variant-switcher" data-component-id="${escapeHtml(entryId)}">\n<h3>variants — captured Figma-side parameters</h3>\n${panels}\n${note}</div>`;
}

/**
 * Render the parameter-comparison region (US3). One row per parameter, sorted
 * alphabetically by the engine — both sides' raw values shown (code: value +
 * token + resolvedValue + source; Figma: value + token + resolvedValue +
 * provenance), verdict column, provenance note. `unknown`/`missing-in-*`/
 * `not-applicable` are never rendered as `match` (FR-025/FR-036).
 */
export function renderComparisonRegion(
	comparison: readonly ParameterVerdict[] | null,
	unparsed: readonly UnparsedRule[] | null = null,
): string {
	const unparsedBlock = unparsed !== null && unparsed.length > 0
		? `\n<h4 class="unparsed-heading">unparsed rules (not parsed — listed, never guessed)</h4>\n<ul class="unparsed-list">\n${unparsed.map((u) => `<li><code>${escapeHtml(u.header)}</code> <span class="cell-source">line ${u.line}</span></li>`).join('\n')}\n</ul>`
		: '';
	if (comparison === null) {
		return '<h3>parameter comparison</h3>\n<div class="placeholder">parameter comparison: not wired (US3 — Phase 5)</div>';
	}
	if (comparison.length === 0) {
		return `<h3>parameter comparison</h3>\n<div class="placeholder">no parameters to compare</div>${unparsedBlock}`;
	}
	const verdict = componentVerdict(comparison);
	const required = comparison.filter((v) => v.verdict !== 'not-applicable');
	const detail = `${required.length} required, ${required.filter((v) => v.verdict === 'match').length} verified match`;
	const rows = comparison
		.map((v) => {
			const codeCell =
				v.codeValue === null
					? '<span class="cell-missing">missing-in-code</span>'
					: `<span class="value">${escapeHtml(v.codeValue)}</span>` +
						(v.codeToken ? `<span class="cell-token">${escapeHtml(v.codeToken)}${v.codeResolvedValue ? ` → ${escapeHtml(v.codeResolvedValue)}` : ' (unresolved)'}</span>` : '') +
						(v.codeSource ? `<span class="cell-source">${escapeHtml(v.codeSource)}</span>` : '');
			const figmaCell =
				v.figmaValue === null
					? '<span class="cell-missing">missing-in-figma</span>'
					: `<span class="value">${escapeHtml(v.figmaValue)}</span>` +
						(v.figmaToken ? `<span class="cell-token">${escapeHtml(v.figmaToken)}${v.figmaResolvedValue ? ` → ${escapeHtml(v.figmaResolvedValue)}` : ' (unresolved)'}</span>` : '') +
						(v.figmaProvenance ? `<span class="cell-source">${escapeHtml(v.figmaProvenance)}</span>` : '');
			const note = v.provenanceNote ? escapeHtml(v.provenanceNote) : '—';
			return `<tr><td class="param-name">${escapeHtml(v.name)}</td><td>${codeCell}</td><td>${figmaCell}</td><td data-verdict="${escapeHtml(v.verdict)}">${escapeHtml(v.verdict)}</td><td class="cell-note">${note}</td></tr>`;
		})
		.join('\n');
	return `<h3>parameter comparison</h3>\n<p class="comparison-summary" data-verdict="${escapeHtml(verdict)}">component verdict: ${escapeHtml(verdict)} <span class="summary-detail">(${escapeHtml(detail)})</span></p>\n<table class="comparison-table">\n<thead><tr><th>parameter</th><th>code</th><th>figma</th><th>verdict</th><th>note</th></tr></thead>\n<tbody>\n${rows}\n</tbody>\n</table>${unparsedBlock}`;
}

/**
 * Render the screenshot region (US4). Available → a referenced <img> carrying
 * provenance and an alt text, never embedded base64 and never evidence of
 * `match`. Everything else → an explicit labeled state with the reason — never
 * a broken <img> presented as a screenshot.
 */
export function renderScreenshotRegion(ref: ScreenshotRef | null): string {
	const h3 = '<h3>screenshot</h3>';
	if (ref === null) {
		return `${h3}\n<div class="placeholder">screenshot: not wired</div>`;
	}
	const notes = (ref.notes ?? []).length > 0
		? `\n<ul class="screenshot-notes">${(ref.notes ?? []).map((n) => `<li>${escapeHtml(n)}</li>`).join('\n')}</ul>`
		: '';
	if (ref.state === 'not-applicable') {
		return `${h3}\n<div class="screenshot-fallback" data-state="not-applicable">\n<p>screenshot not applicable — ${escapeHtml(ref.reason ?? 'no Figma counterpart')}</p>\n</div>`;
	}
	if (ref.state === 'available' && ref.src !== null) {
		const prov = ref.provenance;
		const provenanceRows = prov !== null
			? `<dl>
<div><dt>source/file</dt><dd>Figma file <code>${escapeHtml(prov.sourceFileKey)}</code></dd></div>
<div><dt>node</dt><dd>${escapeHtml(prov.nodeId)}</dd></div>
<div><dt>variant</dt><dd>${escapeHtml(prov.variant ?? 'unknown')}</dd></div>
<div><dt>mode</dt><dd>${escapeHtml(prov.mode ?? 'unknown')}</dd></div>
<div><dt>capture scale</dt><dd>${escapeHtml(prov.scale === null ? 'unknown' : String(prov.scale))}</dd></div>
<div><dt>capture size</dt><dd>${escapeHtml(prov.size ?? 'unknown')}</dd></div>
<div><dt>captured-at</dt><dd>${escapeHtml(prov.capturedAt ?? 'unknown')}</dd></div>
<div><dt>relationship to sync</dt><dd>${escapeHtml(prov.relationshipToSync ?? 'unknown')}</dd></div>
<div><dt>hidden layers</dt><dd>${prov.hiddenLayers.length > 0 ? escapeHtml(prov.hiddenLayers.join(', ')) : 'none recorded — hidden-layer caveat unverified'}</dd></div>
</dl>`
			: '<p class="placeholder">provenance incomplete — no session-side metadata</p>';
		return `${h3}
<figure class="screenshot">
<img src="${escapeHtml(ref.src)}" alt="${escapeHtml(ref.alt)}">
<figcaption>${provenanceRows}</figcaption>
</figure>${notes}`;
	}
	const reason = ref.reason ?? 'unknown reason';
	return `${h3}
<div class="screenshot-fallback" data-state="${escapeHtml(ref.state)}">
<p><span class="cell-missing">${escapeHtml(ref.state)}</span> — ${escapeHtml(reason)}</p>
</div>${notes}`;
}

function renderSection(entry: CatalogEntry): string {
	const verdict = entry.comparison === null ? 'unknown' : componentVerdict(entry.comparison);
	return `<section id="${escapeHtml(anchorFor(entry.id))}" data-anchor="${escapeHtml(anchorFor(entry.id))}" data-component-id="${escapeHtml(entry.id)}" data-status="${escapeHtml(entry.status)}" data-verdict="${escapeHtml(verdict)}">
${renderEntryHeader(entry)}
${renderPreviewRegion(entry.preview)}
${renderVariantSwitcher(entry.metadata, entry.id)}
${renderNestedElements(entry.metadata)}
${renderComparisonRegion(entry.comparison, entry.unparsed)}
${renderScreenshotRegion(entry.screenshot)}
${renderSyncRegion(entry.sync)}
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
