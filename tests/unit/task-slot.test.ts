/**
 * Task-slot computation tests (T014).
 *
 * `computeTaskSlot` turns a drop position (pointer x/y) over the task
 * header cells into the insertion boundary. jsdom has no layout, so
 * `getBoundingClientRect` is mocked per element.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeTaskSlot, type TaskInfo } from '../../src/ui/board-renderer';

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

function mountTaskCells(rectsFor: DOMRect[]): HTMLElement {
	const container = document.createElement('div');
	for (let i = 0; i < rectsFor.length; i += 1) {
		const cell = document.createElement('div');
		cell.className = 'usm-header-cell--task';
		container.appendChild(cell);
		rects.set(cell, rectsFor[i]!);
	}
	document.body.appendChild(container);
	return container;
}

function tasks(n: number): TaskInfo[] {
	return Array.from({ length: n }, (_, i) => ({
		activityKey: 'a',
		taskKey: `t${i}`,
	}));
}

describe('computeTaskSlot (T014)', () => {
	it('returns before-task at the cell left edge for the left half', () => {
		const container = mountTaskCells([domRect(0, 0, 200, 40)]);
		const slot = computeTaskSlot(container, 50, 20, tasks(1));
		expect(slot).not.toBeNull();
		expect(slot?.kind).toBe('before-task');
		expect(slot?.boundary).toBe(0);
		expect(slot?.rect.left).toBe(0);
		expect(slot?.orientation).toBe('vertical');
		expect(slot?.edge).toBe('left');
	});

	it('returns after-task at the cell right edge for the right half', () => {
		const container = mountTaskCells([domRect(0, 0, 200, 40)]);
		const slot = computeTaskSlot(container, 150, 20, tasks(1));
		expect(slot?.kind).toBe('after-task');
		expect(slot?.boundary).toBe(1);
		expect(slot?.rect.left).toBe(200);
		expect(slot?.edge).toBe('right');
	});

	it('picks the boundary for the cell under the pointer across cells', () => {
		const container = mountTaskCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
			domRect(400, 0, 200, 40),
		]);
		// Pointer in cell 2 (400..600), right half → boundary 3 (after last).
		const slot = computeTaskSlot(container, 550, 20, tasks(3));
		expect(slot?.boundary).toBe(3);
		expect(slot?.targetTaskKey).toBe('t2');
	});

	it('returns before-task at the left edge when hovering the left cell boundary', () => {
		const container = mountTaskCells([
			domRect(0, 0, 200, 40),
			domRect(200, 0, 200, 40),
		]);
		// Pointer in cell 1 (200..400), left half → boundary 1.
		const slot = computeTaskSlot(container, 250, 20, tasks(2));
		expect(slot?.boundary).toBe(1);
		expect(slot?.kind).toBe('before-task');
		expect(slot?.rect.left).toBe(200);
	});

	it('returns null when the pointer is over no task cell', () => {
		const container = mountTaskCells([domRect(0, 0, 200, 40)]);
		expect(computeTaskSlot(container, 500, 500, tasks(1))).toBeNull();
	});

	it('returns null when the pointer is over the task row but below it', () => {
		const container = mountTaskCells([domRect(0, 0, 200, 40)]);
		expect(computeTaskSlot(container, 100, 100, tasks(1))).toBeNull();
	});

	it('passes the target activity/task keys through the slot', () => {
		const container = mountTaskCells([domRect(0, 0, 200, 40)]);
		const slot = computeTaskSlot(container, 100, 10, tasks(1));
		expect(slot?.targetActivityKey).toBe('a');
		expect(slot?.targetTaskKey).toBe('t0');
	});
});
