/**
 * Activity-slot computation tests (T015).
 *
 * `computeActivitySlot` turns a drop position (pointer x/y) over the activity
 * header cells into the insertion boundary. jsdom has no layout, so
 * `getBoundingClientRect` is mocked per element.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeActivitySlot, type ActivityInfo } from '../../src/ui/board-renderer';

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
beforeEach(() => {
	rects.clear();
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return (rects.get(this) ?? domRect(0, 0, 0, 0)) as DOMRect;
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

function mountActivityCells(rectsFor: DOMRect[]): HTMLElement {
	const container = document.createElement('div');
	for (let i = 0; i < rectsFor.length; i += 1) {
		const cell = document.createElement('div');
		cell.className = 'usm-header-cell--activity';
		container.appendChild(cell);
		rects.set(cell, rectsFor[i]!);
	}
	document.body.appendChild(container);
	return container;
}

function activities(n: number): ActivityInfo[] {
	return Array.from({ length: n }, (_, i) => ({
		activityKey: `a${i}`,
	}));
}

describe('computeActivitySlot (T015)', () => {
	it('returns before-activity at the cell left edge for the left half', () => {
		const container = mountActivityCells([domRect(0, 0, 200, 40)]);
		const slot = computeActivitySlot(container, 50, 20, activities(1));
		expect(slot).not.toBeNull();
		expect(slot?.kind).toBe('before-activity');
		expect(slot?.boundary).toBe(0);
		expect(slot?.rect.left).toBe(0);
		expect(slot?.orientation).toBe('vertical');
		expect(slot?.edge).toBe('left');
	});

	it('returns after-activity at the cell right edge for the right half', () => {
		const container = mountActivityCells([domRect(0, 0, 200, 40)]);
		const slot = computeActivitySlot(container, 150, 20, activities(1));
		expect(slot?.kind).toBe('after-activity');
		expect(slot?.boundary).toBe(1);
		expect(slot?.rect.left).toBe(200);
		expect(slot?.edge).toBe('right');
	});

	it('picks the boundary for the cell under the pointer across cells', () => {
		const container = mountActivityCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
			domRect(400, 0, 200, 40),
		]);
		// Pointer in cell 2 (400..600), right half → boundary 3 (after last).
		const slot = computeActivitySlot(container, 550, 20, activities(3));
		expect(slot?.boundary).toBe(3);
		expect(slot?.targetActivityKey).toBe('a2');
	});

	it('returns before-activity at the left edge when hovering the left cell boundary', () => {
		const container = mountActivityCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
		]);
		// Pointer in cell 1 (200..400), left half → boundary 1.
		const slot = computeActivitySlot(container, 250, 20, activities(2));
		expect(slot?.boundary).toBe(1);
		expect(slot?.kind).toBe('before-activity');
		expect(slot?.rect.left).toBe(200);
	});

	it('returns null when the pointer is over no activity cell', () => {
		const container = mountActivityCells([domRect(0, 0, 200, 40)]);
		expect(computeActivitySlot(container, 500, 500, activities(1))).toBeNull();
	});

	it('returns null when the pointer is over the activity row but below it', () => {
		const container = mountActivityCells([domRect(0, 0, 200, 40)]);
		expect(computeActivitySlot(container, 100, 100, activities(1))).toBeNull();
	});

	it('passes the target activity key through the slot', () => {
		const container = mountActivityCells([domRect(0, 0, 200, 40)]);
		const slot = computeActivitySlot(container, 100, 10, activities(1));
		expect(slot?.targetActivityKey).toBe('a0');
	});
});
