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
	// Hierarchy + a story so the board renders epic columns and release
	// sections (an empty board only shows the add-release button).
	'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
	'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
	'Epic.md': '---\nusm-object: epic\ntitle: Epic\ntask: "[[Task]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic]]"', 'release: "[[R1]]"', '---', '# S1'].join(
		'\n',
	),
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
});
