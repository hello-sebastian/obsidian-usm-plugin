/**
 * T026 (US9) — the empty-state buttons, end to end on the real mounted view.
 *
 * FR-055–FR-058: the first hierarchy level with no note gets its "+ Add"
 * button at the top of the board — the position of the first object of
 * that level — so a blank board can be built up without a context menu:
 * - an empty board offers "+ Add activity" (and "+ Add release", T019);
 * - once an activity exists, the button advances to "+ Add task";
 * - once a task exists, it advances to "+ Add epic";
 * - with a full epic chain no empty-state button renders.
 *
 * The clicking tests pin the addition flow (US3, T018 wiring): the note is
 * created from the hierarchy template with the first note of the level
 * above as its parent relation, the link is appended to the board file,
 * and the inline edit starts when the new object renders (an epic
 * renders its header cell; a childless activity/task has no cell yet —
 * the same no-op as the T018 sibling add).
 *
 * The view is mounted for real (tests/helpers/mock-board-vault.ts) against
 * a functional vault mock; assertions run on the actual note bytes.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	settleBoardWrite,
} from '../helpers/mock-board-vault';
import type { BoardVaultMock } from '../helpers/mock-board-vault';

const BOARD_PATH = 'Board.md';

const boardWith = (...links: string[]): Record<string, string> => ({
	[BOARD_PATH]: ['---', 'usm-board: true', '---', ...links, ''].join('\n'),
});

const ACTIVITY_NOTE = '---\nusm-object: activity\ntitle: Activity 1\n---\n';
const TASK_NOTE = [
	'---',
	'usm-object: task',
	'title: Task 1',
	'activity: "[[Activity1]]"',
	'---',
	'',
].join('\n');

const FIXTURES = {
	empty: boardWith(),
	activityOnly: {
		...boardWith('- [[Activity1]]'),
		'Activity1.md': ACTIVITY_NOTE,
	},
	taskOnly: {
		...boardWith('- [[Activity1]]', '- [[Task1]]'),
		'Activity1.md': ACTIVITY_NOTE,
		'Task1.md': TASK_NOTE,
	},
	fullChain: {
		...boardWith('- [[Activity1]]', '- [[Task1]]', '- [[Epic1]]'),
		'Activity1.md': ACTIVITY_NOTE,
		'Task1.md': TASK_NOTE,
		'Epic1.md': [
			'---',
			'usm-object: epic',
			'title: Epic 1',
			'task: "[[Task1]]"',
			'---',
			'',
		].join('\n'),
	},
	// A story with no hierarchy renders in the Unassigned column: the
	// board has columns but no real note at any level (FR-055 edge).
	unassignedStory: {
		...boardWith('- [[S1]]'),
		'S1.md': ['---', '---', '# S1'].join('\n'),
	},
	// Two activities, no tasks: pins the empty-state parent choice
	// (first note of the level above) on a multi-parent board.
	multiActivity: {
		...boardWith('- [[A1]]', '- [[A2]]'),
		'A1.md': ACTIVITY_NOTE,
		'A2.md': ACTIVITY_NOTE.replace('Activity 1', 'Activity 2'),
	},
	// One activity with TWO tasks, no epics: the FR-029 insertion case —
	// the empty-state epic must land after its parent task's line, not
	// silently at the body end.
	multiTask: {
		...boardWith('- [[Activity1]]', '- [[T1]]', '- [[T2]]'),
		'Activity1.md': ACTIVITY_NOTE,
		'T1.md': TASK_NOTE,
		'T2.md': TASK_NOTE,
	},
};

/** The empty-state buttons of the last render, in DOM order. */
function levelButtons(view: { contentEl: HTMLElement }): HTMLElement[] {
	return Array.from(
		view.contentEl.querySelectorAll<HTMLElement>('.usm-add-level-btn'),
	);
}

const boardLines = (vault: BoardVaultMock): string[] =>
	vault.content(BOARD_PATH).split('\n');

