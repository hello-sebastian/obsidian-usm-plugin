/**
 * Story-card drag wiring tests (T012, FR-012..FR-019).
 *
 * The renderer wires pointer drags via the drag engine (src/ui/drag-drop.ts);
 * these tests verify the wiring itself — the engine's mechanics (ghost,
 * threshold, Escape) are covered by tests/unit/drag-drop.test.ts.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createStoryCard } from '../../src/ui/story-card';
import { patchHTMLElement } from '../helpers/dom-patch';
import type { StoryEntry } from '../../src/domain/types';

patchHTMLElement();

function makeEntry(overrides: Partial<StoryEntry> = {}): StoryEntry {
	return {
		id: 'Board.md::0',
		targetPath: 'S1.md',
		displayText: 'S1',
		title: 'Story 1',
		isBroken: false,
		bodyLineIndex: 0,
		attributes: {
			activity: null,
			task: null,
			epic: { text: 'E1', linkPath: 'E.md' },
			release: { text: 'R1', linkPath: 'R1.md' },
		},
		...overrides,
	};
}

function pointerEvent(type: string, init: PointerEventInit = {}): PointerEvent {
	return new PointerEvent(type, {
		bubbles: true,
		cancelable: true,
		button: 0,
		isPrimary: true,
		pointerType: 'mouse',
		...init,
	} as PointerEventInit);
}

function mount(entry: StoryEntry, drag?: { onDragMove: () => null }) {
	const parent = document.createElement('div');
	document.body.appendChild(parent);
	const openNote = vi.fn();
	const card = createStoryCard(
		parent,
		entry,
		openNote,
		drag === undefined ? undefined : { onDragMove: drag.onDragMove, onDragEnd: vi.fn() },
	);
	return { card, openNote };
}

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

describe('story-card drag wiring (T012)', () => {
	it('wires the drag engine onto a healthy card', () => {
		const onDragMove = vi.fn(() => null);
		const { card } = mount(makeEntry(), { onDragMove });
		expect(card.classList.contains('usm-draggable')).toBe(true);

		card.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(
			pointerEvent('pointermove', { clientX: 160, clientY: 100 }),
		);

		// The engine began a drag (ghost rendered) — and onDragMove ran.
		expect(document.body.querySelector('.usm-drag-ghost')).not.toBeNull();
		expect(onDragMove).toHaveBeenCalled();
	});

	it('never wires drags onto broken cards (FR-012)', () => {
		const broken = makeEntry({
			isBroken: true,
			targetPath: null,
			title: 'Missing note',
			attributes: { activity: null, task: null, epic: null, release: null },
		});
		const onDragMove = vi.fn(() => null);
		const { card } = mount(broken, { onDragMove });
		expect(card.classList.contains('usm-draggable')).toBe(false);
		expect(card.classList.contains('usm-story-card--broken')).toBe(true);

		card.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(
			pointerEvent('pointermove', { clientX: 160, clientY: 100 }),
		);
		expect(onDragMove).not.toHaveBeenCalled();
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
	});

	it('does not start a drag from an interactive element inside the card (FR-014)', () => {
		const onDragMove = vi.fn(() => null);
		const { card } = mount(makeEntry(), { onDragMove });
		const button = document.createElement('button');
		button.textContent = 'inner action';
		card.appendChild(button);

		button.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(
			pointerEvent('pointermove', { clientX: 160, clientY: 100 }),
		);

		expect(onDragMove).not.toHaveBeenCalled();
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
	});

	it('keeps the card inert for drags when no drag wiring is provided', () => {
		const { card } = mount(makeEntry());
		expect(card.classList.contains('usm-draggable')).toBe(false);

		card.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(
			pointerEvent('pointermove', { clientX: 160, clientY: 100 }),
		);
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
	});
});

describe('story-card rename gate (T021, FR-030)', () => {
	function mountRename(entry: StoryEntry = makeEntry()) {
		const parent = document.createElement('div');
		document.body.appendChild(parent);
		const openNote = vi.fn();
		const rename = vi.fn();
		const card = createStoryCard(parent, entry, openNote, undefined, rename);
		return { card, openNote, rename };
	}

	const click = (card: HTMLElement): void => {
		card.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
	};

	afterEach(() => {
		vi.useRealTimers();
	});

	it('a single click opens the note only after the gate window', () => {
		vi.useFakeTimers();
		const { card, openNote, rename } = mountRename();
		click(card);
		// The open is debounced: it waits out a possible second click.
		expect(openNote).not.toHaveBeenCalled();
		vi.advanceTimersByTime(250);
		expect(openNote).toHaveBeenCalledTimes(1);
		expect(openNote).toHaveBeenCalledWith('S1.md');
		expect(rename).not.toHaveBeenCalled();
	});

	it('a double click renames instead of opening', () => {
		vi.useFakeTimers();
		const { card, openNote, rename } = mountRename();
		click(card);
		click(card);
		expect(rename).toHaveBeenCalledTimes(1);
		const headerEl = rename.mock.calls[0]![0] as HTMLElement;
		expect(headerEl.classList.contains('usm-story-card-header')).toBe(true);
		// The second click cancelled the pending open for good.
		vi.advanceTimersByTime(500);
		expect(openNote).not.toHaveBeenCalled();
	});

	it('clicks inside the inline editor never reach the gate', () => {
		vi.useFakeTimers();
		const { card, openNote, rename } = mountRename();
		const input = document.createElement('input');
		input.className = 'usm-inline-edit';
		card.appendChild(input);
		click(input);
		vi.advanceTimersByTime(500);
		expect(openNote).not.toHaveBeenCalled();
		expect(rename).not.toHaveBeenCalled();
	});

	it('keyboard activation stays immediate — the gate only gates clicks', () => {
		const { card, openNote, rename } = mountRename();
		// No fake timers: the open must happen synchronously (FR-030's
		// debounce separates pointer gestures only).
		card.dispatchEvent(
			new KeyboardEvent('keydown', {
				key: 'Enter',
				bubbles: true,
				cancelable: true,
			}),
		);
		expect(openNote).toHaveBeenCalledTimes(1);
		expect(openNote).toHaveBeenCalledWith('S1.md');
		expect(rename).not.toHaveBeenCalled();
	});

	it('broken cards stay inert — no open, no rename (FR-012)', () => {
		vi.useFakeTimers();
		const broken = makeEntry({
			isBroken: true,
			targetPath: null,
			title: 'Missing note',
			attributes: { activity: null, task: null, epic: null, release: null },
		});
		const { card, openNote, rename } = mountRename(broken);
		click(card);
		click(card);
		vi.advanceTimersByTime(500);
		expect(openNote).not.toHaveBeenCalled();
		expect(rename).not.toHaveBeenCalled();
	});
});
