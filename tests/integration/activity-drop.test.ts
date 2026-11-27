/**
 * Integration tests for activity drag & drop (T015, US1).
 *
 * Drives the real BoardView + BoardRenderer + drag engine in jsdom with a
 * writable mock vault: pointer-drags an activity header, drops it on
 * another activity position, and asserts the board file (body order — the
 * activity, its tasks and epics move together) reflects the move. Stories
 * are left in place.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { buildAppFromContents } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';
const ACTIVITY1 = 'Activity1.md';
const ACTIVITY2 = 'Activity2.md';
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
		'- [[Task2]]',
		'- [[E3]]',
		'- [[Activity2]]',
		'- [[Task3]]',
		'- [[E4]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Release1.md': '---\nusm-object: release\ntitle: Release1\n---\n',
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity1\n---\n',
	'Activity2.md': '---\nusm-object: activity\ntitle: Activity2\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: Task1\nactivity: "[[Activity1]]"\n---\n',
	'Task2.md': '---\nusm-object: task\ntitle: Task2\nactivity: "[[Activity1]]"\n---\n',
	'Task3.md': '---\nusm-object: task\ntitle: Task3\nactivity: "[[Activity2]]"\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
	'E3.md': '---\nusm-object: epic\ntitle: E3\ntask: "[[Task2]]"\n---\n',
	'E4.md': '---\nusm-object: epic\ntitle: E4\ntask: "[[Task3]]"\n---\n',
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

/** The activity header cells in model order (Activity1, Activity2), with real rects. */
function activityCells(view: BoardView): HTMLElement[] {
	const cells = Array.from(view.contentEl.querySelectorAll('.usm-header-cell--activity')) as HTMLElement[];
	// Deterministic layout: Activity1 (0..400), Activity2 (400..600).
	const rectsFor = [domRect(0, 0, 400, 40), domRect(400, 0, 200, 40)];
	cells.forEach((cell, i) => {
		if (rectsFor[i] !== undefined) rects.set(cell, rectsFor[i]!);
	});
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

describe('activity drop (T015, US1)', () => {
	it('a self-drop is a cancel — no writes', async () => {
		const { view, vault } = await renderFresh();
		const cells = activityCells(view);
		const activity1Cell = cells[0];
		if (activity1Cell === undefined) throw new Error('Activity1 cell missing');
		// Hover the left half of Activity1 (its own cell) → boundary 0 → self-drop.
		drag(activity1Cell, { x: 100, y: 20 }, { x: 50, y: 20 });
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(vault.contents[BOARD_PATH]).toBe(initialContents[BOARD_PATH]);
		expect(vault.contents[ACTIVITY1]).toBe(initialContents[ACTIVITY1]);
	});

	it('moves the activity block with its tasks and epics, after another activity', async () => {
		const { view, vault } = await renderFresh();
		const cells = activityCells(view);
		const activity1Cell = cells[0];
		if (activity1Cell === undefined) throw new Error('Activity1 cell missing');
		// Drop Activity1 onto the right half of Activity2 → boundary 2.
		drag(activity1Cell, { x: 100, y: 20 }, { x: 550, y: 20 });
		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[Activity2]]')).toBeLessThan(body.indexOf('- [[Activity1]]'));
		}, { timeout: 2000 });
		const body = vault.contents[BOARD_PATH] ?? '';
		// The whole block (tasks + epics) moved with the activity.
		expect(body.indexOf('- [[Task1]]')).toBeGreaterThan(body.indexOf('- [[Activity2]]'));
		expect(body.indexOf('- [[E1]]')).toBeGreaterThan(body.indexOf('- [[Task1]]'));
		expect(body.indexOf('- [[Task2]]')).toBeGreaterThan(body.indexOf('- [[E1]]'));
		expect(body.indexOf('- [[E3]]')).toBeGreaterThan(body.indexOf('- [[Task2]]'));
		// The story line stays in place.
		expect(body.indexOf('- [[S1]]')).toBeGreaterThan(body.indexOf('- [[E4]]'));
		// No relations are rewritten — no activity carries relations.
		expect(vault.contents[ACTIVITY1]).toBe(initialContents[ACTIVITY1]);
		expect(vault.contents[ACTIVITY2]).toBe(initialContents[ACTIVITY2]);
	});

	it('moves the activity block before an earlier activity', async () => {
		const { view, vault } = await renderFresh();
		const cells = activityCells(view);
		const activity2Cell = cells[1];
		if (activity2Cell === undefined) throw new Error('Activity2 cell missing');
		// Drop Activity2 onto the left half of Activity1 → boundary 0.
		drag(activity2Cell, { x: 500, y: 20 }, { x: 100, y: 20 });
		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[Activity2]]')).toBeLessThan(body.indexOf('- [[Activity1]]'));
		}, { timeout: 2000 });
		const body = vault.contents[BOARD_PATH] ?? '';
		expect(body.indexOf('- [[Task3]]')).toBeGreaterThan(body.indexOf('- [[Activity2]]'));
		expect(body.indexOf('- [[E4]]')).toBeGreaterThan(body.indexOf('- [[Task3]]'));
		expect(body.indexOf('- [[Task1]]')).toBeGreaterThan(body.indexOf('- [[Activity1]]'));
	});
});
