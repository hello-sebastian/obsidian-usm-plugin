/**
 * T025 (US8) — the split-view wiring, end to end on the real mounted view.
 *
 * T009 (src/ui/split-view.ts) and T020 (the menu's Edit action) are the
 * single implementation of the split view; T025 wires the click-to-open
 * path into it. These tests pin at the view level:
 * - a single click on a story card opens the note in the split view's
 *   right pane (FR-049 — after the double-click gate waits out a possible
 *   second click);
 * - Enter on a hierarchy header opens it the same way (FR-049);
 * - the context-menu Edit action opens it too (the T020 path);
 * - a second open reuses the active right pane — no new leaf (FR-050).
 *
 * The view is mounted for real (tests/helpers/mock-board-vault.ts) with
 * split-view workspace stubs; the opened files are recorded per leaf.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import { createBoardVault, mountBoardView, captureMenu } from '../helpers/mock-board-vault';
import { resetSplitViewState } from '../../src/ui/split-view';
import { t } from '../../src/ui/en';

const BOARD_PATH = 'Board.md';

const FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Epic1]]',
		'- [[S1]]',
		'- [[S2]]',
	].join('\n'),
	'Epic1.md': '---\nusm-object: epic\ntitle: Epic 1\n---\n',
	'S1.md': ['---', 'epic: "[[Epic1]]"', '---', '# S1'].join('\n'),
	'S2.md': ['---', 'epic: "[[Epic1]]"', '---', '# S2'].join('\n'),
};

const storyHeader = (path: string): string =>
	`.usm-story-card-header[data-usm-path="${path}"]`;
const EPIC_LABEL =
	'.usm-header-cell--epic .usm-header-label[data-usm-path="Epic1.md"]';

function click(el: Element): void {
	el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

/**
 * Let the double-click gate (250 ms single-click window) and the async
 * split-view open land — the 350 ms margin matches `settleBoardWrite`.
 */
async function settle(): Promise<void> {
	await new Promise((resolve) => window.setTimeout(resolve, 350));
}

beforeAll(() => {
	patchHTMLElement();
});

beforeEach(() => {
	resetSplitViewState();
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

describe('T025 — split-view wiring (US8)', () => {
	it('opens a story card’s note in the split view’s right pane (FR-049)', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);

		const header = view.contentEl.querySelector<HTMLElement>(
			storyHeader('S1.md'),
		);
		expect(header, 'no rendered story card').not.toBeNull();
		click(header as HTMLElement);
		await settle();

		expect(vault.splitOpenedFiles()).toEqual(['S1.md']);
	});

	it('opens a hierarchy header’s note with Enter (FR-049)', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);

		const label = view.contentEl.querySelector<HTMLElement>(EPIC_LABEL);
		expect(label, 'no rendered epic header').not.toBeNull();
		label?.dispatchEvent(
			new KeyboardEvent('keydown', {
				key: 'Enter',
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle();

		expect(vault.splitOpenedFiles()).toEqual(['Epic1.md']);
	});

	it('the context-menu Edit action opens the note in the split view (FR-049)', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);

		const items = captureMenu();
		const header = view.contentEl.querySelector<HTMLElement>(
			storyHeader('S1.md'),
		);
		expect(header, 'no rendered story card').not.toBeNull();
		header?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		const item = items.find((candidate) => candidate.title === t('menu.edit'));
		expect(item, 'no Edit menu item').toBeDefined();
		item?.click?.();
		await settle();

		expect(vault.splitOpenedFiles()).toEqual(['S1.md']);
	});

	it('reuses the active right pane for a second open (FR-050)', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);

		const first = view.contentEl.querySelector<HTMLElement>(
			storyHeader('S1.md'),
		);
		click(first as HTMLElement);
		await settle();
		const second = view.contentEl.querySelector<HTMLElement>(
			storyHeader('S2.md'),
		);
		click(second as HTMLElement);
		await settle();

		// One right pane, now showing S2 — the second open reused it as a
		// new tab instead of creating another leaf (FR-050).
		expect(vault.splitOpenedFiles()).toEqual(['S2.md']);
	});
});
