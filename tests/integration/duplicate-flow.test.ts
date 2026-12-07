/**
 * T024 (US7) — the duplication flow, end to end on the real mounted view.
 *
 * Covers the spec's acceptance scenarios (FR-043–FR-048, data-model E-10):
 * - a story duplicates without a dialog, the copy carries the same
 *   relations and lands directly next to the original (FR-046);
 * - the copy's title is the original with an incremented suffix, unique
 *   among the board folder's note titles (FR-045, E-10);
 * - Epic/Task/Activity/Release with children ask first — "Duplicate with
 *   contents" copies the descendants recursively with fresh titles and
 *   remapped relations (FR-047), "Duplicate empty" copies only the object
 *   (FR-048), Cancel writes nothing (FR-044);
 * - an Alt/Option drag copies instead of moving (FR-043) — a story copy
 *   and a release copy that takes the WHOLE release content (T024);
 * - task/activity duplication anchors after the source's whole block and a
 *   child linked several times on the board is copied exactly once;
 * - a duplicate never writes outside the copied notes and the board file.
 *
 * The view is mounted for real (tests/helpers/mock-board-vault.ts) against
 * a functional vault mock; the Alt-drag tests drive the real drag engine
 * with synthetic pointer events (the story-drop.test.ts pattern).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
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
import { en, t } from '../../src/ui/en';
import type { BoardView } from '../../src/obsidian/board-view';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

/** A story in a release row, with one relation to preserve (FR-046). */
const STORY_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[R1]]', '- [[S1]]'].join('\n'),
	'R1.md': '---\nusm-object: release\ntitle: R 1\n---\n',
	'S1.md': ['---', 'release: "[[R1]]"', '---', '# S1'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** The original title collides with a folder sibling (E-10 uniqueness). */
const COLLISION_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[Onboarding]]'].join('\n'),
	'Onboarding.md': '---\nstory: "Onboarding"\n---\n',
	'Onboarding 2.md': '---\nstory: "Onboarding 2"\n---\n',
};

/** Activity1 → Task1 → Epic1 column with stories S1/S2 (US7 scenario 1). */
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

/** The FR-012 scenario: relation keys written in PL — a copy's slots must
 *  remap and keep their spelling (FR-047). */
const PL_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[Epic1]]', '- [[S1]]'].join('\n'),
	'Epic1.md': '---\nusm-object: epic\ntitle: Epic 1\n---\n',
	'S1.md': ['---', 'epik: "[[Epic1]]"', '---', '# S1'].join('\n'),
};

/** An epic without any children — the no-dialog direct-copy path (FR-048). */
const EMPTY_EPIC_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[Epic1]]',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity 1\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: Task 1\nactivity: "[[Activity1]]"\n---\n',
	'Epic1.md':
		'---\nusm-object: epic\ntitle: Epic 1\ntask: "[[Task1]]"\n---\n',
};

/** Release row with one story pointing at it (US7 scenario 3, T024). */
const RELEASE_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: ['---', 'usm-board: true', '---', '- [[R1]]', '- [[S1]]'].join('\n'),
	'R1.md': '---\nusm-object: release\ntitle: R 1\n---\n',
	'S1.md': ['---', 'release: "[[R1]]"', '---', '# S1'].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** The same chain, but S1 is linked twice — board multiplicity (E-09). */
const MULTI_LINK_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[Epic1]]',
		'- [[S1]]',
		'- [[S1]]',
		'- [[S2]]',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: Activity 1\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: Task 1\nactivity: "[[Activity1]]"\n---\n',
	'Epic1.md':
		'---\nusm-object: epic\ntitle: Epic 1\ntask: "[[Task1]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic1]]"', '---', '# S1'].join('\n'),
	'S2.md': ['---', 'epic: "[[Epic1]]"', '---', '# S2'].join('\n'),
};

/** The add flow writes title "Untitled" into files whose names differ from
 *  it ("Untitled.md", "Untitled 2.md") — duplicating the epic must dodge the
 *  existing FILE names, not just the titles, or a copy lands on the existing
 *  "Untitled 2" FILE and the flow crashes (FR-045, E-10). */
const UNTITLED_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Epic1]]',
		'- [[Untitled]]',
		'- [[Untitled 2]]',
	].join('\n'),
	'Epic1.md': '---\nusm-object: epic\ntitle: Epic 1\n---\n',
	'Untitled.md': [
		'---',
		'story: "Untitled"',
		'epic: "[[Epic1]]"',
		'---',
		'# Untitled',
	].join('\n'),
	'Untitled 2.md': [
		'---',
		'story: "Untitled"',
		'epic: "[[Epic1]]"',
		'---',
		'# Untitled',
	].join('\n'),
	'Unrelated.md': '---\ntags: keep\n---\nDo not touch this note.\n',
};

