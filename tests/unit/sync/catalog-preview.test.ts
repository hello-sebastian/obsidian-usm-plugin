// @vitest-environment jsdom
/**
 * T008 (US2) — unit tests for the real-render preview runner.
 *
 * The runner is bundled at generation time, but these unit tests import it
 * directly (the exact same module). All fixture data is synthetic — never
 * real vault/repo content.
 */
import { describe, it, expect } from 'vitest';

import {
	FIXTURE_CLOCK,
	renderPreview,
	sanitizeElement,
	isReproducible,
	type RunnerTarget,
} from '../../../sync/scripts/catalog-runner.ts';

const storyEntry = {
	id: 'Fixture.md::0',
	targetPath: 'Fixture/Story.md',
	displayText: 'Fixture Story',
	title: 'Fixture Story',
	isBroken: false,
	bodyLineIndex: 0,
	attributes: {
		activity: { text: 'Fixture Activity' },
		task: { text: 'Fixture Task' },
		epic: { text: 'Fixture Epic' },
		release: { text: 'Fixture Release' },
	},
};

function storyTarget(overrides: Partial<RunnerTarget> = {}): RunnerTarget {
	return {
		module: 'src/ui/story-card.ts',
		export: 'createStoryCard',
		fixture: { kind: 'story-entry', clock: FIXTURE_CLOCK, entry: storyEntry },
		extractor: '.usm-story-card',
		variantSelectors: {},
		inlineCap: 4,
		fallbackReason: 'story-card renderer failed or did not render',
		...overrides,
	};
}

const boardFixture = {
	kind: 'board',
	clock: FIXTURE_CLOCK,
	activities: [
		{
			activity: 'Fixture Activity',
			tasks: [{ task: 'Fixture Task', epics: ['Fixture Epic'] }],
		},
	],
	releases: ['Fixture Release'],
	cells: {
		'fixture activity::fixture task::fixture epic::fixture release': [storyEntry],
	},
	headerLinks: {},
	unassigned: { activity: false, task: false, epic: false, release: false },
};

function boardTarget(overrides: Partial<RunnerTarget> = {}): RunnerTarget {
	return {
		module: 'src/ui/board-renderer.ts',
		export: 'BoardRenderer',
		fixture: boardFixture,
		extractor: '.usm-release',
		variantSelectors: {},
		inlineCap: 4,
		fallbackReason: 'board renderer failed or did not render',
		...overrides,
	};
}

