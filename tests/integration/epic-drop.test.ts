/**
 * Integration tests for epic drag & drop (T013, US1).
 *
 * Drives the real BoardView + BoardRenderer + drag engine in jsdom with a
 * writable mock vault: pointer-drags an epic header, drops it on another
 * column position, and asserts the board file (body order) and the
 * affected notes (relations) reflect the move.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { buildAppFromContents } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';
const EPIC1 = 'E1.md';
const S1 = 'S1.md';

const initialContents: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Release1]]',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[E1]]',
		'- [[E2]]',
		'- [[Activity2]]',
		'- [[Task2]]',
		'- [[E3]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Task1.md': '---\nusm-object: task\ntitle: Task1\nactivity: "[[Activity1]]"\n---\n',
	'Task2.md': '---\nusm-object: task\ntitle: Task2\nactivity: "[[Activity2]]"\n---\n',
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity1\n---\n',
	'Activity2.md': '---\nusm-object: activity\ntitle: Activity2\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
	'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task1]]"\n---\n',
	'E3.md': '---\nusm-object: epic\ntitle: E3\ntask: "[[Task2]]"\n---\n',
	'Release1.md': '---\nusm-object: release\ntitle: Release1\n---\n',
	'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\ntask: "[[Task1]]"\nactivity: "[[Activity1]]"\nrelease: "[[Release1]]"\n---\n',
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

async function renderFresh() {
	const vault = makeVault(initialContents);
	const leaf = { app: vault.app };
	const view = new BoardView(leaf as never, () => false);
	view.onload();
	view.file = vault.file(BOARD_PATH);
	await view.onLoadFile(vault.file(BOARD_PATH));
	return { view, vault };
}

/** The epic header cells in column order (E1, E2, E3), with real rects. */
function epicCells(view: BoardView): HTMLElement[] {
	const cells = Array.from(view.contentEl.querySelectorAll('.usm-header-cell--epic')) as HTMLElement[];
	// Deterministic layout: three equal-width leaf columns.
	cells.forEach((cell, i) => rects.set(cell, domRect(i * 200, 0, 200, 40)));
	return cells;
}

function drag(source: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }): void {
	source.dispatchEvent(pointerEvent('pointerdown', { clientX: from.x, clientY: from.y }));
	document.dispatchEvent(pointerEvent('pointermove', { clientX: to.x, clientY: to.y }));
	document.dispatchEvent(pointerEvent('pointerup', { clientX: to.x, clientY: to.y }));
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

describe('epic drop (T013, US1)', () => {
	it('a self-drop is a cancel — no writes', async () => {
		const { view, vault } = await renderFresh();
		const cells = epicCells(view);
		const e1Cell = cells[0];
		if (e1Cell === undefined) throw new Error('E1 cell missing');
		// Hover the left half of E1 (its own column) → boundary 0 = before
		// itself → self-drop.
		drag(e1Cell, { x: 100, y: 20 }, { x: 50, y: 20 });
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(vault.contents[BOARD_PATH]).toBe(initialContents[BOARD_PATH]);
	});

	it('reorders an epic within its task — body order changes, notes untouched', async () => {
		const { view, vault } = await renderFresh();
		const cells = epicCells(view);
		const e1Cell = cells[0];
		if (e1Cell === undefined) throw new Error('E1 cell missing');
		// Drop E1 into the right half of E2 (same task) → boundary 2 → E1 after E2.
		drag(e1Cell, { x: 100, y: 20 }, { x: 340, y: 20 });
		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[E2]]')).toBeLessThan(body.indexOf('- [[E1]]'));
		}, { timeout: 2000 });
		// No cross-parent → the epic note is untouched.
		expect(vault.contents[EPIC1]).toBe(initialContents[EPIC1]);
		expect(vault.contents[S1]).toBe(initialContents[S1]);
	});

	it('cross-parent move rewrites the epic task and child story relations', async () => {
		const { view, vault } = await renderFresh();
		const cells = epicCells(view);
		const e1Cell = cells[0];
		if (e1Cell === undefined) throw new Error('E1 cell missing');
		// Drop E1 onto the left half of E3 (Task2's column) → boundary 2.
		drag(e1Cell, { x: 100, y: 20 }, { x: 430, y: 20 });
		await vi.waitFor(() => {
			expect(vault.contents[EPIC1]).toContain('task: "[[Task2]]"');
		}, { timeout: 2000 });
		// E1 moved into the Task2 group (before E3).
		const body = vault.contents[BOARD_PATH] ?? '';
		expect(body.indexOf('- [[E1]]')).toBeLessThan(body.indexOf('- [[E3]]'));
		// The child story keeps its epic relation; stored task/activity rewritten.
		const s1 = vault.contents[S1] ?? '';
		expect(s1).toContain('epic: "[[E1]]"');
		expect(s1).toContain('task: "[[Task2]]"');
		expect(s1).toContain('activity: "[[Activity2]]"');
	});
});
