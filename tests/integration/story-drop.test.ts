/**
 * Integration tests for story drag & drop (T012, US1).
 *
 * Drives the real BoardView + BoardRenderer + drag engine in jsdom with a
 * writable mock vault: pointer-drags a story card, drops it on another
 * position, and asserts the board file (body order) and the story note
 * (relation slots) reflect the move. `getBoundingClientRect` is mocked per
 * element so drop-slot geometry is deterministic.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { buildAppFromContents } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';
const S1 = 'S1.md';
const S2 = 'S2.md';
const EPIC = 'Epic.md';

const H_ACTIVITY = 'Activity.md';
const H_TASK = 'Task.md';
const R1 = 'R1.md';
const R2 = 'R2.md';

const initialContents: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[R1]]',
		'- [[R2]]',
		'- [[Activity]]',
		'- [[Task]]',
		'- [[Epic]]',
		'- [[S1]]',
		'- [[S2]]',
		'',
	].join('\n'),
	[S1]: [
		'---',
		'epic: "[[Epic]]"',
		'release: "[[R1]]"',
		'---',
		'# S1',
		'',
	].join('\n'),
	[S2]: [
		'---',
		'epic: "[[Epic]]"',
		'release: "[[R1]]"',
		'---',
		'# S2',
		'',
	].join('\n'),
	[EPIC]: '---\nusm-object: epic\ntitle: Epic\ntask: "[[Task]]"\n---\n',
	[H_TASK]: '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
	[H_ACTIVITY]: '---\nusm-object: activity\ntitle: Activity\n---\n',
	[R1]: '---\nusm-object: release\ntitle: R1\n---\n',
	[R2]: '---\nusm-object: release\ntitle: R2\n---\n',
};

function domRect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		left, top, width, height,
		right: left + width, bottom: top + height, x: left, y: top,
		toJSON: () => ({}),
	} as DOMRect;
}

/** Writable mock vault + a `buildAppFromContents`-derived app surface. */
function makeVault(initial: Record<string, string>) {
	const contents: Record<string, string> = { ...initial };
	const fixture = buildAppFromContents(initial);

	const read = async (file: TFile): Promise<string> => {
		const data = contents[file.path];
		if (data === undefined) throw new Error(`Unknown file: ${file.path}`);
		return data;
	};
	const process = async (file: TFile, fn: (data: string) => string): Promise<void> => {
		const data = await read(file);
		contents[file.path] = fn(data);
	};
	const file = (path: string): TFile => {
		if (!(path in contents)) throw new Error(`Unknown file: ${path}`);
		return { path, basename: path.replace(/\.md$/, '') } as TFile;
	};

	const app = {
		...fixture.app,
		metadataCache: {
			...fixture.app.metadataCache,
			on: () => ({ event: 'changed', cb: () => {} }),
		},
		vault: {
			on: () => ({ event: 'on', cb: () => {} }),
			read,
			process,
			getAbstractFileByPath: (path: string) => (path in contents ? file(path) : null),
		},
		workspace: { openLinkText: () => {} },
	} as unknown as App;

	return { app, contents, file };
}

function pointerEvent(type: string, init: PointerEventInit = {}): PointerEvent {
	return new PointerEvent(type, {
		bubbles: true,
		cancelable: true,
		button: 0,
		isPrimary: true,
		pointerType: 'mouse',
		...init,
	} as PointerEventInit);
}

/** Per-element rect mocks (installed per test — the afterEach restores spies). */
const rects = new Map<Element, DOMRect>();
beforeEach(() => {
	rects.clear();
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return (rects.get(this) ?? domRect(0, 0, 0, 0)) as DOMRect;
	});
});

function dragCard(card: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): void {
	card.dispatchEvent(pointerEvent('pointerdown', { clientX: from.x, clientY: from.y }));
	document.dispatchEvent(pointerEvent('pointermove', { clientX: to.x, clientY: to.y }));
	document.dispatchEvent(pointerEvent('pointerup', { clientX: to.x, clientY: to.y }));
}

