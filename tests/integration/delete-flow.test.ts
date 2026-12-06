/**
 * T022 (US6) — the deletion flow, end to end on the real mounted view.
 *
 * Covers the spec's acceptance scenarios (FR-037–FR-042, research R-06):
 * - a story deletes without a dialog (FR-041);
 * - Epic/Task/Activity/Release with children ask first — "Delete with
 *   contents" trashes the object and every descendant recursively
 *   (FR-039), "Delete but keep contents" trashes only the object and
 *   clears the relation on its DIRECT children, order preserved
 *   (FR-040), Cancel writes nothing (FR-038);
 * - a delete never writes outside the object, its children and the board
 *   file (FR-042);
 * - a note deleted externally while the view still shows it is handled
 *   gracefully — the link is removed, nothing crashes (R-06);
 * - a story linked twice loses every occurrence in one pass (coverage for
 *   the batched rewrite);
 * - a board line that no longer resolves to the expected note refuses the
 *   whole delete — nothing is trashed, the board is untouched (round 2).
 *
 * The view is mounted for real (tests/helpers/mock-board-vault.ts) against
 * a functional vault mock, so assertions run on actual board/note bytes,
 * the recorded trash list, and the re-rendered DOM.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	captureMenu,
	settleBoardWrite,
	type BoardVaultMock,
	type CapturedMenuItem,
} from '../helpers/mock-board-vault';
import { parseBoardFile, parseBoardLinks } from '../../src/domain/board-file';
import { cellKey, UNASSIGNED } from '../../src/domain/types';
import { t } from '../../src/ui/en';
import type { BoardView } from '../../src/obsidian/board-view';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

/** Activity1 → Task1 → Epic1 column with stories S1/S2 (+ an unrelated note). */
const EPIC_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[Epic1]]',
		'- [[S1]]',
		'- [[S2]]',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity 1\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: Task 1\nactivity: "[[Activity1]]"\n---\n',
	'Epic1.md':
		'---\nusm-object: epic\ntitle: Epic 1\ntask: "[[Task1]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic1]]"', '---', '# S1'].join('\n'),
	'S2.md': ['---', 'epic: "[[Epic1]]"', '---', '# S2'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** A lone story — the no-dialog deletion path (FR-041). */
const STORY_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[S1]]'].join('\n'),
	'S1.md': ['---', 'story: S1', '---', '# S1'].join('\n'),
};

/** The same story linked twice — "each occurrence of the story's link
 *  renders a separate card" (story-file-format.md contract). */
const DUPLICATE_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[S1]]',
		'- [[S1]]',
	].join('\n'),
	'S1.md': ['---', 'story: S1', '---', '# S1'].join('\n'),
};