/** A child titled "A/B 1" whose sanitized name ("AB 2") collides with the
 *  existing FILE "AB 2.md" (a sibling renamed to title "Z") — the duplicate
 *  refuses, and the copy made before the refusal is trashed, not orphaned
 *  (FR-045, E-10). */
const REFUSE_FIXTURE: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[Epic1]]',
		'- [[Src]]',
		'- [[AB 2]]',
	].join('\n'),
	'Epic1.md': '---\nusm-object: epic\ntitle: Epic A\n---\n',
	'Src.md': [
		'---',
		'story: "A/B 1"',
		'epic: "[[Epic1]]"',
		'---',
		'# Src',
	].join('\n'),
	'AB 2.md': ['---', 'story: "Z"', '---', '# Z'].join('\n'),
};

/** Link targets of the board body, in order. */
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
async function chooseDuplicateOutcome(
	outcome: 'empty' | 'with-contents' | 'cancel',
): Promise<void> {
	const dialog = await waitForConfirmDialog();
	const label =
		outcome === 'cancel'
			? t('dialog.cancel')
			: t(`dialog.duplicate.${outcome}`);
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

function domRect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		left, top, width, height,
		right: left + width, bottom: top + height, x: left, y: top,
		toJSON: () => ({}),
	};
}

/** Per-element rect mocks (restored by the afterEach). */
const rects = new Map<Element, DOMRect>();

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

/** Alt/Option drag: pointerdown carries the modifier (the engine reads
 *  altKey/metaKey at pointerdown — drag-drop.ts). */
async function altDrag(
	source: HTMLElement,
	from: { x: number; y: number },
	to: { x: number; y: number },
): Promise<void> {
	source.dispatchEvent(
		pointerEvent('pointerdown', { clientX: from.x, clientY: from.y, altKey: true }),
	);
	document.dispatchEvent(pointerEvent('pointermove', { clientX: to.x, clientY: to.y }));
	document.dispatchEvent(pointerEvent('pointerup', { clientX: to.x, clientY: to.y }));
	await settleBoardWrite();
}

beforeAll(() => {
	patchHTMLElement();
});

