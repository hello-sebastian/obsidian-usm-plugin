/**
 * Regression test for the stale double-render after a move (T012 fix).
 *
 * The moved story used to refresh the board synchronously right after
 * `vault.process()` resolved — at which point the metadata cache still
 * held the pre-move state, so the board visibly re-rendered stale and
 * then flipped to the fresh state in the debounced live-update pass.
 * `renderAfterWrite` must wait for the board file's `changed` event (or
 * a bounded timeout) before re-rendering.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { buildAppFromContents } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

const CONTENTS: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[S1]]', ''].join('\n'),
	'S1.md': ['---', 'story: "S1"', '---', '# S1', ''].join('\n'),
};

const BOARD_FILE = { path: BOARD_PATH, basename: 'Board' } as TFile;

/** Minimal app whose metadataCache captures one-shot listeners. */
function makeVault() {
	const fixture = buildAppFromContents(CONTENTS);
	const listeners: Array<{ name: string; cb: (file: TFile) => void }> = [];
	const offref = vi.fn();
	const app = {
		...fixture.app,
		metadataCache: {
			...fixture.app.metadataCache,
			on: (name: string, cb: (file: TFile) => void) => {
				listeners.push({ name, cb });
				return { name, cb };
			},
			offref,
		},
		vault: {
			on: () => ({ event: 'on', cb: () => {} }),
		},
		workspace: { openLinkText: () => {} },
	} as unknown as App;
	return { app, listeners, offref };
}

async function renderView(app: App): Promise<BoardView> {
	const view = new BoardView({ app } as never, () => false);
	view.onload();
	(view as unknown as { file: TFile }).file = BOARD_FILE;
	await view.onLoadFile(BOARD_FILE);
	return view;
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = '';
});

describe('renderAfterWrite — board re-renders once the cache catches up', () => {
	it('renders on the board file changed event (not synchronously)', async () => {
		const { app, listeners, offref } = makeVault();
		const view = await renderView(app);
		const renderSpy = vi.spyOn(view as unknown as { renderMap: () => void }, 'renderMap');

		(view as unknown as {
			renderAfterWrite: (file: TFile) => void;
		}).renderAfterWrite(BOARD_FILE);
		// No synchronous render — the cache may still be stale.
		expect(renderSpy).not.toHaveBeenCalled();

		// The one-shot listener is the last registration (after the live-update ones).
		const oneShot = listeners[listeners.length - 1]!;
		expect(oneShot.name).toBe('changed');
		// A change event for an unrelated file must not render.
		oneShot.cb({ path: 'Other.md', basename: 'Other' } as TFile);
		expect(renderSpy).not.toHaveBeenCalled();
		// The board file's change renders the map and releases the listener.
		oneShot.cb(BOARD_FILE);
		expect(renderSpy).toHaveBeenCalledTimes(1);
		expect(offref).toHaveBeenCalledTimes(1);
	});

	it('falls back to a bounded timeout when the event never fires', async () => {
		vi.useFakeTimers();
		const { app } = makeVault();
		const view = await renderView(app);
		const renderSpy = vi.spyOn(view as unknown as { renderMap: () => void }, 'renderMap');

		(view as unknown as {
			renderAfterWrite: (file: TFile) => void;
		}).renderAfterWrite(BOARD_FILE);
		expect(renderSpy).not.toHaveBeenCalled();

		vi.advanceTimersByTime(250);
		expect(renderSpy).toHaveBeenCalledTimes(1);
	});

	it('does not re-render after the map container is torn down', async () => {
		const { app, listeners } = makeVault();
		const view = await renderView(app);
		(view as unknown as { mapContainerEl: HTMLElement | null }).mapContainerEl = null;
		const renderSpy = vi.spyOn(view as unknown as { renderMap: () => void }, 'renderMap');

		(view as unknown as {
			renderAfterWrite: (file: TFile) => void;
		}).renderAfterWrite(BOARD_FILE);
		const oneShot = listeners[listeners.length - 1]!;
		oneShot.cb(BOARD_FILE);
		expect(renderSpy).not.toHaveBeenCalled();
	});
});