/** Release row with one story pointing at it (US6 scenario 3). */
const RELEASE_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[R1]]',
		'- [[S1]]',
	].join('\n'),
	'R1.md': '---\nusm-object: release\ntitle: R 1\n---\n',
	'S1.md': ['---', 'release: "[[R1]]"', '---', '# S1'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** Task under an activity, with a child epic, a story carrying a direct
 *  `task` slot and a story hanging off the child epic — the task-level
 *  cascade fixture (recursion: task → epic → its stories). */
const TASK_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[Epic1]]',
		'- [[S1]]',
		'- [[S2]]',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity 1\n---\n',
	'Task1.md':
		'---\nusm-object: task\ntitle: Task 1\nactivity: "[[Activity1]]"\n---\n',
	'Epic1.md':
		'---\nusm-object: epic\ntitle: Epic 1\ntask: "[[Task1]]"\n---\n',
	'S1.md': ['---', 'task: "[[Task1]]"', '---', '# S1'].join('\n'),
	'S2.md': ['---', 'epic: "[[Epic1]]"', '---', '# S2'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** Same chain, plus a story with a direct `activity` slot (no epic) — the
 *  activity-level fixture: an activity's children are its tasks AND any
 *  story claiming it directly (FR-039/FR-040 "all of its child stories"). */
const ACTIVITY_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[Epic1]]',
		'- [[S1]]',
		'- [[S2]]',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity 1\n---\n',
	'Task1.md':
		'---\nusm-object: task\ntitle: Task 1\nactivity: "[[Activity1]]"\n---\n',
	'Epic1.md':
		'---\nusm-object: epic\ntitle: Epic 1\ntask: "[[Task1]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic1]]"', '---', '# S1'].join('\n'),
	'S2.md': ['---', 'activity: "[[Activity1]]"', '---', '# S2'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** Link targets of the board body, in order (order-preservation checks). */
const boardTargets = (vault: BoardVaultMock): string[] =>
	parseBoardLinks(parseBoardFile(vault.content(BOARD_PATH)).body).map(
		(link) => link.target,
	);

/** Open the object menu on `selector` and record the captured items. */
function openObjectMenu(view: BoardView, selector: string): CapturedMenuItem[] {
	const items = captureMenu();
	const el = view.contentEl.querySelector<HTMLElement>(selector);
	expect(el, `no rendered element for ${selector}`).not.toBeNull();
	el?.dispatchEvent(
		new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
	);
	return items;
}

/** Click the captured menu item with the given title. */
function clickMenu(items: CapturedMenuItem[], title: string): void {
	const item = items.find((candidate) => candidate.title === title);
	expect(item, `no menu item "${title}"`).toBeDefined();
	item?.click?.();
}

/** Poll for the confirmation dialog (the flow opens it asynchronously). */
async function waitForConfirmDialog(): Promise<HTMLElement> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const dialog = document.querySelector<HTMLElement>('.usm-confirm-dialog');
		if (dialog !== null) {
			return dialog;
		}
		await new Promise((resolve) => window.setTimeout(resolve, 5));
	}
	throw new Error('the children-confirmation dialog never opened');
}

/** Click one of the three dialog buttons (labels from `en.ts`) and let the
 *  flow land. */
async function chooseDeleteOutcome(
	outcome: 'with-contents' | 'keep-contents' | 'cancel',
): Promise<void> {
	const dialog = await waitForConfirmDialog();
	const label =
		outcome === 'cancel'
			? t('dialog.cancel')
			: t(`dialog.delete.${outcome}`);
	const button = Array.from(
		dialog.querySelectorAll<HTMLButtonElement>('.usm-confirm-dialog-button'),
	).find((candidate) => candidate.textContent === label);
	expect(button, `no dialog button "${label}"`).toBeDefined();
	button?.click();
	await settleBoardWrite();
}

const EPIC_HEADER =
	'.usm-header-cell--epic .usm-header-label[data-usm-path="Epic1.md"]';
const TASK_HEADER =
	'.usm-header-cell--task .usm-header-label[data-usm-path="Task1.md"]';
const ACTIVITY_HEADER =
	'.usm-header-cell--activity .usm-header-label[data-usm-path="Activity1.md"]';
const STORY_CARD = '.usm-story-card-header[data-usm-path="S1.md"]';
const RELEASE_TITLE = '.usm-release-title[data-usm-path="R1.md"]';

beforeAll(() => {
	patchHTMLElement();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = '';
});

