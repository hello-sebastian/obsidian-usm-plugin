#!/usr/bin/env node
/**
 * `sync/scripts/catalog.ts` — thin CLI entry point for the design-system catalog.
 *
 *   node sync/scripts/catalog.ts --manifest design-system.map.json --state sync-state.json [--figma <file>] [--preview-map <path>] [--out <dir>]
 *
 * READ-ONLY over inputs; never reads Figma directly (metadata enters as a
 * session-side JSON file); never writes any source file; never imports by the
 * plugin. exit 0 ok / 1 invalid input / 2 write failure / 3 unexpected.
 * stderr carries progress notes only — stdout is one JSON summary (or one
 * JSON error object), never partial page content.
 *
 * The preview stage (US2 / T009): the preview runner (sync/scripts/
 * catalog-runner.ts) is bundled once per invocation (esbuild, temp dir outside
 * the repo), then renders the recorded fixture per entry and the real extracted
 * markup is embedded (or the honest fallback marker is). Per-entry failures are
 * contained — never abort the other entries. An unrecoverable runner/bundle
 * failure is NOT contained — the page is left untouched and generation exits 3.
 */
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isErr } from '../domain/errors.ts';
import { hashManifest, isIso8601, MANIFEST_VERSION, validateManifest, type Manifest } from '../domain/manifest.ts';
import { attachComparison, attachPreviews, attachScreenshots, attachSync, buildCatalogPage, buildScreenshotRef, buildSyncEntryView, compareParameters, derivedScreenshotPath, extractCodeStyles, renderPage, SKELETON_NOT_VERIFIED, type CatalogMetadata, type CatalogPage, type FigmaParameterInput, type ParameterVerdict, type PreviewResult, type ScreenshotFileCheck, type ScreenshotRef, type SyncEntryView } from '../domain/catalog.ts';
import { computeDrift, type DriftComponent, type FigmaComponent, type FigmaNested, type FigmaMetadata, type SyncState, type SyncStateComponent } from '../domain/drift.ts';
import { emitJson, parseCliArgs } from '../lib/cli.ts';
import { loadJsonFile, listFiles, readBinaryFile, readTextFile, resolveRepoRoot, resolveRepoPath, writeAtomic } from '../lib/io.ts';

function usage(): string {
	return 'usage: node sync/scripts/catalog.ts --manifest <path> --state <path> [--figma <file>] [--preview-map <path>] [--out <dir>]';
}

function failInput(code: string, detail: string): number {
	emitJson({ status: 'error', error: { code, message: detail } });
	return 1;
}

function validateSyncState(raw: unknown): SyncState | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const s = raw as Record<string, unknown>;
	if (s.version !== '1') return null;
	if (s.lastSyncRunId !== null && typeof s.lastSyncRunId !== 'string') return null;
	if (s.lastSyncAt !== null && typeof s.lastSyncAt !== 'string') return null;
	if (typeof s.manifestHash !== 'string') return null;
	if (typeof s.components !== 'object' || s.components === null || Array.isArray(s.components)) return null;
	// Each per-component record: status is a string (any value, never corrected) and
	// lastSyncedAt is a string or null — a wrong-typed record is untrustworthy input.
	for (const [id, recRaw] of Object.entries(s.components as Record<string, unknown>)) {
		if (typeof recRaw !== 'object' || recRaw === null || Array.isArray(recRaw)) return null;
		const r = recRaw as Record<string, unknown>;
		if (typeof r.status !== 'string') return null;
		if (r.lastSyncedAt !== null && typeof r.lastSyncedAt !== 'string') return null;
		void id;
	}
	return raw as SyncState;
}

function isNonEmptyString(v: unknown): v is string {
	return typeof v === 'string' && v.trim().length > 0;
}

function isVariantSelectors(v: unknown): boolean {
	if (v === undefined) return true; // absent → treated as {}
	if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
	return Object.values(v as Record<string, unknown>).every((value) => isNonEmptyString(value));
}

function isFixtureShape(v: unknown): boolean {
	if (v === null || v === undefined) return true;
	return typeof v === 'object' && !Array.isArray(v);
}

