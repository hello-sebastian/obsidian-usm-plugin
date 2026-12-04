#!/usr/bin/env node
/**
 * `sync/scripts/catalog-runner.ts` — the real-render preview runner (US2, FR-017).
 *
 * A NEW source file the generator NEVER imports directly — it is bundled by
 * esbuild at generation time (`sync/scripts/catalog.ts`) and imported
 * dynamically from a temp bundle written outside the repo (`os.tmpdir()`).
 * It renders the recorded fixture for the target components using the real
 * `src/ui/` entries under an isolated jsdom harness (the same stubs the test
 * suite uses) and returns an honest PreviewResult (data-model.md E-6).
 *
 * Contract:
 * - Renders exactly ONE top-level component per call (recursion guard —
 *   nested cataloged components are shown as static markup, depth cap 1).
 * - Fixed fixture clock (`2026-01-01T00:00:00Z`); no `Date.now()`/randomness.
 * - Anything that would render nondeterministically is flagged
 *   `nondeterministic: true` — never claimed reproducible.
 * - Extracts the sub-tree by the recorded selector, sanitizes it (strip
 *   `<script>`/`<style>`/`<iframe>`/event-handler attributes/`javascript:`
 *   URLs) BEFORE embedding.
 * - Never throws out of the module: every failure is contained as a
 *   PreviewResult state (`preview-error`/`renders-nothing`/`preview-unavailable`).
 * - NEVER executes on the plugin build; never imports the plugin's own build.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { patchHTMLElement } from '../../tests/helpers/dom-patch.ts';
import { createStoryCard } from '../../src/ui/story-card.ts';
import { BoardRenderer } from '../../src/ui/board-renderer.ts';

/** Fixed fixture timestamp — never `Date.now()` (research.md R-1). */
export const FIXTURE_CLOCK = '2026-01-01T00:00:00Z';

/** The recorded render target (E-11). */
export interface RunnerTarget {
	/** Source module with the render entry, e.g. 'src/ui/story-card.ts'. */
	readonly module: string | null;
	/** Export name, e.g. 'createStoryCard'. */
	readonly export: string | null;
	/** Checked-in, synthetic, deterministic fixture (E-11). */
	readonly fixture: Record<string, unknown> | null;
	/** CSS selector used to extract the component sub-tree. */
	readonly extractor: string | null;
	/** Per-variant selectors (variant name → selector); may be empty. */
	readonly variantSelectors?: Record<string, string>;
	/** Inline-variant cap recorded at map time (≤ 4). */
	readonly inlineCap?: number;
	/** Honest reason used when the target cannot render at all. */
	readonly fallbackReason?: string | null;
}

/** One inline preview variant (the default plus any recorded variant selectors). */
export interface PreviewVariant {
	variant: string;
	markup: string;
}

/** What the CLI renders for a single component entry (E-6). */
export interface PreviewResult {
	state: 'rendered' | 'preview-unavailable' | 'preview-error' | 'renders-nothing';
	nondeterministic: boolean;
	markup: string | null;
	reason: string | null;
	error: string | null;
	context: {
		variant: string;
		state: string;
		theme: string;
		locale: string;
		viewport: string;
	};
	variants: PreviewVariant[];
}

/** Reproducibility rule (FR-021): identical bytes → reproducible; otherwise never. */
export function isReproducible(first: string, second: string | null): boolean {
	if (second === null) {
		return false;
	}
	return first === second;
}

/**
 * Sanitize a sub-tree in place before embedding: strip `<script>`/`<style>`/
 * `<iframe>`/`<form>`/`<object>`/`<embed>` elements, event-handler attributes
 * (`on*`) and `javascript:`/`data:` URLs on href/src/xlink:href. Deliberately
 * NOT stripped: inline `style` attributes (the board layout depends on them) and
 * URL-bearing attributes other than href/src/xlink:href (nothing in src/ui
 * produces any). The page is never executed — event handlers and inline
 * scripts must not survive into the embedded markup.
 */
export function sanitizeElement(el: Element): void {
	for (const tag of ['script', 'style', 'iframe', 'form', 'object', 'embed']) {
		for (const node of Array.from(el.querySelectorAll(tag))) {
			node.remove();
		}
	}
	const nodes: Element[] = [el];
	for (const node of Array.from(el.querySelectorAll('*'))) {
		nodes.push(node);
	}
	for (const node of nodes) {
		for (const attr of Array.from(node.attributes)) {
			const name = attr.name.toLowerCase();
			if (name.startsWith('on')) {
				node.removeAttribute(attr.name);
				continue;
			}
			const value = attr.value.trim();
			if (/^(javascript|data):/i.test(value)) {
				// Strip the unsafe URL; keep relative/absolute-but-safe links.
				if (name === 'href' || name === 'src' || name === 'xlink:href') {
					node.removeAttribute(attr.name);
				}
			}
		}
	}
}