describe('T022 — deletion flow (US6)', () => {
	it('deletes a story without a dialog (FR-041)', async () => {
		const vault = createBoardVault(STORY_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, STORY_CARD);
		clickMenu(items, t('menu.delete'));
		await settleBoardWrite();

		// The note went to the trash and its board link is gone; the story
		// disappears from the map and no dialog was ever shown.
		expect(vault.trashed).toEqual(['S1.md']);
		expect(boardTargets(vault)).toEqual([]);
		expect(view.contentEl.querySelector('.usm-story-card')).toBeNull();
		expect(document.querySelector('.usm-confirm-dialog')).toBeNull();
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('deletes an epic with contents — note, link and every story (FR-039)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.delete'));

		// The dialog offers the three outcomes; copy comes from `en.ts`
		// (never hardcoded in the flow).
		const dialog = await waitForConfirmDialog();
		expect(dialog.parentElement?.querySelector('h2')?.textContent).toBe(
			t('dialog.delete.title'),
		);
		expect(
			dialog.querySelector('.usm-confirm-dialog-message')?.textContent,
		).toBe(t('dialog.delete.message'));
		dialog
			.querySelectorAll<HTMLButtonElement>('.usm-confirm-dialog-button')[0]
			?.click();
		await settleBoardWrite();

		// Root first, then the descendants in body order.
		expect(vault.trashed).toEqual(['Epic1.md', 'S1.md', 'S2.md']);
		expect(boardTargets(vault)).toEqual(['Activity1', 'Task1']);
		expect(view.contentEl.querySelector('.usm-story-card')).toBeNull();
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('deletes an epic but keeps contents — stories survive, order preserved (FR-040)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('keep-contents');

		// Only the epic itself is trashed.
		expect(vault.trashed).toEqual(['Epic1.md']);
		// The stories keep their board lines in the same relative order…
		expect(boardTargets(vault)).toEqual(['Activity1', 'Task1', 'S1', 'S2']);
		// …with the epic relation cleared, so they land in the all-
		// Unassigned cell.
		expect(vault.content('S1.md')).not.toMatch(/^epic:/m);
		expect(vault.content('S2.md')).not.toMatch(/^epic:/m);
		const cell = view
			.getModel()
			?.cells.get(
				cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED),
			);
		expect(cell?.map((story) => story.targetPath)).toEqual([
			'S1.md',
			'S2.md',
		]);
	});

	it('deletes a release but keeps contents — the release relation clears (FR-040, US6 scenario 3)', async () => {
		const vault = createBoardVault(RELEASE_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, RELEASE_TITLE);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('keep-contents');

		expect(vault.trashed).toEqual(['R1.md']);
		expect(boardTargets(vault)).toEqual(['S1']);
		expect(vault.content('S1.md')).not.toMatch(/^release:/m);
		// The story moved to the Unassigned release row.
		const cell = view
			.getModel()
			?.cells.get(
				cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED),
			);
		expect(cell?.map((story) => story.targetPath)).toEqual(['S1.md']);
	});

	it('Cancel writes nothing at all (FR-038)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('cancel');

		expect(vault.trashed).toEqual([]);
		for (const [path, content] of Object.entries(EPIC_FIXTURE)) {
			expect(vault.content(path), path).toBe(content);
		}
		// No re-render happened — the board still shows epic and stories.
		expect(view.contentEl.querySelector('.usm-story-card')).not.toBeNull();
	});

	it('deletes a task but keeps contents — stories and child epics clear (FR-040)', async () => {
		const vault = createBoardVault(TASK_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, TASK_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('keep-contents');

		expect(vault.trashed).toEqual(['Task1.md']);
		expect(boardTargets(vault)).toEqual(['Activity1', 'Epic1', 'S1', 'S2']);
		// Direct children only: the task-slot story's `task` slot and the
		// child epic's `task` slot are cleared…
		expect(vault.content('S1.md')).not.toMatch(/^task:/m);
		expect(vault.content('Epic1.md')).not.toMatch(/^task:/m);
		// …while the epic-slot story (a grandchild) keeps its relation and
		// the child epic's identity/frontmatter survives.
		expect(vault.content('S2.md')).toMatch(/^epic:/m);
		expect(vault.content('Epic1.md')).toContain('usm-object: epic');
	});

	it('deletes a task with contents — cascades through child epics (FR-039)', async () => {
		const vault = createBoardVault(TASK_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, TASK_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('with-contents');

		// Root, then the task-slot story, then the child epic, then the
		// epic's own story (recursion).
		expect(vault.trashed).toEqual([
			'Task1.md',
			'S1.md',
			'Epic1.md',
			'S2.md',
		]);
		expect(boardTargets(vault)).toEqual(['Activity1']);
	});

	it('deletes an activity but keeps contents — child tasks and direct stories clear (FR-040)', async () => {
		const vault = createBoardVault(ACTIVITY_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, ACTIVITY_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('keep-contents');

		expect(vault.trashed).toEqual(['Activity1.md']);
		expect(boardTargets(vault)).toEqual(['Task1', 'Epic1', 'S1', 'S2']);
		// Only DIRECT children clear: the task loses its `activity` slot…
		expect(vault.content('Task1.md')).not.toMatch(/^activity:/m);
		// …and so does the story claiming the activity directly, while the
		// child epic keeps its `task` relation (its parent survives).
		expect(vault.content('S2.md')).not.toMatch(/^activity:/m);
		expect(vault.content('Epic1.md')).toMatch(/^task:/m);
	});

	it('writes nothing outside the object, its children and the board (FR-042)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.delete'));
		await chooseDeleteOutcome('keep-contents');

		// Every file except the board and the relation-cleared children must
		// be byte-identical; trashed files must be gone from the vault.
		const writable = new Set([BOARD_PATH, 'S1.md', 'S2.md']);
		for (const [path, content] of Object.entries(EPIC_FIXTURE)) {
			if (vault.trashed.includes(path)) {
				expect(vault.content(path), path).toBe('');
				continue;
			}
			if (writable.has(path)) {
				continue;
			}
			expect(vault.content(path), path).toBe(content);
		}
	});

	it('deletes a story whose note is already gone without crashing (R-06)', async () => {
		const vault = createBoardVault(STORY_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, STORY_CARD);
		// External deletion after the render: the card stays wired (its
		// handler captured the path), but the note is gone from the vault.
		vault.remove('S1.md');
		clickMenu(items, t('menu.delete'));
		await settleBoardWrite();

		expect(errSpy).not.toHaveBeenCalled();
		// Nothing to trash — but the board link is still removed and the
		// map re-renders cleanly.
		expect(vault.trashed).toEqual([]);
		expect(boardTargets(vault)).toEqual([]);
		expect(view.contentEl.querySelector('.usm-story-card')).toBeNull();
	});

	it('deletes a story linked twice — every occurrence goes, the note once', async () => {
		// Coverage for the batched rewrite: the same story linked twice in
		// the body (story-file-format.md — each occurrence renders a card).
		// This also passed on the pre-round-2 code; it pins the behavior.
		const vault = createBoardVault(DUPLICATE_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, STORY_CARD);
		clickMenu(items, t('menu.delete'));
		await settleBoardWrite();

		expect(vault.trashed).toEqual(['S1.md']);
		expect(boardTargets(vault)).toEqual([]);
		expect(view.contentEl.querySelector('.usm-story-card')).toBeNull();
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('aborts the whole delete when a board line no longer matches (round-2 guard)', async () => {
		const vault = createBoardVault({
			...STORY_FIXTURE,
			'S2.md': ['---', 'story: S2', '---', '# S2'].join('\n'),
		});
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		// Concurrent edit inside the render→delete window: the cached line
		// expected [[S1]], but the body now holds [[S2]] there. The old
		// blind index filter would have removed the WRONG line; the
		// batched writer must refuse instead.
		await vault.app.vault.process(vault.file(BOARD_PATH), (content) =>
			content.replace('- [[S1]]', '- [[S2]]'),
		);
		const boardBefore = vault.content(BOARD_PATH);

		const items = openObjectMenu(view, STORY_CARD);
		clickMenu(items, t('menu.delete'));
		await settleBoardWrite();

		// The batch refused: nothing trashed, the board is byte-identical,
		// the error is logged through the existing pattern, and the render
		// stayed intact (the card is still there).
		expect(vault.trashed).toEqual([]);
		expect(vault.content(BOARD_PATH)).toBe(boardBefore);
		expect(errSpy).toHaveBeenCalledWith(
			'USM: deletion failed',
			expect.any(Error),
		);
		expect(view.contentEl.querySelector('.usm-story-card')).not.toBeNull();
	});
});