/**
 * Wiring tests for the typed context menu (T020, US4).
 *
 * Renders the fixture board through the real {@link BoardRenderer} with an
 * `onContextMenu` callback and asserts:
 * - a `contextmenu` event on a story card, an epic/task/activity header
 *   and a release title reaches the view with the right kind + path + title;
 * - the event is `preventDefault()`ed (the native menu never shows);
 * - broken-link cards and UNASSIGNED headers are inert (no menu — there is
 *   no note to act on, FR-012);
 * - without an `onContextMenu` handler nothing is wired (perf harness);
 * - double-click (debounced against the single-click open, FR-030) reaches
 *   `onObjectRename` with the right kind/path and the element that carries
 *   the object's title (T021).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { parseBoardEntries } from '../../src/obsidian/board-parser';
import { buildGridModel } from '../../src/domain/board-model';
import { loadFixtureApp } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';
import { BoardRenderer } from '../../src/ui/board-renderer';
import type { ContextMenuTarget } from '../../src/ui/context-menu';

beforeAll(() => {
	patchHTMLElement();
});

function fixtureModel() {
	const fixture = loadFixtureApp();
	const boardFile = fixture.file('board.md');
	const parsed = parseBoardEntries(fixture.app, boardFile);
	return buildGridModel(parsed.stories, parsed.hierarchy);
}

function renderWithMenu(): {
	container: HTMLElement;
	onContextMenu: ReturnType<typeof vi.fn>;
} {
	const container = document.createElement('div');
	container.className = 'usm-board-map';
	const onContextMenu = vi.fn();
	new BoardRenderer(container, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, onContextMenu).render(fixtureModel());
	return { container, onContextMenu };
}

/** Render with a rename handler + open spy (T021 double-click tests). */
function renderWithRename(): {
	container: HTMLElement;
	openLink: ReturnType<typeof vi.fn>;
	onObjectRename: ReturnType<typeof vi.fn>;
} {
	const container = document.createElement('div');
	container.className = 'usm-board-map';
	const openLink = vi.fn();
	const onObjectRename = vi.fn();
	new BoardRenderer(container, openLink, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, onObjectRename).render(fixtureModel());
	return { container, openLink, onObjectRename };
}

function fireContextMenu(el: Element): Event {
	const evt = new MouseEvent('contextmenu', {
		bubbles: true,
		cancelable: true,
	});
	el.dispatchEvent(evt);
	return evt;
}