function validatePreviewMap(raw: unknown): { ok: true; map: Record<string, unknown>; defaultInlineCap: number; fallbackReason: string } | { ok: false; error: string } {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'preview-map must be a JSON object' };
	const map = raw as Record<string, unknown>;
	if (map.defaultInlineCap !== undefined && (typeof map.defaultInlineCap !== 'number' || map.defaultInlineCap < 1 || map.defaultInlineCap > 4)) {
		return { ok: false, error: 'defaultInlineCap must be a number between 1 and 4' };
	}
	if (map.fallbackReason !== undefined && !isNonEmptyString(map.fallbackReason)) {
		return { ok: false, error: 'fallbackReason must be a non-empty string' };
	}
	if (map.note !== undefined && !isNonEmptyString(map.note)) {
		return { ok: false, error: 'note must be a non-empty string' };
	}
	if (typeof map.components !== 'object' || map.components === null || Array.isArray(map.components)) {
		return { ok: false, error: 'components must be an object keyed by manifest id' };
	}
	const components = map.components as Record<string, unknown>;
	for (const [id, targetRaw] of Object.entries(components)) {
		if (typeof targetRaw !== 'object' || targetRaw === null || Array.isArray(targetRaw)) {
			return { ok: false, error: `components.${id} must be an object` };
		}
		const t = targetRaw as Record<string, unknown>;
		if (t.module !== undefined && !isNonEmptyString(t.module)) return { ok: false, error: `components.${id}.module must be a non-empty string` };
		if (t.export !== undefined && t.export !== null && !isNonEmptyString(t.export)) return { ok: false, error: `components.${id}.export must be a string or null` };
		if (!isFixtureShape(t.fixture)) return { ok: false, error: `components.${id}.fixture must be an object or null` };
		if (t.extractor !== undefined && t.extractor !== null && !isNonEmptyString(t.extractor)) return { ok: false, error: `components.${id}.extractor must be a string or null` };
		if (t.compareExtractor !== undefined && t.compareExtractor !== null && !isNonEmptyString(t.compareExtractor)) return { ok: false, error: `components.${id}.compareExtractor must be a string or null` };
		if (!isVariantSelectors(t.variantSelectors)) return { ok: false, error: `components.${id}.variantSelectors must map to non-empty strings` };
		if (t.inlineCap !== undefined && (typeof t.inlineCap !== 'number' || t.inlineCap < 1 || t.inlineCap > 4)) return { ok: false, error: `components.${id}.inlineCap must be a number between 1 and 4` };
		if (!isNonEmptyString(t.fallbackReason)) return { ok: false, error: `components.${id}.fallbackReason must be a non-empty string` };
	}
	return {
		ok: true,
		map: components,
		defaultInlineCap: typeof map.defaultInlineCap === 'number' ? map.defaultInlineCap : 4,
		fallbackReason: typeof map.fallbackReason === 'string' ? map.fallbackReason : 'no renderable target for this component',
	};
}

