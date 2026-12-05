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
 * - without an `onContextMenu` handler nothing is wired (perf harness).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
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
			expect(target.kind).toBe(kind);
			expect(target.path).toMatch(/\.md$/);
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