describe('T020 — context menu wiring (US4)', () => {
	it('opens the menu for a story card with kind/path/title', () => {
		const { container, onContextMenu } = renderWithMenu();
		const card = container.querySelector<HTMLElement>(
			'.usm-story-card:not(.usm-story-card--broken)',
		);
		expect(card).not.toBeNull();
		const evt = fireContextMenu(card as Element);
		expect(evt.defaultPrevented).toBe(true);
		expect(onContextMenu).toHaveBeenCalledTimes(1);
		const target = onContextMenu.mock.calls[0]![1] as ContextMenuTarget;
		expect(target.kind).toBe('story');
		expect(target.path).toMatch(/\.md$/);
		expect(target.title.length).toBeGreaterThan(0);
		// The rename target (T021) is the card's header element.
		const titleEl = onContextMenu.mock.calls[0]![2] as HTMLElement;
		expect(titleEl.classList.contains('usm-story-card-header')).toBe(true);
	});

	it('opens the menu for epic, task, activity and release headers', () => {
		const { container, onContextMenu } = renderWithMenu();
		// Linked header cells carry `data-usm-path` on their label (set by
		// the drag wiring); UNASSIGNED ghost cells are inert and skipped.
		const linked = (selector: string): Element | null =>
			container
				.querySelector(`${selector} .usm-header-label[data-usm-path]`)
				?.closest(selector) ?? null;
		const expectations: Array<[Element | null, ContextMenuTarget['kind']]> = [
			[linked('.usm-header-cell--epic'), 'epic'],
			[linked('.usm-header-cell--task'), 'task'],
			[linked('.usm-header-cell--activity'), 'activity'],
			[
				Array.from(container.querySelectorAll('.usm-release-title')).find(
					(el) => !el.closest('.usm-release-header--unassigned'),
				) ?? null,
				'release',
			],
		];
		for (const [el, kind] of expectations) {
			expect(el, kind).not.toBeNull();
			onContextMenu.mockClear();
			fireContextMenu(el as Element);
			expect(onContextMenu, kind).toHaveBeenCalledTimes(1);
			const target = onContextMenu.mock.calls[0]![1] as ContextMenuTarget;
			expect(target.kind, kind).toBe(kind);
			expect(target.path).toMatch(/\.md$/);
			// The rename target (T021) is the header's label span.
			const titleEl = onContextMenu.mock.calls[0]![2] as HTMLElement;
			expect(titleEl.classList.contains('usm-header-label'), kind).toBe(true);
		}
	});

	it('is inert for broken-link cards and UNASSIGNED headers', () => {
		const { container, onContextMenu } = renderWithMenu();
		const broken = container.querySelector('.usm-story-card--broken');
		expect(broken).not.toBeNull();
		fireContextMenu(broken as Element);

		// The UNASSIGNED release header (first section) carries no link.
		const unassigned = container.querySelector(
			'.usm-release-header--unassigned .usm-release-title',
		);
		expect(unassigned).not.toBeNull();
		fireContextMenu(unassigned as Element);

		expect(onContextMenu).not.toHaveBeenCalled();
	});

	it('wires nothing when the view supplies no handler (perf harness)', () => {
		const container = document.createElement('div');
		new BoardRenderer(container).render(fixtureModel());
		const card = container.querySelector<HTMLElement>('.usm-story-card');
		const evt = fireContextMenu(card as Element);
		// No handler → no preventDefault, no crash.
		expect(evt.defaultPrevented).toBe(false);
	});
});

