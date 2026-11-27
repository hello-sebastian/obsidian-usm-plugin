/**
 * Integration tests for release title-bar drag & drop (T016, US2).
 *
 * Drives the real BoardView + BoardRenderer + drag engine in jsdom with a
 * writable mock vault: pointer-drags a release title bar, drops it over
 * another release position, and asserts the board file (body order)
 * reflects the move. Stories and all non-release lines are never touched;
 * releases carry no relations, so no note contents change.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { buildAppFromContents } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';
const RELEASE1 = 'Release1.md';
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
		'- [[Release2]]',
		'- [[Release3]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Release1.md': '---\nusm-object: release\ntitle: "Release1"\n---\n',
	'Release2.md': '---\nusm-object: release\ntitle: "Release2"\n---\n',
	'Release3.md': '---\nusm-object: release\ntitle: "Release3"\n---\n',
	'Activity1.md': '---\nusm-object: activity\ntitle: "Activity1"\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: "Task1"\nactivity: "[[Activity1]]"\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: "E1"\ntask: "[[Task1]]"\n---\n',
	'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\nrelease: "[[Release1]]"\n---\n',
};

function domRect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		left, top, width, height,
		right: left + width, bottom: top + height, x: left, y: top,
		toJSON: () => ({}),
	};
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
	});
}

/** Per-element rect mocks (installed per test — the afterEach restores spies). */
const rects = new Map<Element, DOMRect>();
beforeEach(() => {
	rects.clear();
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return (rects.get(this) ?? domRect(0, 0, 0, 0));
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

/** The release sections in display order (R1, R2, R3), with real rects. */
function releaseSections(view: BoardView): HTMLElement[] {
	const sections = Array.from(
		view.contentEl.querySelectorAll<HTMLElement>('.usm-release'),
	);
	// Deterministic layout: 3 sections of 100px stacked vertically.
	const rectsFor = [
		domRect(0, 0, 600, 100),
		domRect(0, 100, 600, 100),
		domRect(0, 200, 600, 100),
	];
	sections.forEach((section, i) => {
		if (rectsFor[i] !== undefined) rects.set(section, rectsFor[i]);
		const title = section.querySelector('.usm-release-title');
		if (title !== null) {
			const rect = rectsFor[i]!;
			rects.set(title, domRect(rect.left, rect.top + 8, rect.width, 24));
		}
	});
	return sections;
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

describe('release title-bar drag & drop (T016, US2)', () => {
	it('a self-drop is a cancel — no writes', async () => {
		const { view, vault } = await renderFresh();
		const sections = releaseSections(view);
		const title = sections[0]?.querySelector('.usm-release-title') as HTMLElement | null;
		if (title === null) throw new Error('Release1 title bar missing');
		// Hover the top half of Release1's own section — boundary 0 → self-drop.
		drag(title, { x: 100, y: 15 }, { x: 100, y: 40 });
		await new Promise((resolve) => window.setTimeout(resolve, 50));
		expect(vault.contents[BOARD_PATH]).toBe(initialContents[BOARD_PATH]);
		expect(vault.contents[RELEASE1]).toBe(initialContents[RELEASE1]);
		// Regression: the self-drop must not strand the title bar — the same
		// element can be dragged again (a genuine regression, not a silent no-op).
		title.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 15 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 45 }));
		expect(document.body.querySelector('.usm-drag-ghost')).not.toBeNull();
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 45 }));
		await new Promise((resolve) => window.setTimeout(resolve, 50));
		expect(vault.contents[BOARD_PATH]).toBe(initialContents[BOARD_PATH]);
	});

	it('moves the release line after another release — stories untouched', async () => {
		const { view, vault } = await renderFresh();
		const sections = releaseSections(view);
		const title = sections[0]?.querySelector('.usm-release-title') as HTMLElement | null;
		if (title === null) throw new Error('Release1 title bar missing');
		// Drop Release1 onto the bottom half of Release3 → boundary 3.
		drag(title, { x: 100, y: 15 }, { x: 100, y: 280 });
		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[Release3]]')).toBeLessThan(body.indexOf('- [[Release1]]'));
		}, { timeout: 2000 });
		const body = vault.contents[BOARD_PATH] ?? '';
		// Release2 and Release3 stay ahead of Release1.
		expect(body.indexOf('- [[Release2]]')).toBeLessThan(body.indexOf('- [[Release3]]'));
		// The story line is left in place.
		expect(body.indexOf('- [[S1]]')).toBeGreaterThan(body.indexOf('- [[Release1]]'));
		// Releases carry no relations — the notes are untouched.
		expect(vault.contents[RELEASE1]).toBe(initialContents[RELEASE1]);
		expect(vault.contents[S1]).toBe(initialContents[S1]);
	});

	it('moves the release line before an earlier release', async () => {
		const { view, vault } = await renderFresh();
		const sections = releaseSections(view);
		const title = sections[2]?.querySelector('.usm-release-title') as HTMLElement | null;
		if (title === null) throw new Error('Release3 title bar missing');
		// Drop Release3 onto the top half of Release1 → boundary 0.
		drag(title, { x: 100, y: 215 }, { x: 100, y: 30 });
		await vi.waitFor(() => {
			const body = vault.contents[BOARD_PATH] ?? '';
			expect(body.indexOf('- [[Release3]]')).toBeLessThan(body.indexOf('- [[Release1]]'));
		}, { timeout: 2000 });
		const body = vault.contents[BOARD_PATH] ?? '';
		expect(body.indexOf('- [[Release1]]')).toBeLessThan(body.indexOf('- [[Release2]]'));
		expect(body.indexOf('- [[S1]]')).toBeGreaterThan(body.indexOf('- [[Release2]]'));
	});
});