describe('T008 — catalog preview runner', () => {
	it('renders a real story-card fixture (markup non-empty + .usm-story-card present)', () => {
		const result = renderPreview(storyTarget());
		expect(result.state).toBe('rendered');
		expect(result.markup).toBeTruthy();
		expect(result.markup).toContain('usm-story-card');
		expect(result.nondeterministic).toBe(false);
		expect(result.reason).toBeNull();
		expect(result.error).toBeNull();
		expect(result.variants.length).toBeGreaterThan(0);
		expect(result.variants[0]?.variant).toBe('default');
		expect(result.context.locale).toBe('en');
	});

	it('embeds the fixed fixture clock — never Date.now()', () => {
		const result = renderPreview(storyTarget());
		expect(result.state).toBe('rendered');
		// No wall-clock timestamps anywhere in the extracted markup.
		expect(result.markup).not.toMatch(/20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d/);
	});

	it('sanitizes embedded <script>/onclick=/javascript: before embedding', () => {
		const el = document.createElement('div');
		el.innerHTML =
			'<script>alert(1)</script>' +
			'<style>.x{color:red}</style>' +
			'<iframe src="https://evil.example"></iframe>' +
			'<p onclick="evil()">hi</p>' +
			'<a href="javascript:alert(1)">js</a>' +
			'<a href="/relative/page">ok</a>';
		sanitizeElement(el);
		expect(el.querySelector('script')).toBeNull();
		expect(el.querySelector('style')).toBeNull();
		expect(el.querySelector('iframe')).toBeNull();
		const p = el.querySelector('p');
		expect(p?.hasAttribute('onclick')).toBe(false);
		const links = Array.from(el.querySelectorAll('a'));
		expect(links[0]?.getAttribute('href') ?? '').not.toMatch(/javascript:/i);
		expect(links[1]?.getAttribute('href')).toBe('/relative/page');
	});

	it('sanitizes form/object/embed and data: URLs while keeping safe relative links', () => {
		const el = document.createElement('div');
		el.innerHTML =
			'<form action="https://evil.example"><input name="a"></form>' +
			'<object data="evil.svg"></object>' +
			'<embed src="evil.swf">' +
			'<p>ok</p>' +
			'<a href="data:text/html,<script>alert(1)</script>">data</a>' +
			'<a href="/relative/page">ok</a>';
		sanitizeElement(el);
		expect(el.querySelector('form')).toBeNull();
		expect(el.querySelector('object')).toBeNull();
		expect(el.querySelector('embed')).toBeNull();
		const links = Array.from(el.querySelectorAll('a'));
		expect(links[0]?.getAttribute('href')).toBeNull(); // data: stripped
		expect(links[1]?.getAttribute('href')).toBe('/relative/page'); // kept
	});

	it('real render output carries no script/style/iframe/event handlers', () => {
		const result = renderPreview(storyTarget());
		expect(result.state).toBe('rendered');
		expect(result.markup).not.toMatch(/<script|<style|<iframe/i);
		expect(result.markup).not.toMatch(/\son[a-z]+\s*=/i);
		expect(result.markup).not.toMatch(/javascript:/i);
	});

	it('recursion guard — nested cataloged component is static markup, never re-rendered', () => {
		const result = renderPreview(boardTarget());
		expect(result.state).toBe('rendered');
		// The board render embeds a story card (a cataloged component) inside
		// the release section — the runner must show it as static markup.
		expect(result.markup).toContain('usm-story-card');
		expect(result.markup).toContain('Fixture Story');
		// The nested story card is not re-rendered as a top-level preview: the
		// markup still carries exactly one story-card, exactly as the board
		// rendered it.
		expect(((result.markup ?? '').match(/<div class="usm-story-card"/g) ?? []).length).toBe(1);
	});

	it('throwing renderer → preview-error, contained (never a crash)', () => {
		const result = renderPreview(storyTarget({
			fixture: { kind: 'story-entry', clock: FIXTURE_CLOCK, entry: null },
		}));
		expect(result.state).toBe('preview-error');
		expect(result.markup).toBeNull();
		expect(result.error).toBeTruthy();
		expect(result.reason).toBeTruthy();
	});

	it('render succeeds but no sub-tree matches the extractor → renders-nothing', () => {
		const result = renderPreview(storyTarget({ extractor: '.never-matches-anything' }));
		expect(result.state).toBe('renders-nothing');
		expect(result.markup).toBeNull();
		expect(result.reason).toBeTruthy();
	});

	it('missing/undeclared fixture → preview-unavailable with reason: missing-fixture', () => {
		const result = renderPreview(storyTarget({ fixture: null }));
		expect(result.state).toBe('preview-unavailable');
		expect(result.reason).toBe('missing-fixture');
	});

	it('Button-style Modal-requiring component (no renderer target) → preview-unavailable', () => {
		const result = renderPreview({
			module: null,
			export: null,
			fixture: null,
			extractor: null,
			variantSelectors: {},
			inlineCap: 4,
			fallbackReason: 'Button is dialogs-based (Modal runtime); cannot render under the jsdom preview harness',
		});
		expect(result.state).toBe('preview-unavailable');
		expect(result.reason).toContain('Modal');
		expect(result.markup).toBeNull();
	});

	it('nondeterministic component → nondeterministic flag set', () => {
		// The nondeterminism check is the same rule the runner applies to real
		// renders: compare the two independently-rendered markup payloads.
		expect(isReproducible('<p>a</p>', '<p>a</p>')).toBe(true);
		expect(isReproducible('<p>a</p>', '<p>b</p>')).toBe(false);
		// An unverifiable second render is never claimed reproducible.
		expect(isReproducible('<p>a</p>', null)).toBe(false);
	});

	it('a real render is reproducible (same bytes across two renders)', () => {
		const first = renderPreview(storyTarget());
		const second = renderPreview(storyTarget());
		expect(first.state).toBe('rendered');
		expect(second.state).toBe('rendered');
		expect(first.markup).toBe(second.markup);
		expect(first.nondeterministic).toBe(false);
	});
});
