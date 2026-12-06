/**
 * FR-025 placement tests for the release-addition flow (T019 flow, exposed
 * through the T020 context menu):
 * - the "+ Add release" button appends the new release at the end of the
 *   list;
 * - the context-menu "Add release" inserts it directly below the source
 *   release whose menu was opened.
 *
 * Both paths must create the note per the release template, add the link to
 * the board file, and enter inline title editing (FR-028). The view is
 * mounted for real (see tests/helpers/mock-board-vault.ts) against a
 * functional vault mock, so the assertions run on the actual board-file
 * bytes.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	captureMenu,
	settleBoardWrite,
} from '../helpers/mock-board-vault';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

const CONTENTS: Record<string, string> = {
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
	].join('\n'),
	'R1.md': '---\nusm-object: release\ntitle: R1\n---\n',
	'R2.md': '---\nusm-object: release\ntitle: R2\n---\n',
	// Hierarchy + a story so the board also renders epic columns and
	// story cards (the release-only board below covers the Q9 case).
	'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
	'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
	'Epic.md': '---\nusm-object: epic\ntitle: Epic\ntask: "[[Task]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic]]"', 'release: "[[R1]]"', '---', '# S1'].join(
		'\n',
	),
};

// A release-only board: release links, no hierarchy, no stories — the state
// right after the first "+ Add release" on an empty board (quickstart Q9).
const RELEASE_ONLY: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[R1]]', '- [[R2]]'].join(
		'\n',
	),
	'R1.md': '---\nusm-object: release\ntitle: R1\n---\n',
	'R2.md': '---\nusm-object: release\ntitle: R2\n---\n',
};

const boardLines = (vault: ReturnType<typeof createBoardVault>): string[] =>
	vault.content(BOARD_PATH).split('\n');

beforeAll(() => {
	patchHTMLElement();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = '';
});

describe('FR-025 — release-addition placement', () => {
	it('context-menu Add release inserts directly below the source release', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const items = captureMenu();

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		expect(title).not.toBeNull();
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);

		const addRelease = items.find((item) => item.title === 'Add release');
		expect(addRelease).toBeDefined();
		addRelease?.click?.();
		await settleBoardWrite();

		const lines = boardLines(vault);
		const source = lines.indexOf('- [[R1]]');
		expect(source).toBeGreaterThanOrEqual(0);
		expect(lines[source + 1]).toBe('- [[Untitled]]');
		// The new note follows the release template and the inline edit
		// starts on it (FR-028).
		expect(vault.content('Untitled.md')).toContain('usm-object: release');
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input?.value).toBe('Untitled');
	});

	it('the "+ Add release" button appends at the end of the list', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);

		const button = view.contentEl.querySelector<HTMLElement>(
			'.usm-add-release-btn',
		);
		expect(button).not.toBeNull();
		button?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		const lines = boardLines(vault);
		// The button path appends at the end of the body: the new link
		// follows the last existing link line (FR-025).
		const last = lines.indexOf('- [[S1]]');
		expect(last).toBeGreaterThanOrEqual(0);
		expect(lines[last + 1]).toBe('- [[Untitled]]');
	});

	it('a release-only board renders one section per release, add button below the last row (Q9)', async () => {
		const vault = createBoardVault(RELEASE_ONLY);
		const view = await mountBoardView(vault);

		// A board whose only links are releases has no epic columns; its
		// release rows still render (one per release link) with the
		// "+ Add release" button below the last one.
		const releases = view.contentEl.querySelector('.usm-board-releases');
		expect(releases?.querySelectorAll('section.usm-release')).toHaveLength(2);
		expect(
			releases?.lastElementChild?.classList.contains('usm-add-release-btn'),
		).toBe(true);

		// Adding a release appends its row; the button stays below it.
		const button = view.contentEl.querySelector<HTMLElement>(
			'.usm-add-release-btn',
		);
		button?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		expect(boardLines(vault)).toContain('- [[Untitled]]');
		// render() rebuilds the container — re-query the live nodes.
		const releasesAfter = view.contentEl.querySelector('.usm-board-releases');
		expect(releasesAfter?.querySelectorAll('section.usm-release')).toHaveLength(
			3,
		);
		expect(
			releasesAfter?.lastElementChild?.classList.contains('usm-add-release-btn'),
		).toBe(true);
	});
});