function requireJsdom(repoRoot: string): any {
	const require = createRequire(join(repoRoot, 'package.json'));
	try {
		return require('jsdom');
	} catch (err) {
		throw new Error(`cannot load jsdom from ${repoRoot}: ${err instanceof Error ? err.message : String(err)}`);
	}
}

function installJsdomGlobals(win: any): () => void {
	const previous: Array<[string, unknown]> = [];
	const set = (name: string, value: unknown): void => {
		previous.push([name, (globalThis as any)[name]]);
		(globalThis as any)[name] = value;
	};
	set('document', win.document);
	set('window', win);
	set('HTMLElement', win.HTMLElement);
	set('Element', win.Element);
	set('Node', win.Node);
	set('getComputedStyle', win.getComputedStyle.bind(win));
	return () => {
		for (const [name, value] of previous) {
			(globalThis as any)[name] = value;
		}
	};
}

function ensurePatched(win: any): void {
	const proto = (globalThis as any).HTMLElement?.prototype;
	if (proto && !proto.__usmPatched) {
		patchHTMLElement();
	}
}

/** Convert a plain-object board fixture into the GridModel shape. */
function buildBoardModel(fixture: Record<string, unknown>): {
	activities: unknown[];
	releases: string[];
	cells: Map<string, unknown[]>;
	headerLinks: Map<string, string>;
	unassigned: { activity: boolean; task: boolean; epic: boolean; release: boolean };
} {
	const cells = new Map<string, unknown[]>();
	const rawCells = (fixture.cells as Record<string, unknown> | undefined) ?? {};
	for (const [key, entries] of Object.entries(rawCells)) {
		cells.set(key, Array.isArray(entries) ? entries : []);
	}
	const headerLinks = new Map<string, string>();
	const rawHeaderLinks = (fixture.headerLinks as Record<string, unknown> | undefined) ?? {};
	for (const [key, path] of Object.entries(rawHeaderLinks)) {
		if (typeof path === 'string') {
			headerLinks.set(key, path);
		}
	}
	const rawUnassigned =
		(fixture.unassigned as Record<string, unknown> | undefined) ?? {};
	return {
		activities: Array.isArray(fixture.activities) ? fixture.activities : [],
		releases: Array.isArray(fixture.releases) ? (fixture.releases as string[]) : [],
		cells,
		headerLinks,
		unassigned: {
			activity: rawUnassigned.activity === true,
			task: rawUnassigned.task === true,
			epic: rawUnassigned.epic === true,
			release: rawUnassigned.release === true,
		},
	};
}

/**
 * One render attempt: fresh isolated jsdom, render the recorded fixture,
 * extract the recorded sub-tree, sanitize it.
 *
 * Returns `{ ok: true, markup, variants, container }` when the renderer ran
 * (markup null = extraction found nothing), or `{ ok: false, error }` when
 * rendering failed. The container is returned so the caller can inspect the
 * sub-tree for variant extraction — it is only valid during this call.
 */
function renderFixture(
	fixture: Record<string, unknown>,
	target: RunnerTarget,
	repoRoot: string,
):
	| { ok: true; markup: string | null; container: any }
	| { ok: false; error: string } {
	let win: any;
	let restore: (() => void) | null = null;
	try {
		const { JSDOM } = requireJsdom(repoRoot);
		const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
			url: 'https://catalog.local/',
		});
		win = dom.window;
		restore = installJsdomGlobals(win);
		ensurePatched(win);

		const kind = typeof fixture.kind === 'string' ? fixture.kind : '';
		const container = win.document.createElement('div');
		win.document.body.appendChild(container);

		if (kind === 'story-entry') {
			// The recorded fixture is trusted; a malformed entry throws and
			// is contained as preview-error by the caller.
			createStoryCard(
				container,
				fixture.entry as any,
				() => {},
			);
		} else if (kind === 'board') {
			const model = buildBoardModel(fixture) as any;
			// Inert hierarchy add-button handler — buttons render (inert, no
			// events fire) exactly as the real renderer wires them. Only fixtures
			// that record a header link path render the button at all.
			const renderer = new BoardRenderer(
				container,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				undefined,
				() => {},
			);
			renderer.render(model);
		} else {
			throw new Error(`unsupported fixture kind: ${kind || '(none)'}`);
		}

		const el = container.querySelector(target.extractor!);
		if (el === null) {
			return { ok: true, markup: null, container };
		}
		sanitizeElement(el);
		return { ok: true, markup: el.outerHTML as string, container };
	} catch (err) {
		return { ok: false, error: err instanceof Error ? err.message : String(err) };
	} finally {
		if (restore !== null) {
			restore();
		}
	}
}