function validateMetadata(raw: unknown): CatalogMetadata | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const m = raw as Record<string, unknown>;
	if (!isNonEmptyString(m.fileKey) || !isNonEmptyString(m.nodeId)) return null;
	if (!Array.isArray(m.components)) return null;
	if (m.duplicates !== undefined) {
		if (!Array.isArray(m.duplicates)) return null;
		for (const dupRaw of m.duplicates) {
			if (typeof dupRaw !== 'object' || dupRaw === null || Array.isArray(dupRaw)) return null;
			const d = dupRaw as Record<string, unknown>;
			if (!isNonEmptyString(d.nodeId)) return null;
			if (d.pairedWith !== undefined && d.pairedWith !== null && typeof d.pairedWith !== 'string') return null;
			if (d.note !== undefined && d.note !== null && typeof d.note !== 'string') return null;
		}
	}
	for (const compRaw of m.components) {
		if (typeof compRaw !== 'object' || compRaw === null) return null;
		const c = compRaw as Record<string, unknown>;
		if (!isNonEmptyString(c.nodeId) || !isNonEmptyString(c.name)) return null;
		if (c.parameters !== undefined) {
			if (!Array.isArray(c.parameters)) return null;
			for (const paramRaw of c.parameters) {
				if (typeof paramRaw !== 'object' || paramRaw === null) return null;
				const p = paramRaw as Record<string, unknown>;
				if (!isNonEmptyString(p.name)) return null;
				for (const key of ['value', 'token', 'resolvedValue', 'provenance', 'mode'] as const) {
					if (p[key] !== undefined && p[key] !== null && typeof p[key] !== 'string') return null;
				}
			}
		}
		if (c.defaultVariant !== undefined && c.defaultVariant !== null && typeof c.defaultVariant !== 'string') return null;
		if (c.note !== undefined && c.note !== null && typeof c.note !== 'string') return null;
		if (c.nestedElements !== undefined) {
			if (!Array.isArray(c.nestedElements)) return null;
			for (const elRaw of c.nestedElements) {
				if (typeof elRaw !== 'object' || elRaw === null || Array.isArray(elRaw)) return null;
				const el = elRaw as Record<string, unknown>;
				if (!isNonEmptyString(el.name) || !isNonEmptyString(el.kind)) return null;
				if (typeof el.depth !== 'number' || !Number.isFinite(el.depth) || el.depth < 1) return null;
				if (el.nodeId !== undefined && el.nodeId !== null && typeof el.nodeId !== 'string') return null;
				if (el.layoutMode !== undefined && el.layoutMode !== null && typeof el.layoutMode !== 'string') return null;
				if (el.lineHeight !== undefined && el.lineHeight !== null && typeof el.lineHeight !== 'string') return null;
				if (el.fontFamily !== undefined && el.fontFamily !== null && typeof el.fontFamily !== 'string') return null;
				if (el.fontStyle !== undefined && el.fontStyle !== null && typeof el.fontStyle !== 'string') return null;
				if (el.note !== undefined && el.note !== null && typeof el.note !== 'string') return null;
				if (el.letterSpacing !== undefined && el.letterSpacing !== null && typeof el.letterSpacing !== 'string' && typeof el.letterSpacing !== 'number') return null;
				for (const key of ['width', 'height', 'borderRadius', 'gap', 'strokeWeight', 'fontSize', 'opacity'] as const) {
					if (el[key] !== undefined && el[key] !== null && typeof el[key] !== 'number') return null;
				}
				if (el.padding !== undefined && el.padding !== null) {
					if (!Array.isArray(el.padding) || el.padding.length !== 4) return null;
					if (el.padding.some((p) => typeof p !== 'number' || !Number.isFinite(p))) return null;
				}
				for (const key of ['fill', 'stroke'] as const) {
					if (el[key] !== undefined && el[key] !== null) {
						const f = el[key] as Record<string, unknown>;
						if (typeof f !== 'object' || Array.isArray(f)) return null;
						if (!isNonEmptyString(f.value)) return null;
						if (f.opacity !== undefined && f.opacity !== null && typeof f.opacity !== 'number') return null;
					}
				}
			}
		}
		if (c.variants !== undefined) {
			if (!Array.isArray(c.variants)) return null;
			// Variant names may repeat — the duplicated-pair case (e.g. Icon=Chevron
			// Backward, stored twice as 25:2036/25:2040) is reported, never merged, and
			// rendered as two panels. Only nodeId or `default` identity is unique-ish.
			for (const vRaw of c.variants) {
				if (typeof vRaw !== 'object' || vRaw === null || Array.isArray(vRaw)) return null;
				const v = vRaw as Record<string, unknown>;
				if (!isNonEmptyString(v.name)) return null;
				if (v.nodeId !== undefined && v.nodeId !== null && typeof v.nodeId !== 'string') return null;
				if (v.default !== undefined && typeof v.default !== 'boolean') return null;
				if (v.parameters !== undefined) {
					if (!Array.isArray(v.parameters)) return null;
					for (const paramRaw of v.parameters) {
						if (typeof paramRaw !== 'object' || paramRaw === null || Array.isArray(paramRaw)) return null;
						const p = paramRaw as Record<string, unknown>;
						if (!isNonEmptyString(p.name)) return null;
						for (const key of ['value', 'token', 'resolvedValue', 'provenance', 'mode'] as const) {
							if (p[key] !== undefined && p[key] !== null && typeof p[key] !== 'string') return null;
						}
					}
				}
			}
		}
		if (c.screenshot !== undefined && c.screenshot !== null) {
			if (typeof c.screenshot !== 'object' || Array.isArray(c.screenshot)) return null;
			const sc = c.screenshot as Record<string, unknown>;
			for (const key of ['src', 'capturedAt', 'size', 'variant', 'mode', 'relationshipToSync'] as const) {
				if (sc[key] !== undefined && sc[key] !== null && typeof sc[key] !== 'string') return null;
			}
			if (sc.scale !== undefined && sc.scale !== null && typeof sc.scale !== 'number' && typeof sc.scale !== 'string') return null;
			if (sc.hiddenLayers !== undefined && (!Array.isArray(sc.hiddenLayers) || sc.hiddenLayers.some((l) => typeof l !== 'string'))) return null;
		}
	}
	return raw as CatalogMetadata;
}

