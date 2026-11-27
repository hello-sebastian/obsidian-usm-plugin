/**
 * Story-slot computation tests (T012).
 *
 * `computeStorySlot` turns a drop position (pointer x/y) into the target
 * cell + insertion boundary. jsdom has no layout, so `getBoundingClientRect`
 * is mocked per element.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { computeStorySlot } from '../../src/ui/board-renderer';

function domRect(left: number, top: number, width: number, height: number): DOMRect {
	return {
		left,
		top,
		right: left + width,
		bottom: top + height,
		width,
		height,
		x: left,
		y: top,
		toJSON: () => ({}),
	} as DOMRect;
}

const rects = new Map<Element, DOMRect>();
vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
	return (rects.get(this) ?? domRect(0, 0, 0, 0)) as DOMRect;
});

afterEach(() => {
	rects.clear();
	document.body.innerHTML = '';
});

function makeCell(cellKey: string, cardRects: DOMRect[]): HTMLElement {
	const column = document.createElement('section');
	column.className = 'usm-epic-column';
	column.setAttribute('data-usm-cell-key', cellKey);
	for (const r of cardRects) {
		const card = document.createElement('article');
		card.className = 'usm-story-card';
		column.appendChild(card);
		rects.set(card, r);
	}
	rects.set(column, domRect(0, 0, 200, Math.max(600, cardRects.length * 60 + 40)));
	return column;
}

function mountCells(...columns: HTMLElement[]): HTMLElement {
	const container = document.createElement('div');
	for (const column of columns) {
		container.appendChild(column);
	}
	document.body.appendChild(container);
	return container;
}

describe('computeStorySlot (T012)', () => {
	it('returns before-story with the card top edge when the pointer is above the first card midpoint', () => {
		const column = makeCell('a::t::e::r', [domRect(10, 20, 180, 40)]);
		const container = mountCells(column);
		// Card spans 20..60 (midpoint 40); pointer at 10 is above it.
		const slot = computeStorySlot(container, 100, 10);
		expect(slot).not.toBeNull();
		expect(slot?.boundary).toBe(0);
		expect(slot?.kind).toBe('before-story');
		expect(slot?.cellKey).toBe('a::t::e::r');
		expect(slot?.rect.top).toBe(20);
	});

	it('returns the boundary of the first card whose midpoint is below the pointer', () => {
		const column = makeCell('a::t::e::r', [domRect(10, 20, 180, 40), domRect(10, 80, 180, 40)]);
		const container = mountCells(column);
		// First card mid = 40, second mid = 100. Pointer at 70 → before second.
		const slot = computeStorySlot(container, 100, 70);
		expect(slot?.boundary).toBe(1);
		expect(slot?.kind).toBe('before-story');
		expect(slot?.rect.top).toBe(80);
	});

	it('returns after-story with the last card bottom edge when the pointer is below every card', () => {
		const column = makeCell('a::t::e::r', [domRect(10, 20, 180, 40), domRect(10, 80, 180, 40)]);
		const container = mountCells(column);
		const slot = computeStorySlot(container, 100, 500);
		expect(slot?.boundary).toBe(2);
		expect(slot?.kind).toBe('after-story');
		expect(slot?.rect.top).toBe(120);
	});

	it('treats an empty cell as a before-story boundary at the column top', () => {
		const column = makeCell('a::t::e::r', []);
		const container = mountCells(column);
		const slot = computeStorySlot(container, 100, 100);
		expect(slot).not.toBeNull();
		expect(slot?.boundary).toBe(0);
		expect(slot?.kind).toBe('before-story');
		expect(slot?.rect.top).toBe(0);
	});

	it('returns null when the pointer is outside every cell', () => {
		const column = makeCell('a::t::e::r', [domRect(10, 20, 180, 40)]);
		const container = mountCells(column);
		// Pointer is far to the right of the 200px-wide column.
		expect(computeStorySlot(container, 500, 30)).toBeNull();
	});

	it('skips cells without a data-usm-cell-key and picks the next cell', () => {
		const noKey = makeCell('', [domRect(10, 20, 180, 40)]);
		noKey.removeAttribute('data-usm-cell-key');
		const keyed = makeCell('a::t::e::r', [domRect(10, 20, 180, 40)]);
		const container = mountCells(noKey, keyed);
		// Both columns report the same rect, so the second (keyed) wins.
		const slot = computeStorySlot(container, 100, 25);
		expect(slot?.cellKey).toBe('a::t::e::r');
	});

	it('picks the cell under the pointer when several cells are present', () => {
		const colA = document.createElement('section');
		colA.className = 'usm-epic-column';
		colA.setAttribute('data-usm-cell-key', 'a::t::e1::r');
		rects.set(colA, domRect(0, 0, 200, 600));
		const colB = document.createElement('section');
		colB.className = 'usm-epic-column';
		colB.setAttribute('data-usm-cell-key', 'a::t::e2::r');
		rects.set(colB, domRect(210, 0, 200, 600));

		const container = mountCells(colA, colB);
		const slot = computeStorySlot(container, 300, 30);
		expect(slot?.cellKey).toBe('a::t::e2::r');
	});
});