beforeAll(() => {
	patchHTMLElement();
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

describe('T026 — empty states (US9, FR-055–FR-058)', () => {
	it('an empty board offers "+ Add activity" (FR-055) and "+ Add release" (FR-058)', async () => {
		const vault = createBoardVault(FIXTURES.empty);
		const view = await mountBoardView(vault);

		const buttons = levelButtons(view);
		expect(buttons).toHaveLength(1);
		expect(buttons[0]?.textContent).toContain('Add activity');
		// The ladder: the task/epic buttons stay hidden while the first
		// level is empty; the release button is the T019 one.
		expect(
			view.contentEl.querySelector('.usm-add-release-btn'),
		).not.toBeNull();
	});

	it('an activity with no task advances the button to "+ Add task" (FR-056)', async () => {
		const vault = createBoardVault(FIXTURES.activityOnly);
		const view = await mountBoardView(vault);

		const buttons = levelButtons(view);
		expect(buttons).toHaveLength(1);
		expect(buttons[0]?.textContent).toContain('Add task');
	});

	it('a task with no epic advances the button to "+ Add epic" (FR-057)', async () => {
		const vault = createBoardVault(FIXTURES.taskOnly);
		const view = await mountBoardView(vault);

		const buttons = levelButtons(view);
		expect(buttons).toHaveLength(1);
		expect(buttons[0]?.textContent).toContain('Add epic');
	});

	it('a full epic chain renders no empty-state button', async () => {
		const vault = createBoardVault(FIXTURES.fullChain);
		const view = await mountBoardView(vault);

		expect(levelButtons(view)).toHaveLength(0);
		// Sanity: the board really renders its epic header cell.
		expect(
			view.contentEl.querySelector('.usm-header-cell--epic'),
		).not.toBeNull();
	});

	it('an unassigned-story board (no real note) offers "+ Add activity" (FR-055)', async () => {
		const vault = createBoardVault(FIXTURES.unassignedStory);
		const view = await mountBoardView(vault);

		const buttons = levelButtons(view);
		expect(buttons).toHaveLength(1);
		expect(buttons[0]?.textContent).toContain('Add activity');
	});

	it('"+ Add activity" on an empty board creates the note, the link, and advances the ladder', async () => {
		const vault = createBoardVault(FIXTURES.empty);
		const view = await mountBoardView(vault);

		levelButtons(view)[0]?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		expect(vault.content('Untitled.md')).toContain('usm-object: activity');
		expect(boardLines(vault)).toContain('- [[Untitled]]');
		// FR-068: the new activity renders immediately as an empty header
		// group (no epic needed), and the add flow opens inline rename on
		// its label — the old "cell does not exist yet" no-op is gone.
		expect(
			view.contentEl.querySelector('.usm-header-cell--activity'),
		).not.toBeNull();
		expect(
			view.contentEl.querySelector('.usm-inline-edit'),
		).not.toBeNull();
		expect(levelButtons(view)[0]?.textContent).toContain('Add task');
	});

	it('"+ Add task" parents the new task to the first activity', async () => {
		const vault = createBoardVault(FIXTURES.activityOnly);
		const view = await mountBoardView(vault);

		levelButtons(view)[0]?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		const content = vault.content('Untitled.md');
		expect(content).toContain('usm-object: task');
		expect(content).toContain('activity: "[[Activity1]]"');
		expect(boardLines(vault)).toContain('- [[Untitled]]');
		expect(levelButtons(view)[0]?.textContent).toContain('Add epic');
	});

	it('"+ Add epic" completes the chain: the header cell renders and the empty state is gone', async () => {
		const vault = createBoardVault(FIXTURES.taskOnly);
		const view = await mountBoardView(vault);

		levelButtons(view)[0]?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		const content = vault.content('Untitled.md');
		expect(content).toContain('usm-object: epic');
		expect(content).toContain('task: "[[Task1]]"');
		expect(boardLines(vault)).toContain('- [[Untitled]]');
		// The new epic adds its header cell; the empty-state button
		// disappears. (The card column itself needs a release row — out
		// of T026's scope.)
		expect(levelButtons(view)).toHaveLength(0);
		expect(
			view.contentEl.querySelector(
				'.usm-header-cell--epic .usm-header-label[data-usm-path="Untitled.md"]',
			),
		).not.toBeNull();
		// The epic renders a cell, so the inline edit starts on it.
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input?.value).toBe('Untitled');
	});

	it('the empty-state button sits at the top of the board, before the release list (FR-055 position)', async () => {
		const vault = createBoardVault(FIXTURES.empty);
		const view = await mountBoardView(vault);

		const board = view.contentEl.querySelector<HTMLElement>('.usm-board');
		const releases = view.contentEl.querySelector('.usm-board-releases');
		const button = levelButtons(view)[0];
		expect(button).toBeDefined();
		expect(board?.firstElementChild).toBe(button);
		expect(
			(button?.compareDocumentPosition(releases as Node) ?? 0) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it('an empty-state task add on a multi-activity board parents to the FIRST activity', async () => {
		const vault = createBoardVault(FIXTURES.multiActivity);
		const view = await mountBoardView(vault);

		expect(levelButtons(view)[0]?.textContent).toContain('Add task');
		levelButtons(view)[0]?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		expect(vault.content('Untitled.md')).toContain('activity: "[[A1]]"');
	});

	it('an empty-state epic add inserts after its parent task block, not at the body end (FR-029)', async () => {
		const vault = createBoardVault(FIXTURES.multiTask);
		const view = await mountBoardView(vault);

		// Ladder sanity: activity + task present, no epic → "+ Add epic".
		expect(levelButtons(view)[0]?.textContent).toContain('Add epic');
		levelButtons(view)[0]?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();

		const content = vault.content('Untitled.md');
		expect(content).toContain('usm-object: epic');
		expect(content).toContain('task: "[[T1]]"');
		// FR-029: the link lands directly after its parent task's line —
		// the board file reads as the hierarchy it renders.
		expect(boardLines(vault)).toEqual([
			'---',
			'usm-board: true',
			'---',
			'- [[Activity1]]',
			'- [[T1]]',
			'- [[Untitled]]',
			'- [[T2]]',
			'',
		]);
	});
});