describe('T021 — double-click rename wiring (FR-030)', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	const click = (el: Element): void => {
		el.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
	};

	it('double-clicking a story card renames with kind/path and the header element', () => {
		vi.useFakeTimers();
		const { container, onObjectRename, openLink } = renderWithRename();
		const card = container.querySelector<HTMLElement>(
			'.usm-story-card:not(.usm-story-card--broken)',
		);
		expect(card).not.toBeNull();
		click(card as Element);
		click(card as Element);
		expect(onObjectRename).toHaveBeenCalledTimes(1);
		const target = onObjectRename.mock.calls[0]![0] as ContextMenuTarget;
		const titleEl = onObjectRename.mock.calls[0]![1] as HTMLElement;
		expect(target.kind).toBe('story');
		expect(target.path).toMatch(/\.md$/);
		expect(titleEl.classList.contains('usm-story-card-header')).toBe(
			true,
		);
		// The second click cancelled the pending open for good.
		vi.advanceTimersByTime(500);
		expect(openLink).not.toHaveBeenCalled();
	});

	it('double-clicking a release title renames with the label span as target', () => {
		vi.useFakeTimers();
		const { container, onObjectRename, openLink } = renderWithRename();
		const title = Array.from(
			container.querySelectorAll('.usm-release-title'),
		).find((el) => !el.closest('.usm-release-header--unassigned'));
		expect(title).toBeDefined();
		click(title as Element);
		click(title as Element);
		expect(onObjectRename).toHaveBeenCalledTimes(1);
		const target = onObjectRename.mock.calls[0]![0] as ContextMenuTarget;
		const titleEl = onObjectRename.mock.calls[0]![1] as HTMLElement;
		expect(target.kind).toBe('release');
		expect(target.path).toMatch(/\.md$/);
		expect(titleEl.classList.contains('usm-header-label')).toBe(true);
		vi.advanceTimersByTime(500);
		expect(openLink).not.toHaveBeenCalled();
	});

	it('a single click on a linked header still opens after the gate window', () => {
		vi.useFakeTimers();
		const { container, onObjectRename, openLink } = renderWithRename();
		// A linked epic cell (the label carries the resolved note path);
		// UNASSIGNED ghost cells are inert and would never open.
		const cell = container
			.querySelector('.usm-header-cell--epic .usm-header-label[data-usm-path]')
			?.closest('.usm-header-cell--epic');
		expect(cell).not.toBeNull();
		click(cell as Element);
		expect(openLink).not.toHaveBeenCalled();
		vi.advanceTimersByTime(250);
		expect(openLink).toHaveBeenCalledTimes(1);
		expect(onObjectRename).not.toHaveBeenCalled();
	});

	it('clicks inside an active inline editor never reach the header gate', () => {
		vi.useFakeTimers();
		const { container, onObjectRename, openLink } = renderWithRename();
		const cell = container
			.querySelector('.usm-header-cell--epic .usm-header-label[data-usm-path]')
			?.closest('.usm-header-cell--epic');
		expect(cell).not.toBeNull();
		// Stand-in for the inline editor's input, nested inside the header.
		const input = document.createElement('input');
		input.className = 'usm-inline-edit';
		cell?.appendChild(input);
		// Caret-move click and word-select double-click inside the field:
		// neither may schedule an open nor a rename.
		click(input);
		click(input);
		vi.advanceTimersByTime(500);
		expect(onObjectRename).not.toHaveBeenCalled();
		expect(openLink).not.toHaveBeenCalled();
	});

	it('keyboard activation on a header stays immediate with rename wired', () => {
		const { container, openLink, onObjectRename } = renderWithRename();
		const cell = container
			.querySelector('.usm-header-cell--epic .usm-header-label[data-usm-path]')
			?.closest('.usm-header-cell--epic');
		expect(cell).not.toBeNull();
		// No fake timers: the open must happen synchronously — the gate
		// separates pointer gestures only (FR-030).
		cell?.dispatchEvent(
			new KeyboardEvent('keydown', {
				key: 'Enter',
				bubbles: true,
				cancelable: true,
			}),
		);
		expect(openLink).toHaveBeenCalledTimes(1);
		expect(onObjectRename).not.toHaveBeenCalled();
	});

	it('keys inside an editor on the header element never navigate (FR-032)', () => {
		const { container, openLink, onObjectRename } = renderWithRename();
		const cell = container
			.querySelector('.usm-header-cell--epic .usm-header-label[data-usm-path]')
			?.closest('.usm-header-cell--epic');
		expect(cell).not.toBeNull();
		// Stand-in for the inline editor's input, nested in the header —
		// the release-add flow and the rename recovery path put the
		// editor on the header element itself, where the render-time
		// keydown listener and the session's listener share the element.
		const input = document.createElement('input');
		input.className = 'usm-inline-edit';
		cell?.appendChild(input);
		const space = new KeyboardEvent('keydown', {
			key: ' ',
			bubbles: true,
			cancelable: true,
		});
		input.dispatchEvent(space);
		const enter = new KeyboardEvent('keydown', {
			key: 'Enter',
			bubbles: true,
			cancelable: true,
		});
		input.dispatchEvent(enter);
		expect(openLink).not.toHaveBeenCalled();
		expect(onObjectRename).not.toHaveBeenCalled();
		// The editor owns the keys: nothing prevented (Space must type,
		// Enter must reach the session's commit handler).
		expect(space.defaultPrevented).toBe(false);
		expect(enter.defaultPrevented).toBe(false);
	});

	it('broken cards are inert for double-click rename (FR-012)', () => {
		vi.useFakeTimers();
		const { container, onObjectRename, openLink } = renderWithRename();
		const broken = container.querySelector<HTMLElement>(
			'.usm-story-card--broken',
		);
		expect(broken).not.toBeNull();
		click(broken as Element);
		click(broken as Element);
		vi.advanceTimersByTime(500);
		expect(onObjectRename).not.toHaveBeenCalled();
		expect(openLink).not.toHaveBeenCalled();
	});
});