/** Class names from an extractor selector (".usm-story-card" → ["usm-story-card"]). */
function classesFromSelector(selector: string): string[] {
	return [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!);
}

/** Class names of the component root — the outermost element's classes as
 *  rendered. The comparison table covers the component's own declarations
 *  (its root, the element the user sees); the sub-element classes stay in
 *  the live preview, where they belong. */
function classesFromRootMarkup(markup: string): string[] {
	const rootOpen = markup.match(/<[a-z][^>]*class="([^"]+)"[^>]*>/i);
	if (!rootOpen) return [];
	return rootOpen[1]!.split(/\s+/).filter(Boolean);
}

function figmaParamsOf(comp: { parameters?: readonly { name: string; value?: string | null; token?: string | null; resolvedValue?: string | null; provenance?: string | null; mode?: string | null }[] | undefined }): FigmaParameterInput[] {
	return (comp.parameters ?? []).map((p) => ({
		name: p.name,
		value: p.value ?? null,
		token: p.token ?? null,
		resolvedValue: p.resolvedValue ?? null,
		provenance: p.provenance ?? null,
		mode: p.mode ?? null,
	}));
}

/** PNG magic bytes — checked read-only; the page never embeds image content. */
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function checkScreenshotFile(path: string): ScreenshotFileCheck {
	const bytes = readBinaryFile(path);
	if (!bytes.ok) {
		// ENOENT → honestly missing; any other failure (EACCES/EPERM/…) → unreadable.
		if (bytes.error.code === 'unreadable-file') {
			// Code-level only — the fs detail embeds the absolute path, which must never
			// be rendered into the page (contracts/catalog-output.md: no absolute paths).
			return { exists: false, sizeBytes: 0, magicOk: false, unreadableReason: bytes.error.code };
		}
		return { exists: false, sizeBytes: 0, magicOk: false };
	}
	const sizeBytes = bytes.value.length;
	const magicOk = sizeBytes >= PNG_MAGIC.length && bytes.value.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC);
	return { exists: true, sizeBytes, magicOk };
}

/**
 * The screenshot stage (US4 / T014) — the reference path is derived from the
 * component-id (never node-id), the file is checked read-only, and the ref is
 * built from the session-side metadata. metadata absent → provenance marked
 * incomplete, never fabricated; the page never embeds image content.
 */
function attachScreenshotsStage(page: CatalogPage, metadata: CatalogMetadata | null, outDir: string, manifestIds: ReadonlySet<string>): CatalogPage {
	const refs: (ScreenshotRef | null)[] = [];
	for (const entry of page.entries) {
		const relPath = derivedScreenshotPath(entry.id);
		const file = relPath === null
			? { exists: false, sizeBytes: 0, magicOk: false, unreadableReason: undefined }
			: checkScreenshotFile(join(outDir, relPath));
		refs.push(buildScreenshotRef({
			entry,
			metadata,
			file,
			preview: entry.preview,
			isMetadataOnly: !manifestIds.has(entry.id),
		}));
	}
	return attachScreenshots(page, refs);
}

/**
 * The parameter-comparison stage (US3 / T013) — pure: declarations are extracted
 * from styles.css via the component's recorded selectors; the Figma side comes
 * from session-side metadata. Never reads Figma; never invents values.
 * metadata absent → every code-side row is unknown with "metadata not passed".
 */
