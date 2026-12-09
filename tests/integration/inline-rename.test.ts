/**
 * End-to-end tests for the inline rename flow (T021, US5, FR-030–FR-035).
 *
 * Mounts the real BoardView over a functional vault mock (see
 * tests/helpers/mock-board-vault.ts) and drives the two triggers:
 * - context-menu Rename → inline editor on the object's title element;
 * - double-click (debounced against the single-click open) → same editor.
 *
 * Assertions run on the actual note bytes: Enter commits the new title to
 * the frontmatter through the title cascade (FR-033 — the md body is never
 * touched), Escape cancels with no write. The editor mechanics themselves
 * (Enter/Escape/outside-click, shortcut suppression, smooth scroll) are
 * covered by tests/unit/inline-edit.test.ts; these tests verify the
 * wiring: trigger → editor on the right element with the current title →
 * write to the right note.
 *
 * Review-round-2 additions: the editor-session guards (no nested session
 * from a word-select double-click or a second Rename), the empty-value
 * guard, the stale-menu-closure recovery, and the live-update re-render.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	captureMenu,
} from '../helpers/mock-board-vault';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

patchHTMLElement();

const CONTENTS: Record<string, string> = {
	'Board.md': [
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
	'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
	'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
	'Epic.md': '---\nusm-object: epic\ntitle: Epic\ntask: "[[Task]]"\n---\n',
	'S1.md': [
		'---',
		'epic: "[[Epic]]"',
		'release: "[[R1]]"',
		'---',
		'# S1',
	].join('\n'),
};

const click = (el: Element): void => {
	el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
};

const typeAndPress = (input: HTMLInputElement, key: 'Enter' | 'Escape'): void => {
	input.dispatchEvent(
		new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
	);
};

beforeAll(() => {
	patchHTMLElement();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = '';
	// body.innerHTML does not reset body classes — the inline-edit
	// lifecycle adds `usm-inline-editing`; clear it between tests.
	document.body.classList.remove('usm-inline-editing');
});

describe('T021 — inline rename (US5)', () => {
	it('context-menu Rename on a release commits the title to frontmatter', async () => {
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

		const rename = items.find((item) => item.title === 'Rename');
		expect(rename).toBeDefined();
		rename?.click?.();

		// The editor opens on the release's label with the current title.
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		expect(input?.value).toBe('R1');

		if (input !== null) {
			input.value = 'R1 Renamed';
			typeAndPress(input, 'Enter');
		}
		// FR-033: the frontmatter title is updated; the body is untouched.
		// (yamlScalar quotes values containing spaces.)
		expect(vault.content('R1.md')).toContain('title: "R1 Renamed"');
		expect(view.contentEl.querySelector('.usm-inline-edit')).toBeNull();
	});

	it('double-click on a story card renames via the story cascade', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);

		const card = view.contentEl.querySelector<HTMLElement>(
			'.usm-story-card-header[data-usm-path="S1.md"]',
		);
		expect(card).not.toBeNull();
		// Two clicks within the gate window: the second cancels the pending
		// open and renames instead (FR-030).
		click(card as Element);
		click(card as Element);

		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		// The story carries no story/title line → the title cascade falls
		// back to the file name.
		expect(input?.value).toBe('S1');

		if (input !== null) {
			input.value = 'S1 Renamed';
			typeAndPress(input, 'Enter');
		}
		// Story without a `story`/`title` slot → renameTitle writes `story`
		// (quoted: the value contains a space).
		expect(vault.content('S1.md')).toContain('story: "S1 Renamed"');
		// FR-033: the md body is never modified by a rename.
		expect(vault.content('S1.md')).toContain('# S1');
	});

	it('Escape cancels with no write (FR-033)', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		expect(title).not.toBeNull();
		click(title as Element);
		click(title as Element);

		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		if (input !== null) {
			input.value = 'Should not persist';
			typeAndPress(input, 'Escape');
		}

		expect(vault.content('R1.md')).toContain('title: R1');
		expect(vault.content('R1.md')).not.toContain('Should not persist');
		expect(view.contentEl.querySelector('.usm-inline-edit')).toBeNull();
	});

	it('an empty value commits nothing (guard)', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const items = captureMenu();

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		items.find((item) => item.title === 'Rename')?.click?.();

		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		if (input !== null) {
			// Whitespace trims to empty — the guard must skip the write
			// entirely (`renameTitle` has no empty guard of its own).
			input.value = '   ';
			typeAndPress(input, 'Enter');
		}
		expect(vault.content('R1.md')).toContain('title: R1');
		expect(vault.content('R1.md')).not.toContain('title: ""');
		expect(view.contentEl.querySelector('.usm-inline-edit')).toBeNull();
	});

	it('a word-select double-click inside the field never nests a second session', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const items = captureMenu();

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		items.find((item) => item.title === 'Rename')?.click?.();

		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		// Two clicks inside the field (caret / word-select) must not reach
		// the header's double-click gate — no nested editor session.
		click(input as Element);
		click(input as Element);
		expect(view.contentEl.querySelectorAll('.usm-inline-edit')).toHaveLength(1);

		if (input !== null) {
			input.value = 'R1 Typed';
			typeAndPress(input, 'Enter');
		}
		// Exactly one write, with the value typed into the single session.
		expect(vault.content('R1.md')).toContain('title: "R1 Typed"');
	});

	it('a second Rename while the editor is open is a no-op (no nesting)', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const items = captureMenu();

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		items.find((item) => item.title === 'Rename')?.click?.();
		const firstInput = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(firstInput).not.toBeNull();

		// Re-open the menu on the same release and trigger Rename again:
		// the re-entry guard must refuse the second session.
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		const renames = items.filter((item) => item.title === 'Rename');
		renames[renames.length - 1]?.click?.();

		// Node identity, not count: a nested session would REPLACE the
		// input (startInlineEdit empties the target), keeping the count
		// at 1 — the same node must survive the refused second call.
		// (No isConnected check: the view's contentEl is not attached to
		// document in this harness, so a live input reports false.)
		expect(view.contentEl.querySelector('.usm-inline-edit')).toBe(firstInput);
	});

	it('Rename after a re-render lands on the live element (stale closure)', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const items = captureMenu();

		const staleTitle = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		expect(staleTitle).not.toBeNull();
		staleTitle?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);

		// A live-update re-render replaces every element while the menu is
		// open; the captured menu closure still points at the old tree.
		vault.fire('changed', vault.file('Board.md'));
		await new Promise((resolve) => {
			setTimeout(resolve, 350);
		});

		items.find((item) => item.title === 'Rename')?.click?.();

		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		// The editor lives in the current tree, not the detached one.
		expect(view.contentEl.contains(input as Node)).toBe(true);
		expect(input?.value).toBe('R1');
	});

	it('the board re-renders the new title after a live-update event (FR-033)', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);

		const card = view.contentEl.querySelector<HTMLElement>(
			'.usm-story-card-header[data-usm-path="S1.md"]',
		);
		expect(card).not.toBeNull();
		click(card as Element);
		click(card as Element);
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		if (input !== null) {
			input.value = 'S1 Renamed';
			typeAndPress(input, 'Enter');
		}
		expect(vault.content('S1.md')).toContain('story: "S1 Renamed"');

		// The live-update watcher (metadataCache 'changed') re-renders the
		// board (debounced 250 ms) — the card shows the new title.
		vault.fire('changed', vault.file('S1.md'));
		await new Promise((resolve) => {
			setTimeout(resolve, 350);
		});
		const header = view.contentEl.querySelector(
			'.usm-story-card-header[data-usm-path="S1.md"]',
		);
		expect(header?.textContent).toBe('S1 Renamed');
	});

	it('clicking another card while editing only exits the edit (FR-035 exit-only)', async () => {
		const twoStories: Record<string, string> = {
			...CONTENTS,
		};
		twoStories['Board.md'] = `${twoStories['Board.md']}\n- [[S2]]`;
		twoStories['S2.md'] = [
			'---',
			'epic: "[[Epic]]"',
			'release: "[[R1]]"',
			'---',
			'# S2',
		].join('\n');
		const vault = createBoardVault(twoStories);
		const view = await mountBoardView(vault);

		// Editor open on S1 (the double-click gate path).
		const cardS1 = view.contentEl.querySelector<HTMLElement>(
			'.usm-story-card-header[data-usm-path="S1.md"]',
		);
		expect(cardS1).not.toBeNull();
		click(cardS1 as Element);
		click(cardS1 as Element);
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input).not.toBeNull();
		if (input !== null) {
			input.value = 'S1 exited';
		}

		// The exiting press must reach the session's document-capture
		// pointerdown listener: attach the board tree (as Obsidian does) —
		// events from a detached tree never propagate to `document`. The
		// file's afterEach clears body, so nothing leaks.
		document.body.appendChild(view.contentEl);

		// The press that exits the edit: pointerdown + the click completing
		// it, twice — the gate-window gesture that used to open S2's editor.
		// Fake timers: the gate's deferred single-click must not fire
		// openNote(S2) after the test ends.
		vi.useFakeTimers();
		const press = (el: Element): void => {
			el.dispatchEvent(
				new Event('pointerdown', { bubbles: true, cancelable: true }),
			);
			click(el);
		};
		const cardS2 = view.contentEl.querySelector<HTMLElement>(
			'.usm-story-card-header[data-usm-path="S2.md"]',
		);
		expect(cardS2).not.toBeNull();
		press(cardS2 as Element);
		press(cardS2 as Element);

		// The exiting press only ends the edit: S1's name is saved, and
		// S2's editor never opens.
		expect(vault.content('S1.md')).toContain('story: "S1 exited"');
		expect(view.contentEl.querySelector('.usm-inline-edit')).toBeNull();
		expect(vault.content('S2.md')).toBe(twoStories['S2.md']);
	});
});

describe('T042 — hover inertness during inline edit (FR-035)', () => {
	/** Open the context-menu Rename editor on R1 (the standard trigger). */
	const openReleaseRename = (view: { contentEl: HTMLElement }): HTMLInputElement | null => {
		const items = captureMenu();
		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		items.find((item) => item.title === 'Rename')?.click?.();
		return view.contentEl.querySelector<HTMLInputElement>('.usm-inline-edit');
	};

	it('closing the view mid-edit disposes the session: no body-class leak, no write', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const input = openReleaseRename(view);
		expect(input).not.toBeNull();
		// Sentinel: a regressed teardown that commits would write this
		// value, so the no-write assertion below actually bites.
		if (input !== null) {
			input.value = 'discarded-close';
		}
		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		await (view as unknown as { onClose(): Promise<void> }).onClose();

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		expect(vault.content('R1.md')).toBe(CONTENTS['R1.md']);
	});

	it('a live-update re-render mid-edit disposes the session: no body-class leak, no write', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const input = openReleaseRename(view);
		expect(input).not.toBeNull();
		// Sentinel: a regressed teardown that commits would write this
		// value, so the no-write assertion below actually bites.
		if (input !== null) {
			input.value = 'discarded-rerender';
		}
		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		// The debounced live-update watcher re-renders the board (250 ms) —
		// the same trigger the stale-closure test above uses; it drives the
		// real refreshMap() → renderMap() path that empties contentEl.
		vault.fire('changed', vault.file('Board.md'));
		await new Promise((resolve) => {
			setTimeout(resolve, 350);
		});

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		expect(vault.content('R1.md')).toBe(CONTENTS['R1.md']);
	});

	it('unloading the file mid-edit disposes the session: no body-class leak, no write', async () => {
		const vault = createBoardVault(CONTENTS);
		const view = await mountBoardView(vault);
		const input = openReleaseRename(view);
		expect(input).not.toBeNull();
		// Sentinel: a regressed teardown that commits would write this
		// value, so the no-write assertion below actually bites.
		if (input !== null) {
			input.value = 'discarded-unload';
		}
		expect(document.body.classList.contains('usm-inline-editing')).toBe(true);

		await view.onUnloadFile(vault.file('Board.md'));

		expect(document.body.classList.contains('usm-inline-editing')).toBe(false);
		expect(vault.content('R1.md')).toBe(CONTENTS['R1.md']);
	});

	it('styles.css carries the FR-035 inert rule pair, scoped to map descendants', () => {
		const cssPath = join(dirname(fileURLToPath(import.meta.url)), '../../styles.css');
		const css = readFileSync(cssPath, 'utf8');

		// Scoped inertness: every map descendant except the editor stops
		// hit-testing while the body class is set — no :hover fires.
		const scoped = /body\.usm-inline-editing\s+\.usm-board-map\s+\*:not\(\.usm-inline-edit\)\s*\{[^}]*pointer-events:\s*none/.exec(css);
		expect(scoped).not.toBeNull();
		// The editor keeps pointer events: the property is inherited, so
		// the exemption must be explicit.
		const exempt = /body\.usm-inline-editing\s+\.usm-board-map\s+\.usm-inline-edit\s*\{[^}]*pointer-events:\s*auto/.exec(css);
		expect(exempt).not.toBeNull();
		// Regression guard: a bare `body.usm-inline-editing *` rule would
		// zero the map container's own pointer-events (outside-press
		// pointerdown + scrolling) — the same guard pan-mode-isolation uses.
		const bare = /body\.usm-inline-editing\s+\*(?![\w.-])[^{]*\{[^}]*pointer-events:\s*none/.exec(css);
		expect(bare).toBeNull();
	});
});
