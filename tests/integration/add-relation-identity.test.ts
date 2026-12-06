/**
 * T021a round 2 — relation identity in the add flows (regression for the
 * phase reviewer's high finding).
 *
 * The add-story / add-hierarchy flows resolve their target notes by
 * targetPath, but must write the relation wikilinks from the RESOLVED
 * PATH'S BASENAME — never from the note's frontmatter title: relation
 * resolution is filename/alias based (metadataCache.getFirstLinkpathDest),
 * a title is never a resolution source. Two pathologies:
 * - two notes sharing a display title (`Untitled`): a title-based link
 *   resolves to the wrong note (the Q12 scenario — the new story lands
 *   in the same-title twin's column);
 * - a renamed note (T021 renames change the frontmatter title, never the
 *   file name): a title-based link matches no file or alias → broken
 *   relation → the object lands in Unassigned.
 *
 * The view is mounted against the functional vault mock
 * (tests/helpers/mock-board-vault.ts); assertions run on re-parsed bytes,
 * so they exercise the same resolution path the board uses at runtime.
 */
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	settleBoardWrite,
} from '../helpers/mock-board-vault';
import { parseBoardEntries } from '../../src/obsidian/board-parser';
import { UNASSIGNED, cellKey } from '../../src/domain/types';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

afterEach(() => {
	document.body.innerHTML = '';
});

/** The `.usm-epic-column` whose cell key is exactly `key`. */
function columnByKey(container: HTMLElement, key: string): HTMLElement {
	const column = Array.from(
		container.querySelectorAll<HTMLElement>('.usm-epic-column'),
	).find((c) => c.getAttribute('data-usm-cell-key') === key);
	if (column === undefined) {
		throw new Error(`No epic column with cell key ${key}`);
	}
	return column;
}

/** Click the "+ Add story" button inside a column. */
async function clickAddStory(container: HTMLElement, key: string): Promise<void> {
	const addBtn = columnByKey(container, key).querySelector<HTMLElement>(
		'.usm-add-story-btn',
	);
	if (addBtn === null) {
		throw new Error(`No add-story button in column ${key}`);
	}
	addBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
	await settleBoardWrite();
}