function attachComparisonStage(page: CatalogPage, stylesCss: string, metadata: CatalogMetadata | null, previewMap: Record<string, unknown>): CatalogPage {
	const byId = new Map<string, { comparison: readonly ParameterVerdict[]; unparsed: readonly { header: string; line: number }[] }>();
	for (const entry of page.entries) {
		const targetRaw = previewMap[entry.id] as Record<string, unknown> | undefined;
		const extractor = typeof targetRaw?.compareExtractor === 'string'
			? targetRaw.compareExtractor
			: (typeof targetRaw?.extractor === 'string' ? targetRaw.extractor : null);
		// Derive the comparison classes from the rendered markup when available
		// (the component sub-tree the user actually sees); fall back to the
		// recorded extractor only when the preview is unavailable/empty.
		const markup = entry.preview?.markup ?? null;
		const classes = markup ? classesFromRootMarkup(markup) : (extractor ? classesFromSelector(extractor) : []);
		const extracted = classes.length > 0 ? extractCodeStyles(stylesCss, classes) : { declarations: [], unparsed: [] };
		const figmaComp = metadata?.components.find((c) => c.nodeId === entry.figmaNodeId) ?? null;
		const figmaParams = figmaComp ? figmaParamsOf(figmaComp) : [];
		const comparison = compareParameters(extracted.declarations, figmaParams, { metadataPassed: metadata !== null });
		byId.set(entry.id, { comparison, unparsed: extracted.unparsed });
	}
	return attachComparison(page, byId);
}

/** Honest pass-through of session-side metadata to the 004 drift shape — `nested`
 *  records a boolean in our fixture (never an honest FigmaNested object), so it
 *  degrades to null rather than a fabricated object. `kind` is never read by
 *  drift; it is passed through for honesty, never invented. */