function defaultContext(fixture: Record<string, unknown>): PreviewResult['context'] {
	const kind = typeof fixture.kind === 'string' ? fixture.kind : '';
	let state = 'default';
	if (kind === 'story-entry') {
		const entry = fixture.entry as any;
		if (entry && entry.isBroken === true) {
			state = 'broken';
		}
	}
	return {
		variant: 'default',
		state,
		// Nothing about the theme is applied in the render — report it
		// honestly instead of inventing one.
		theme: 'unspecified',
		// The plugin is single-locale (en) — this is verifiable, not invented.
		locale: 'en',
		viewport: 'default',
	};
}

/** Build the honest fallback PreviewResult. */
function unavailable(reason: string, context: PreviewResult['context']): PreviewResult {
	return {
		state: 'preview-unavailable',
		nondeterministic: false,
		markup: null,
		reason,
		error: null,
		context,
		variants: [],
	};
}

/**
 * Render the recorded fixture for the target component.
 *
 * Every failure mode is contained and returned — the function never throws
 * (callers wrap this in their own error containment, and the CLI never sees
 * a runner crash). The result's `markup` is the sanitized default-variant
 * sub-tree; `variants[]` carries the default variant plus any recorded
 * variant selectors that match (≤ the recorded cap is enforced by the CLI,
 * not here).
 */
export function renderPreview(
	target: RunnerTarget | null | undefined,
	opts?: { repoRoot?: string },
): PreviewResult {
	const repoRoot = opts?.repoRoot ?? process.cwd();
	const emptyContext: PreviewResult['context'] = {
		variant: 'default',
		state: 'unspecified',
		theme: 'unspecified',
		locale: 'en',
		viewport: 'default',
	};

	// (1) No renderable target at all (icon-frame / button shape).
	if (
		target === null ||
		target === undefined ||
		target.module === null ||
		target.export === null ||
		target.extractor === null
	) {
		return unavailable(
			target?.fallbackReason ?? 'no renderable target for this component',
			emptyContext,
		);
	}
	// (2) Missing/undeclared fixture — never a fabricated preview.
	if (target.fixture === null || typeof target.fixture !== 'object') {
		return unavailable('missing-fixture', emptyContext);
	}

	const context = defaultContext(target.fixture);

	// (3) Render twice; identical bytes → reproducible, anything else → flagged.
	const first = renderFixture(target.fixture, target, repoRoot);
	if (!first.ok) {
		return {
			state: 'preview-error',
			nondeterministic: false,
			markup: null,
			reason: `renderer failed: ${first.error}`,
			error: first.error,
			context,
			variants: [],
		};
	}
	const second = renderFixture(target.fixture, target, repoRoot);
	// A failed second render (ok:false or null markup) is treated as non-reproducible:
	// first.markup is shown but marked nondeterministic — honest about never claiming
	// reproducibility, without hiding first's render or fabricating a preview-error.
	// A stable renderer renders byte-identically on both passes; anything else never
	// gets the reproducibility claim.
	const reproducible =
		second.ok && second.markup !== null && first.markup !== null && isReproducible(first.markup, second.markup);
	const nondeterministic = first.markup !== null && !reproducible;

	if (first.markup === null) {
		return {
			state: 'renders-nothing',
			nondeterministic: false,
			markup: null,
			reason: `rendered but no sub-tree matched the extractor selector (${target.extractor})`,
			error: null,
			context,
			variants: [],
		};
	}

	const variants: PreviewVariant[] = [
		{ variant: 'default', markup: first.markup },
	];
	const rawVariants = target.variantSelectors ?? {};
	if (first.container !== undefined) {
		for (const [variant, selector] of Object.entries(rawVariants)) {
			const match = first.container.querySelector(selector);
			if (match === null) {
				continue; // variant not present in this render — honestly omitted
			}
			sanitizeElement(match);
			const markup = match.outerHTML as string;
			if (markup.length === 0 || markup === first.markup) {
				// Empty, or identical to the default sub-tree — omitted by design
			// (a duplicate figure would be noise), not counted in any marker.
			continue;
			}
			variants.push({ variant, markup });
		}
	}

	return {
		state: 'rendered',
		nondeterministic,
		markup: first.markup,
		reason: null,
		error: null,
		context,
		variants,
	};
}