describe('T021a — add-flow relation identity (add story)', () => {
	it('writes the relation to the SECOND same-title epic, not its twin (#9/Q12)', async () => {
		const contents: Record<string, string> = {
			[BOARD_PATH]: [
				'---',
				'usm-board: true',
				'---',
				'- [[Activity]]',
				'- [[Task]]',
				'- [[Untitled]]',
				'- [[Untitled 2]]',
				'- [[S1]]',
			].join('\n'),
			'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
			'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
			// Two epics sharing the display title "Untitled" — distinct
			// objects (identity is the path).
			'Untitled.md': '---\nusm-object: epic\ntitle: Untitled\ntask: "[[Task]]"\n---\n',
			'Untitled 2.md': '---\nusm-object: epic\ntitle: Untitled\ntask: "[[Task]]"\n---\n',
			'S1.md': '---\nepic: "[[Untitled]]"\n---\n',
		};
		const vault = createBoardVault(contents);
		const view = await mountBoardView(vault);

		// The "+ Add story" button of the SECOND epic's column. The new
		// note file is "Untitled 3.md" ("Untitled" and "Untitled 2" are
		// already taken; createUniqueNote appends a numbered suffix).
		const secondKey = cellKey('Activity.md', 'Task.md', 'Untitled 2.md', UNASSIGNED);
		await clickAddStory(view.contentEl, secondKey);

		// The new story's epic relation must resolve to the SECOND epic —
		// a title-based `[[Untitled]]` would resolve to Untitled.md instead.
		const parsed = parseBoardEntries(vault.app, vault.file(BOARD_PATH));
		const newStory = parsed.stories.find((s) => s.targetPath === 'Untitled 3.md');
		expect(newStory).toBeDefined();
		expect(newStory?.attributes.epic?.linkPath).toBe('Untitled 2.md');

		// User-visible symptom: the new card renders in its own column,
		// not in the same-title twin's column (the exact #9 symptom).
		const secondColumn = columnByKey(view.contentEl, secondKey);
		const firstKey = cellKey('Activity.md', 'Task.md', 'Untitled.md', UNASSIGNED);
		const firstColumn = columnByKey(view.contentEl, firstKey);
		expect(secondColumn.querySelectorAll('.usm-story-card')).toHaveLength(1);
		expect(firstColumn.querySelectorAll('.usm-story-card')).toHaveLength(1);
	});

	it('writes a resolvable relation under a renamed epic (title ≠ file name)', async () => {
		const contents: Record<string, string> = {
			[BOARD_PATH]: [
				'---',
				'usm-board: true',
				'---',
				'- [[Activity]]',
				'- [[Task]]',
				'- [[Onboarding]]',
				'- [[S1]]',
			].join('\n'),
			'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
			'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
			// Renamed via T021: the frontmatter title changed, the file did
			// not — `[[Login]]` matches no file or alias.
			'Onboarding.md': '---\nusm-object: epic\ntitle: Login\ntask: "[[Task]]"\n---\n',
			'S1.md': 'No frontmatter at all.\n',
		};
		const vault = createBoardVault(contents);
		const view = await mountBoardView(vault);

		const columnKey = cellKey('Activity.md', 'Task.md', 'Onboarding.md', UNASSIGNED);
		await clickAddStory(view.contentEl, columnKey);

		const parsed = parseBoardEntries(vault.app, vault.file(BOARD_PATH));
		const newStory = parsed.stories.find((s) => s.targetPath === 'Untitled.md');
		expect(newStory).toBeDefined();
		// The relation must resolve to the note's PATH, not to its title.
		expect(newStory?.attributes.epic?.linkPath).toBe('Onboarding.md');
	});
});

describe('T021a — add-flow relation identity (add hierarchy)', () => {
	it('writes the epic→task relation to the renamed task note, not its title', async () => {
		const contents: Record<string, string> = {
			[BOARD_PATH]: [
				'---',
				'usm-board: true',
				'---',
				'- [[Activity]]',
				'- [[Tasks]]',
				'- [[E1]]',
				'- [[S1]]',
			].join('\n'),
			'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
			// Renamed via T021: title "Signup", file Tasks.md.
			'Tasks.md': '---\nusm-object: task\ntitle: Signup\nactivity: "[[Activity]]"\n---\n',
			'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Tasks]]"\n---\n',
			'S1.md': '---\nepic: "[[E1]]"\n---\n',
		};
		const vault = createBoardVault(contents);
		const view = await mountBoardView(vault);

		// The "+" button on the E1 epic header adds a sibling epic under
		// E1's parent task — the relation must point at Tasks.md, not
		// "[[Signup]]" (the task's renamed title).
		const label = view.contentEl.querySelector<HTMLElement>(
			'.usm-header-label[data-usm-path="E1.md"]',
		);
		expect(label).not.toBeNull();
		// The add button is a sibling of the header pill (Figma "Top
		// instance header": cell > inner > label, button after the
		// inner), so it is a descendant of the epic cell — query from
		// the cell, not from the label's direct parent.
		const addBtn = label?.closest('.usm-header-cell--epic')?.querySelector<HTMLElement>(
			'button.usm-add-btn',
		);
		expect(addBtn).not.toBeNull();
		addBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
		await settleBoardWrite();

		const parsed = parseBoardEntries(vault.app, vault.file(BOARD_PATH));
		const newEpic = parsed.hierarchy.find((h) => h.targetPath === 'Untitled.md');
		expect(newEpic).toBeDefined();
		expect(newEpic?.kind).toBe('epic');
		expect(newEpic?.parentPath).toBe('Tasks.md');
	});
});