async function renderFresh() {
	const vault = makeVault(initialContents);
	const leaf = { app: vault.app };
	const view = new BoardView(leaf as never, () => false);
	view.onload();
	view.file = vault.file(BOARD_PATH);
	await view.onLoadFile(vault.file(BOARD_PATH));
	return { view, vault };
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

describe('story drop (T012, US1)', () => {
	it('a self-drop is a cancel — no writes, no re-render of the body', async () => {
		const { view, vault } = await renderFresh();
		const columns = Array.from(view.contentEl.querySelectorAll('.usm-epic-column'));
		const r1Col = columns.find((c) => c.getAttribute('data-usm-cell-key')?.endsWith('::R1.md'));
		expect(r1Col).toBeDefined();
		rects.set(r1Col as HTMLElement, domRect(0, 0, 200, 600));

		const cards = Array.from((r1Col as HTMLElement).querySelectorAll('.usm-story-card')) as HTMLElement[];
		expect(cards.length).toBe(2);
		const s1Card = cards[0]!;
		const s2Card = cards[1]!;
		rects.set(s1Card, domRect(10, 20, 180, 40));  // mid 40
		rects.set(s2Card, domRect(10, 80, 180, 40));  // mid 100

		// Drop on boundary 0: above S1's own midpoint → no-op.
		dragCard(s1Card, { x: 100, y: 50 }, { x: 100, y: 30 });
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(vault.contents[BOARD_PATH]).toBe(initialContents[BOARD_PATH]);
		expect(vault.contents[S1]).toBe(initialContents[S1]);
	});

	it('reorders a story within its cell (body order) without rewriting frontmatter', async () => {
		const { view, vault } = await renderFresh();
		const r1Col = Array.from(view.contentEl.querySelectorAll('.usm-epic-column'))
			.find((c) => c.getAttribute('data-usm-cell-key')?.endsWith('::R1.md')) as HTMLElement;
		rects.set(r1Col, domRect(0, 0, 200, 600));
		const cards = Array.from(r1Col.querySelectorAll('.usm-story-card')) as HTMLElement[];
		const s1Card = cards[0]!;
		const s2Card = cards[1]!;
		rects.set(s1Card, domRect(10, 20, 180, 40));
		rects.set(s2Card, domRect(10, 80, 180, 40));

		// Drop below S2 (pointer past S2's midpoint) → S1 after S2.
		dragCard(s1Card, { x: 100, y: 40 }, { x: 100, y: 110 });

		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[S2]]')).toBeLessThan(body.indexOf('- [[S1]]'));
		}, { timeout: 2000 });

		// Same cell → epic/release unchanged → story note never rewritten.
		expect(vault.contents[S1]).toBe(initialContents[S1]);
	});

	it('re-render preserves the map scroll position (T012)', async () => {
		const { view } = await renderFresh();
		const container = (view as any).mapContainerEl as HTMLElement;
		expect(container).not.toBeNull();
		container.scrollTop = 42;
		container.scrollLeft = 7;

		// The debounced refresh rebuilds the container — the scroll offsets
		// must survive the rebuild.
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		(view as any).refreshMap();

		const next = (view as any).mapContainerEl as HTMLElement;
		expect(next.scrollTop).toBe(42);
		expect(next.scrollLeft).toBe(7);
	});

	it('moves a story to another release row and rewrites its release slot', async () => {
		const { view, vault } = await renderFresh();
		const cols = Array.from(view.contentEl.querySelectorAll('.usm-epic-column'));
		const r1Col = cols.find((c) => c.getAttribute('data-usm-cell-key')?.endsWith('::R1.md')) as HTMLElement;
		const r2Col = cols.find((c) => c.getAttribute('data-usm-cell-key')?.endsWith('::R2.md')) as HTMLElement;
		expect(r2Col).toBeDefined();
		rects.set(r1Col, domRect(0, 0, 200, 600));
		rects.set(r2Col, domRect(0, 600, 200, 300));
		const cards = Array.from(r1Col.querySelectorAll('.usm-story-card')) as HTMLElement[];
		const s1Card = cards[0]!;
		const s2Card = cards[1]!;
		rects.set(s1Card, domRect(10, 20, 180, 40));
		rects.set(s2Card, domRect(10, 80, 180, 40));

		// Drop on the R2 row (empty) — the story lands after all links.
		dragCard(s1Card, { x: 100, y: 40 }, { x: 100, y: 700 });

		await vi.waitFor(() => {
			expect(vault.contents[S1]).toContain('release: "[[R2]]"');
		}, { timeout: 2000 });

		// Body no longer has S1 before S2 (the line moved to the end).
		const body = vault.contents[BOARD_PATH] ?? '';
		expect(body.indexOf('- [[S2]]')).toBeLessThan(body.indexOf('- [[S1]]'));
		// The board stays valid — the story is still linked once.
		expect(body.match(/\[\[S1\]\]/g)?.length).toBe(1);
	});
});