function toFigmaMetadata(metadata: CatalogMetadata): FigmaMetadata {
	const components: FigmaComponent[] = metadata.components.map((c) => ({
		nodeId: c.nodeId,
		name: c.name,
		kind: typeof c.kind === 'string' && c.kind.trim().length > 0 ? c.kind : 'unknown',
		nested: isPlainObject(c.nested) ? (c.nested as FigmaNested) : null,
	}));
	const duplicates = (metadata.duplicates ?? []).map((d) => ({
		nodeId: d.nodeId,
		...(d.pairedWith !== undefined ? { pairedWith: d.pairedWith } : {}),
	}));
	return {
		fileKey: metadata.fileKey,
		nodeId: metadata.nodeId,
		components,
		...(duplicates.length > 0 ? { duplicates } : {}),
	};
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Fixed runId + clock for the drift report — never embedded in the page, never random.
 *  `now` is only used for the report's timestamp (never rendered), so a fixed
 *  value keeps the report deterministic; it is NOT the generation timestamp. */
const FIXED_RUN_ID = 'catalog-run';
const FIXED_NOW = '2026-01-01T00:00:00.000Z';

/**
 * The sync stage (US5 / T016) — re-runs the 004 pure `computeDrift()` (never
 * re-implemented) with session-side inputs when metadata was passed; otherwise
 * the honest local fallback: `hashManifest(manifest) === syncState.manifestHash`
 * (never computeDrift with empty metadata — that fabricates `missing-figma-node`).
 * Drift-derived duplicates never merge with manifest `duplicates[]` — both
 * surface as per-entry warnings.
 */
function attachSyncStage(
	page: CatalogPage,
	manifest: Manifest,
	syncState: SyncState,
	metadata: CatalogMetadata | null,
	generatedAt: string,
): CatalogPage {
	const manifestById = new Map(manifest.components.map((c) => [c.id, c]));
	const manifestDupNodeIds = new Set<string>();
	for (const c of manifest.components) for (const d of c.duplicates ?? []) manifestDupNodeIds.add(d.nodeId);

	let driftById = new Map<string, DriftComponent>();
	let fresh = false;
	const driftWarningsById = new Map<string, string[]>();
	if (metadata !== null) {
		const report = computeDrift(manifest, syncState, toFigmaMetadata(metadata), {
			now: FIXED_NOW, // fixed clock — deterministic, never embedded in the page
			runId: FIXED_RUN_ID, // injected fixed — never embedded in the page
		});
		fresh = report.fresh;
		for (const dc of report.components) {
			driftById.set(dc.id, dc);
			const extras = dc.duplicates.filter((d) => !manifestDupNodeIds.has(d.nodeId));
			if (extras.length > 0) {
				driftWarningsById.set(dc.id, extras.map((d) => `duplicate-node-id: ${d.nodeId}${d.pairedWith !== undefined ? ` (paired with ${d.pairedWith})` : ''}`));
			}
		}
	} else {
		fresh = hashManifest(manifest) === syncState.manifestHash;
	}

	const views = page.entries.map((entry): SyncEntryView | null => {
		const manifestComp = manifestById.get(entry.id) ?? null;
		const stateRecord: SyncStateComponent | null = syncState.components[entry.id] ?? null;
		const drift = driftById.get(entry.id) ?? null;
		return buildSyncEntryView({
			entry,
			manifest: manifestComp,
			stateRecord,
			drift,
			fresh,
			referenceNow: generatedAt,
			metadataPassed: metadata !== null,
		});
	});

	const merged: CatalogPage = {
		...page,
		entries: page.entries.map((entry) => {
			const extras = driftWarningsById.get(entry.id);
			if (!extras) return entry;
			const seen = new Set(entry.warnings);
			const freshExtras = extras.filter((w) => !seen.has(w));
			return freshExtras.length === 0 ? entry : { ...entry, warnings: [...entry.warnings, ...freshExtras] };
		}),
	};

	return attachSync(merged, views);
}

function baseName(p: string): string {
	const parts = p.replace(/\\/g, '/').split('/');
	return parts[parts.length - 1] ?? p;
}

interface LoadedRunner {
	renderPreview: (target: unknown, opts: { repoRoot: string }) => PreviewResult;
	cleanup: () => void;
}

/**
 * Bundle the preview runner once per invocation (esbuild, temp dir outside the
 * repo) and import it as a module. Throws if the bundle cannot be built — the
 * caller treats that as unrecoverable (exit 3, prior page untouched).
 */
async function loadRunner(repoRoot: string): Promise<LoadedRunner> {
	const require = createRequire(join(repoRoot, 'package.json'));
	const { build } = require('esbuild') as typeof import('esbuild');
	const outDir = mkdtempSync(join(tmpdir(), 'usm-catalog-runner-'));
	const outFile = join(outDir, 'catalog-runner.mjs');
	try {
		await build({
			entryPoints: [join(repoRoot, 'sync/scripts/catalog-runner.ts')],
			bundle: true,
			platform: 'node',
			format: 'esm',
			target: 'node22',
			alias: { obsidian: resolve(repoRoot, 'tests/helpers/obsidian-stub.ts') },
			outfile: outFile,
			external: ['jsdom'],
			logLevel: 'silent',
		});
		// eslint-disable-next-line no-unsanitized/method -- esbuild-built bundle in a temp dir outside the repo; never user-supplied
		const mod = await import(outFile) as { renderPreview: LoadedRunner['renderPreview'] };
		return {
			renderPreview: mod.renderPreview,
			cleanup: () => rmSync(outDir, { recursive: true, force: true }),
		};
	} catch (err) {
		// The temp bundle is never left behind — even on import failure.
		rmSync(outDir, { recursive: true, force: true });
		throw new Error(`could not bundle the preview runner: ${err instanceof Error ? err.message : String(err)}`);
	}
}

/** Honest unavailable fallback — never a fabricated preview. */
function unavailablePreview(reason: string): PreviewResult {
	return {
		state: 'preview-unavailable',
		nondeterministic: false,
		markup: null,
		reason,
		error: null,
		context: { variant: 'default', state: 'unspecified', theme: 'unspecified', locale: 'en', viewport: 'default' },
		variants: [],
	};
}

/**
 * Resolve + render one entry's preview. Every failure mode is contained — the
 * entry degrades to an honest marker and never aborts the others. The runner
 * is never allowed to throw out of this function.
 */
function previewForEntry(
	entryId: string,
	components: Record<string, unknown>,
	defaultInlineCap: number,
	fallbackReason: string,
	render: LoadedRunner['renderPreview'],
	repoRoot: string,
): PreviewResult {
	const targetRaw = Object.prototype.hasOwnProperty.call(components, entryId)
		? (components[entryId] as Record<string, unknown>)
		: null;
	// No target at all (metadata-only entry, missing map entry) — honest
	// unavailable, never a fabricated preview; the runner itself handles
	// targets that declare no renderable render (icon-frame / button).
	if (targetRaw === null) {
		return unavailablePreview('unmapped — no preview target (not a manifest component)');
	}

	const runnerTarget = {
		module: typeof targetRaw.module === 'string' ? targetRaw.module : null,
		export: typeof targetRaw.export === 'string' ? targetRaw.export : null,
		fixture: typeof targetRaw.fixture === 'object' && targetRaw.fixture !== null && !Array.isArray(targetRaw.fixture) ? (targetRaw.fixture as Record<string, unknown>) : null,
		extractor: typeof targetRaw.extractor === 'string' ? targetRaw.extractor : null,
		variantSelectors: typeof targetRaw.variantSelectors === 'object' && targetRaw.variantSelectors !== null && !Array.isArray(targetRaw.variantSelectors) ? (targetRaw.variantSelectors as Record<string, string>) : {},
		inlineCap: typeof targetRaw.inlineCap === 'number' ? targetRaw.inlineCap : defaultInlineCap,
		fallbackReason: typeof targetRaw.fallbackReason === 'string' ? targetRaw.fallbackReason : fallbackReason,
	};

	let result: PreviewResult;
	try {
		result = render(runnerTarget, { repoRoot });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		result = {
			state: 'preview-error',
			nondeterministic: false,
			markup: null,
			reason: `renderer threw: ${msg}`,
			error: msg,
			context: { variant: 'default', state: 'unspecified', theme: 'unspecified', locale: 'en', viewport: 'default' },
			variants: [],
		};
	}

	// Inline cap: at most `inlineCap` variants (default variant included), the
	// overflow is reported as an honest marker — never silently dropped.
	const cap = typeof runnerTarget.inlineCap === 'number' ? Math.min(runnerTarget.inlineCap, 4) : 4;
	const total = result.variants.length;
	const shown = result.state === 'rendered' ? result.variants.slice(0, cap) : result.variants;
	const hidden = total - shown.length;
	if (hidden > 0) {
		result = { ...result, variants: shown, hiddenVariantCount: hidden };
	} else {
		result = { ...result, variants: shown };
	}
	return result;
}

function failWrite(detail: string): number {
	emitJson({ status: 'error', error: { code: 'write-failure', message: detail } });
	return 2;
}

async function main(): Promise<number> {
	const { values, help } = parseCliArgs(process.argv.slice(2), ['--manifest', '--state', '--figma', '--preview-map', '--out']);
	if (help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (!values.manifest || !values.state) return failInput('missing-input', usage());

	const repoRoot = resolveRepoRoot(undefined);
	const manifestPath = resolveRepoPath(repoRoot, values.manifest);
	const statePath = resolveRepoPath(repoRoot, values.state);
	const previewMapPath = resolveRepoPath(repoRoot, values['preview-map'] ?? 'sync/scripts/catalog-preview-map.json');
	const stylesPath = resolveRepoPath(repoRoot, 'styles.css');
	const outDir = resolveRepoPath(repoRoot, values.out ?? 'docs/design-system-catalog');

	// manifest — the 004 validator refuses an empty components array; the 005
	// catalog contract explicitly accepts it (valid zero-component page), so the
	// zero case is checked against the same shape contract directly.
	const manifestInput = loadJsonFile(manifestPath);
	if (isErr(manifestInput)) return failInput('missing-input', manifestInput.error.detail);
	let manifest: Manifest;
	let findings: readonly string[] = [];
	const rawManifest = manifestInput.value;
	const isZero = typeof rawManifest === 'object' && rawManifest !== null && !Array.isArray(rawManifest) && Array.isArray((rawManifest as Record<string, unknown>).components) && ((rawManifest as Record<string, unknown>).components as unknown[]).length === 0;
	if (isZero) {
		const raw = rawManifest as Record<string, unknown>;
		if (raw.version !== MANIFEST_VERSION || !isIso8601(raw.updatedAt)) {
			return failInput('invalid-manifest', 'invalid manifest: version must be "1" and updatedAt must be ISO-8601');
		}
		manifest = { version: '1', updatedAt: raw.updatedAt, components: [] };
	} else {
		const mv = validateManifest(rawManifest, { repoRoot, existingFiles: listFiles(repoRoot) });
		if (!mv.ok || !mv.manifest) return failInput('invalid-manifest', `invalid manifest: ${mv.errors.map((e) => e.detail).join('; ')}`);
		manifest = mv.manifest;
		findings = mv.findings.map((f) => f.detail);
	}

	// state
	const stateInput = loadJsonFile(statePath);
	if (isErr(stateInput)) return failInput('missing-input', stateInput.error.detail);
	const syncState = validateSyncState(stateInput.value);
	if (!syncState) return failInput('invalid-state', `invalid sync-state: ${values.state}`);

	// preview-map
	const mapInput = loadJsonFile(previewMapPath);
	if (isErr(mapInput)) return failInput('missing-input', mapInput.error.detail);
	const mapCheck = validatePreviewMap(mapInput.value);
	if (!mapCheck.ok) return failInput('invalid-preview-map', `invalid preview-map: ${mapCheck.error}`);
	for (const comp of manifest.components) {
		if (!Object.prototype.hasOwnProperty.call(mapCheck.map, comp.id)) return failInput('invalid-preview-map', `invalid preview-map: missing entry for "${comp.id}"`);
	}

	// styles.css — the only fs read beyond the inputs
	const stylesResult = readTextFile(stylesPath);
	if (!stylesResult.ok) return failInput('missing-input', stylesResult.error.detail);

	// optional session-side Figma metadata
	let metadata: CatalogMetadata | null = null;
	if (values.figma) {
		const figmaPath = resolveRepoPath(repoRoot, values.figma);
		const figmaInput = loadJsonFile(figmaPath);
		if (isErr(figmaInput)) return failInput('missing-input', figmaInput.error.detail);
		const metaCheck = validateMetadata(figmaInput.value);
		if (!metaCheck) return failInput('invalid-metadata', `invalid Figma metadata: ${values.figma}`);
		metadata = metaCheck;
	}

	const generatedAt = new Date().toISOString();
	const page: CatalogPage = buildCatalogPage({
		manifest,
		metadata,
		generatedAt,
		manifestLabel: baseName(manifestPath),
		stateLabel: baseName(statePath),
		metadataLabel: values.figma ? baseName(resolveRepoPath(repoRoot, values.figma)) : null,
		// Honesty: the header lists what is NOT yet wired. Preview (US2), comparison (US3) and
		// screenshot provenance (US4) are wired by this pipeline — never claim them unwired.
		notVerified: [...SKELETON_NOT_VERIFIED],
		findings,
	});

	// preview stage (US2) — bundled once, rendered per entry, contained per entry.
	// A zero-component page has no entries to render and never touches the runner.
	let finalPage = page;
	let previewErrors = 0;
	if (page.entries.length > 0) {
		let loaded: LoadedRunner;
		try {
			loaded = await loadRunner(repoRoot);
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'could not bundle the preview runner';
			process.stderr.write(`${msg}\n`);
			emitJson({ status: 'error', error: { code: 'runner-bundle-failure', message: msg } });
			return 3;
		}
		try {
			const previewById = new Map<string, PreviewResult>();
			for (const entry of page.entries) {
				const result = previewForEntry(
					entry.id,
					mapCheck.map,
					mapCheck.defaultInlineCap,
					mapCheck.fallbackReason,
					loaded.renderPreview,
					repoRoot,
				);
				previewById.set(entry.id, result);
				if (result.state === 'preview-error') previewErrors++;
			}
			finalPage = attachPreviews(page, previewById);
		} finally {
			loaded.cleanup();
		}
	}
	finalPage = attachComparisonStage(finalPage, stylesResult.value, metadata, mapCheck.map);
	finalPage = attachScreenshotsStage(finalPage, metadata, outDir, new Set(manifest.components.map((c) => c.id)));
	finalPage = attachSyncStage(finalPage, manifest, syncState, metadata, generatedAt);
	const html = renderPage(finalPage, stylesResult.value);

	// write atomically — the temp file and rename happen inside the output directory
	try {
		mkdirSync(outDir, { recursive: true });
	} catch (e) {
		return failWrite(e instanceof Error ? e.message : 'cannot create output directory');
	}
	const writeResult = writeAtomic(`${outDir}/index.html`, html);
	if (isErr(writeResult)) {
		return failWrite(writeResult.error.detail);
	}

	const out = {
		status: 'ok',
		out: values.out ?? 'docs/design-system-catalog',
		entries: page.entries.length,
		warnings: page.warnings.length,
		staleCount: 0,
		mismatchCount: 0,
		unknownCount: 0,
		previewErrors,
	};
	emitJson(out);
	return 0;
}

main()
	.then((code) => process.exit(code))
	.catch((e) => {
		const msg = e instanceof Error ? e.message : 'unexpected error';
		process.stderr.write(`${msg}\n`);
		emitJson({ status: 'error', error: { code: 'internal', message: 'unexpected error' } });
		process.exit(3);
	});