beforeEach(() => {
	rects.clear();
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
		function (this: Element) {
			return rects.get(this) ?? domRect(0, 0, 0, 0);
		},
	);
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

describe('T024 — duplication flow (US7)', () => {
	it('duplicates a story without a dialog — adjacent copy, same relations (FR-043/046)', async () => {
		const vault = createBoardVault(STORY_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, STORY_CARD);
		clickMenu(items, t('menu.duplicate'));
		await settleBoardWrite();

		// No dialog for a story; the copy is a fresh note with a fresh title
		// and the release relation preserved. "S1" ends in a digit, so E-10
		// increments it to "S2" (free among the folder's titles).
		expect(document.querySelector('.usm-confirm-dialog')).toBeNull();
		expect(vault.content('S2.md')).toContain('story: "S2"');
		expect(vault.content('S2.md')).toContain('release: "[[R1]]"');
		// The copy's board line sits directly after the original's.
		expect(boardTargets(vault)).toEqual(['R1', 'S1', 'S2']);
		// Nothing outside the copy and the board was written (FR-042 shape).
		expect(vault.content('S1.md')).toBe(STORY_FIXTURE['S1.md']);
		expect(vault.content('R1.md')).toBe(STORY_FIXTURE['R1.md']);
		expect(vault.content('Unrelated.md')).toBe(STORY_FIXTURE['Unrelated.md']);
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('resolves a title collision by incrementing until unique (FR-045, E-10)', async () => {
		const vault = createBoardVault(COLLISION_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(
			view,
			'.usm-story-card-header[data-usm-path="Onboarding.md"]',
		);
		clickMenu(items, t('menu.duplicate'));
		await settleBoardWrite();

		// "Onboarding 2" already exists as a folder sibling → "Onboarding 3".
		expect(vault.content('Onboarding 3.md')).toContain('story: "Onboarding 3"');
		expect(vault.content('Onboarding 2.md')).toBe(COLLISION_FIXTURE['Onboarding 2.md']);
		expect(boardTargets(vault)).toEqual(['Onboarding', 'Onboarding 3']);
	});

	it('asks before duplicating an object with children (FR-044)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));

		// The dialog copy comes from `en.ts` and both keys really exist
		// (never the t() fallback rendering the raw key).
		expect(en['dialog.duplicate.title']).toBeDefined();
		expect(en['dialog.duplicate.message']).toBeDefined();
		const dialog = await waitForConfirmDialog();
		expect(dialog.parentElement?.querySelector('h2')?.textContent).toBe(
			t('dialog.duplicate.title'),
		);
		expect(
			dialog.querySelector('.usm-confirm-dialog-message')?.textContent,
		).toBe(t('dialog.duplicate.message'));
		const labels = Array.from(
			dialog.querySelectorAll<HTMLButtonElement>('.usm-confirm-dialog-button'),
		).map((button) => button.textContent);
		expect(labels).toEqual([
			t('dialog.duplicate.empty'),
			t('dialog.duplicate.with-contents'),
			t('dialog.cancel'),
		]);
	});

	it('duplicates an epic with contents — descendants copied, relations remapped (FR-047)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// Fresh titles for every copied note; the stories' epic slot now
		// points at the epic copy, the epic copy keeps its task relation.
		// E-10: "Epic 1" increments to "Epic 2"; "S1" would take "S2" but a
		// sibling story already holds it → "S3", and "S2" then → "S4".
		expect(vault.content('Epic 2.md')).toContain('title: "Epic 2"');
		expect(vault.content('Epic 2.md')).toContain('task: "[[Task1]]"');
		expect(vault.content('S3.md')).toContain('epic: "[[Epic 2]]"');
		expect(vault.content('S4.md')).toContain('epic: "[[Epic 2]]"');
		// The copies' board lines follow the source epic's line, in walk order.
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'Epic 2', 'S3', 'S4', 'S1', 'S2',
		]);
		// Originals untouched.
		expect(vault.content('Epic1.md')).toBe(EPIC_FIXTURE['Epic1.md']);
		expect(vault.content('S1.md')).toBe(EPIC_FIXTURE['S1.md']);
		expect(vault.content('S2.md')).toBe(EPIC_FIXTURE['S2.md']);
		expect(vault.content('Unrelated.md')).toBe(EPIC_FIXTURE['Unrelated.md']);
		expect(vault.trashed).toEqual([]);
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('duplicates an epic with contents — PL-synonym slot keys remap and keep their spelling (FR-047, FR-012)', async () => {
		const vault = createBoardVault(PL_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// `epik:` is a PL synonym of `epic` (FR-012): the copy's slot must
		// point at the epic copy while keeping the note's key spelling.
		expect(vault.content('Epic 2.md')).toContain('title: "Epic 2"');
		expect(vault.content('S2.md')).toContain('epik: "[[Epic 2]]"');
		// The story copy gets a fresh title slot inserted (S1 had none).
		expect(vault.content('S2.md')).toContain('story: "S2"');
		expect(boardTargets(vault)).toEqual(['Epic1', 'Epic 2', 'S2', 'S1']);
		expect(vault.content('S1.md')).toBe(PL_FIXTURE['S1.md']);
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('duplicates an epic empty — only the object itself is copied (FR-048)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('empty');

		expect(vault.content('Epic 2.md')).toContain('title: "Epic 2"');
		expect(vault.content('Epic 2.md')).toContain('task: "[[Task1]]"');
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'Epic 2', 'S1', 'S2',
		]);
		// No story copies exist — the vault grew by exactly the epic copy.
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(EPIC_FIXTURE).length + 1);
		expect(paths).toContain('Epic 2.md');
		expect(vault.content('S1.md')).toBe(EPIC_FIXTURE['S1.md']);
	});

	it('duplicates a release with contents — the whole release content copies (T024, FR-047)', async () => {
		const vault = createBoardVault(RELEASE_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, RELEASE_TITLE);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// The release copy lands directly below the original; the story copy
		// follows and its release slot points at the release copy ("S1" →
		// "S2", free — E-10 increment).
		expect(vault.content('R 2.md')).toContain('title: "R 2"');
		expect(vault.content('S2.md')).toContain('release: "[[R 2]]"');
		expect(boardTargets(vault)).toEqual(['R1', 'R 2', 'S2', 'S1']);
		expect(vault.content('R1.md')).toBe(RELEASE_FIXTURE['R1.md']);
		expect(vault.content('S1.md')).toBe(RELEASE_FIXTURE['S1.md']);
	});

	it('Cancel writes nothing at all (FR-044)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('cancel');

		expect(vault.trashed).toEqual([]);
		for (const [path, content] of Object.entries(EPIC_FIXTURE)) {
			expect(vault.content(path), path).toBe(content);
		}
		expect(vault.content('Epic 2.md')).toBe('');
		// No re-render happened — the board still shows the stories.
		expect(view.contentEl.querySelector('.usm-story-card')).not.toBeNull();
	});

	it('copies a childless hierarchy directly — no dialog (FR-048)', async () => {
		const vault = createBoardVault(EMPTY_EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await settleBoardWrite();

		expect(document.querySelector('.usm-confirm-dialog')).toBeNull();
		expect(vault.content('Epic 2.md')).toContain('title: "Epic 2"');
		expect(boardTargets(vault)).toEqual(['Activity1', 'Task1', 'Epic1', 'Epic 2']);
	});

	it('Alt-drags a story as a copy — the original stays, the copy appears adjacent (FR-043)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const column = view.contentEl.querySelector<HTMLElement>('.usm-epic-column');
		expect(column).not.toBeNull();
		rects.set(column as HTMLElement, domRect(0, 0, 400, 600));
		const card = view.contentEl.querySelector<HTMLElement>(
			'.usm-story-card[data-usm-path="S1.md"], .usm-story-card-header[data-usm-path="S1.md"]',
		);
		expect(card).not.toBeNull();

		await altDrag(card as HTMLElement, { x: 5, y: 5 }, { x: 60, y: 60 });

		// The copy exists with a fresh title ("S1" → "S3": "S2" is taken by
		// the sibling story — E-10); the original is untouched and still on
		// its line (a move would have rewritten the board instead).
		expect(vault.content('S3.md')).toContain('story: "S3"');
		expect(vault.content('S3.md')).toContain('epic: "[[Epic1]]"');
		expect(vault.content('S1.md')).toBe(EPIC_FIXTURE['S1.md']);
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'S1', 'S3', 'S2',
		]);
		expect(document.querySelector('.usm-confirm-dialog')).toBeNull();
	});

	it('Alt-drags a release as a copy — the whole release content copies (FR-043, T024)', async () => {
		const vault = createBoardVault(RELEASE_FIXTURE);
		const view = await mountBoardView(vault);

		const section = Array.from(
			view.contentEl.querySelectorAll<HTMLElement>('.usm-release'),
		).find((candidate) =>
			candidate.querySelector('.usm-release-title[data-usm-path="R1.md"]') !== null,
		);
		expect(section).not.toBeUndefined();
		rects.set(section as HTMLElement, domRect(0, 0, 400, 300));
		const title = view.contentEl.querySelector<HTMLElement>(RELEASE_TITLE);
		expect(title).not.toBeNull();

		await altDrag(title as HTMLElement, { x: 5, y: 5 }, { x: 60, y: 60 });

		// The release has a child story, so the children dialog comes first
		// even for an Alt-drag (FR-044); "with contents" copies the whole
		// release content.
		await chooseDuplicateOutcome('with-contents');

		// Whole-content copy: the release note AND its child story, with the
		// story's release slot remapped to the release copy ("S1" → "S2",
		// free — E-10 increment).
		expect(vault.content('R 2.md')).toContain('title: "R 2"');
		expect(vault.content('S2.md')).toContain('release: "[[R 2]]"');
		expect(boardTargets(vault)).toEqual(['R1', 'R 2', 'S2', 'S1']);
		expect(vault.content('R1.md')).toBe(RELEASE_FIXTURE['R1.md']);
		expect(vault.content('S1.md')).toBe(RELEASE_FIXTURE['S1.md']);
	});

	it('duplicates a task with contents — the whole task block copies (FR-047)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, TASK_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// Two-level recursion (task → epic → stories): the task copy keeps its
		// activity relation, the epic copy points at the task copy, the story
		// copies at the epic copy. E-10: "Task 1"→"Task 2", "Epic 1"→"Epic 2";
		// "S1"→"S3" and "S2"→"S4" because "S2"/"S3" are taken.
		expect(vault.content('Task 2.md')).toContain('title: "Task 2"');
		expect(vault.content('Task 2.md')).toContain('activity: "[[Activity1]]"');
		expect(vault.content('Epic 2.md')).toContain('task: "[[Task 2]]"');
		expect(vault.content('S3.md')).toContain('epic: "[[Epic 2]]"');
		expect(vault.content('S4.md')).toContain('epic: "[[Epic 2]]"');
		// The copy group anchors after the source task's WHOLE block (its line
		// plus the child epic lines) — after Epic1's line, in walk order; the
		// stories stay behind the block.
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'Task 2', 'Epic 2', 'S3', 'S4',
			'S1', 'S2',
		]);
		expect(vault.content('Task1.md')).toBe(EPIC_FIXTURE['Task1.md']);
		expect(vault.content('Epic1.md')).toBe(EPIC_FIXTURE['Epic1.md']);
		// Exactly the four planned copies were created — nothing else
		// touched the vault.
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(EPIC_FIXTURE).length + 4);
	});

	it('duplicates an activity empty — the copy lands after the whole activity block (FR-048)', async () => {
		const vault = createBoardVault(EPIC_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, ACTIVITY_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('empty');

		expect(vault.content('Activity 2.md')).toContain('title: "Activity 2"');
		// The activity copy anchors after the source's whole block (activity
		// line + descendant task/epic lines) — after Epic1's line, before the
		// stories (which are not part of the block).
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'Activity 2', 'S1', 'S2',
		]);
		// Only the object itself copied — the vault grew by exactly one note.
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(EPIC_FIXTURE).length + 1);
	});

	it('copies a child linked twice on the board only once (E-09 multiplicity)', async () => {
		const vault = createBoardVault(MULTI_LINK_FIXTURE);
		const view = await mountBoardView(vault);

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// S1 is linked twice — it still gets exactly ONE copy ("S3"; "S2" is
		// taken by the sibling story), and the group stays compact.
		expect(vault.content('S3.md')).toContain('epic: "[[Epic 2]]"');
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(MULTI_LINK_FIXTURE).length + 3);
		expect(boardTargets(vault)).toEqual([
			'Activity1', 'Task1', 'Epic1', 'Epic 2', 'S3', 'S4',
			'S1', 'S1', 'S2',
		]);
	});

	it('duplicates an epic with contents when child titles differ from their file names (FR-045, E-10)', async () => {
		const vault = createBoardVault(UNTITLED_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// The plan must dodge the existing FILE names ("Untitled 2"), not
		// just the titles, so the copies land on the free names "Untitled 3"
		// / "Untitled 4" instead of crashing onto the existing "Untitled 2".
		expect(vault.content('Epic 2.md')).toContain('title: "Epic 2"');
		expect(vault.content('Untitled 3.md')).toContain('story: "Untitled 3"');
		expect(vault.content('Untitled 4.md')).toContain('story: "Untitled 4"');
		expect(boardTargets(vault)).toEqual([
			'Epic1', 'Epic 2', 'Untitled 3', 'Untitled 4', 'Untitled', 'Untitled 2',
		]);
		// Originals untouched; the vault grew by exactly the three copies.
		expect(vault.content('Epic1.md')).toBe(UNTITLED_FIXTURE['Epic1.md']);
		expect(vault.content('Untitled.md')).toBe(UNTITLED_FIXTURE['Untitled.md']);
		expect(vault.content('Untitled 2.md')).toBe(UNTITLED_FIXTURE['Untitled 2.md']);
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(UNTITLED_FIXTURE).length + 3);
		expect(errSpy).not.toHaveBeenCalled();
	});

	it('refuses a duplicate whose sanitized name hits an existing file — trashing the copy it made (FR-045, no orphans)', async () => {
		const vault = createBoardVault(REFUSE_FIXTURE);
		const view = await mountBoardView(vault);
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

		const items = openObjectMenu(view, EPIC_HEADER);
		clickMenu(items, t('menu.duplicate'));
		await chooseDuplicateOutcome('with-contents');

		// The child "A/B 1" plans onto "A/B 2", which sanitizes to "AB 2" —
		// an existing file. createNote refuses, the duplicate fails, and the
		// epic copy made before the refusal is trashed, not left orphaned.
		expect(errSpy).toHaveBeenCalledWith(
			'USM: duplication failed',
			expect.any(Error),
		);
		expect(vault.trashed).toEqual(['Epic A 2.md']);
		const paths = vault.app.vault.getFiles().map((file) => file.path);
		expect(paths).toHaveLength(Object.keys(REFUSE_FIXTURE).length);
		expect(paths).not.toContain('Epic A 2.md');
		// The board was never rewritten — no copy group landed.
		expect(boardTargets(vault)).toEqual(['Epic1', 'Src', 'AB 2']);
	});
});