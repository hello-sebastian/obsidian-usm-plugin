/**
 * Epic-slot computation tests (T013).
 *
 * `computeEpicSlot` turns a drop position (pointer x/y) over the leaf epic
 * header columns into the insertion boundary. jsdom has no layout, so
 * `getBoundingClientRect` is mocked per element.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeEpicSlot, type EpicColumnInfo } from '../../src/ui/board-renderer';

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

const COLUMN_INFO: EpicColumnInfo = { activityKey: 'a', taskKey: 't', epicKey: 'e' };

function mountEpicCells(rectsFor: DOMRect[]): HTMLElement {
	const container = document.createElement('div');
	for (let i = 0; i < rectsFor.length; i += 1) {
		const cell = document.createElement('div');
		cell.className = 'usm-header-cell--epic';
		container.appendChild(cell);
		rects.set(cell, rectsFor[i]!);
	}
	document.body.appendChild(container);
	return container;
}

function columns(n: number): EpicColumnInfo[] {
	return Array.from({ length: n }, (_, i) => ({
		activityKey: 'a',
		taskKey: 't',
		epicKey: `e${i}`,
	}));
}

describe('computeEpicSlot (T013)', () => {
	it('returns before-epic at the column left edge for the left half', () => {
		const container = mountEpicCells([domRect(0, 0, 200, 40)]);
		const slot = computeEpicSlot(container, 50, 20, columns(1));
		expect(slot).not.toBeNull();
		expect(slot?.kind).toBe('before-epic');
		expect(slot?.boundary).toBe(0);
		expect(slot?.rect.left).toBe(0);
		expect(slot?.orientation).toBe('vertical');
		expect(slot?.edge).toBe('left');
	});

	it('returns after-epic at the column right edge for the right half', () => {
		const container = mountEpicCells([domRect(0, 0, 200, 40)]);
		const slot = computeEpicSlot(container, 150, 20, columns(1));
		expect(slot?.kind).toBe('after-epic');
		expect(slot?.boundary).toBe(1);
		expect(slot?.rect.left).toBe(200);
		expect(slot?.edge).toBe('right');
	});

	it('picks the boundary for the column under the pointer across columns', () => {
		const container = mountEpicCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
			domRect(400, 0, 200, 40),
		]);
		// Pointer in column 2 (400..600), right half → boundary 3 (before none — after last).
		const slot = computeEpicSlot(container, 550, 20, columns(3));
		expect(slot?.boundary).toBe(3);
		expect(slot?.targetColumn.epicKey).toBe('e2');
	});

	it('returns before-epic at the left edge when hovering the left column boundary', () => {
		const container = mountEpicCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
		]);
		// Pointer in column 1 (200..400), left half → boundary 1.
		const slot = computeEpicSlot(container, 250, 20, columns(2));
		expect(slot?.boundary).toBe(1);
		expect(slot?.kind).toBe('before-epic');
		expect(slot?.rect.left).toBe(200);
	});

	it('returns null when the pointer is over no epic column', () => {
		const container = mountEpicCells([domRect(0, 0, 200, 40)]);
		expect(computeEpicSlot(container, 500, 500, columns(1))).toBeNull();
	});

	it('returns null when the pointer is over the epic row but below it', () => {
		const container = mountEpicCells([domRect(0, 0, 200, 40)]);
		expect(computeEpicSlot(container, 100, 100, columns(1))).toBeNull();
	});

	it('passes the targetColumn identity through the slot', () => {
		const container = mountEpicCells([domRect(0, 0, 200, 40)]);
		const cols: EpicColumnInfo[] = [COLUMN_INFO];
		const slot = computeEpicSlot(container, 100, 10, cols);
		expect(slot?.targetColumn).toEqual({
			activityKey: 'a',
			taskKey: 't',
			epicKey: 'e',
		});
	});
});
