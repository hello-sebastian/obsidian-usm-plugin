/**
 * Release-slot computation tests (T016).
 *
 * `computeReleaseSlot` turns a drop position (pointer x/y) over the release
 * sections into the insertion boundary. jsdom has no layout, so
 * `getBoundingClientRect` is mocked per element. Each section carries a
 * `data-usm-release-index` attribute recording its position in the
 * non-UNASSIGNED display order (UNASSIGNED sections carry none and are
 * skipped).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeReleaseSlot } from '../../src/ui/board-renderer';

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
	};
}

const rects = new Map<Element, DOMRect>();
beforeEach(() => {
	rects.clear();
	vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
		return rects.get(this) ?? domRect(0, 0, 0, 0);
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

function mountReleaseSections(rectsFor: DOMRect[]): HTMLElement {
	const container = document.createElement('div');
	for (let i = 0; i < rectsFor.length; i += 1) {
		const section = document.createElement('section');
		section.className = 'usm-release';
		section.setAttribute('data-usm-release-index', String(i));
		container.appendChild(section);
		rects.set(section, rectsFor[i]!);
	}
	document.body.appendChild(container);
	return container;
}

describe('computeReleaseSlot (T016)', () => {
	it('returns a horizontal top-edge line for the top half of a section', () => {
		const container = mountReleaseSections([domRect(0, 0, 600, 40)]);
		const slot = computeReleaseSlot(container, 100, 5);
		expect(slot).not.toBeNull();
		expect(slot?.kind).toBe('between-releases');
		expect(slot?.orientation).toBe('horizontal');
		expect(slot?.edge).toBe('top');
		expect(slot?.boundary).toBe(0);
		expect(slot?.rect.top).toBe(0);
		expect(slot?.rect.bottom).toBe(0);
	});

	it('returns a horizontal bottom-edge line for the bottom half of a section', () => {
		const container = mountReleaseSections([domRect(0, 0, 600, 40)]);
		const slot = computeReleaseSlot(container, 100, 35);
		expect(slot?.kind).toBe('between-releases');
		expect(slot?.edge).toBe('bottom');
		expect(slot?.boundary).toBe(1);
		expect(slot?.rect.top).toBe(40);
	});

	it('picks the boundary for the section under the pointer across sections', () => {
		const container = mountReleaseSections([
			domRect(0, 0, 600, 40),
			domRect(0, 40, 600, 40),
			domRect(0, 80, 600, 40),
		]);
		// Pointer in section 2 (80..120), bottom half → boundary 3 (after last).
		const slot = computeReleaseSlot(container, 300, 110);
		expect(slot?.boundary).toBe(3);
		expect(slot?.edge).toBe('bottom');
	});

	it('picks a before-boundary for the top half of a later section', () => {
		const container = mountReleaseSections([
			domRect(0, 0, 600, 40),
			domRect(0, 40, 600, 40),
			domRect(0, 80, 600, 40),
		]);
		// Pointer in section 1 (40..80), top half → boundary 1.
		const slot = computeReleaseSlot(container, 300, 50);
		expect(slot?.boundary).toBe(1);
		expect(slot?.edge).toBe('top');
	});

	it('maps every point of a non-last section to the single gap above it', () => {
		const container = mountReleaseSections([
			domRect(0, 0, 600, 100),
			domRect(0, 100, 600, 100),
			domRect(0, 200, 600, 100),
		]);
		// Bottom half of section 1 — same slot as the top half: boundary 1
		// (the gap above section 1), not a second slot at the bottom edge.
		const slot = computeReleaseSlot(container, 300, 170);
		expect(slot?.boundary).toBe(1);
		expect(slot?.edge).toBe('top');
		expect(slot?.rect.top).toBe(100);
	});

	it('skips sections without a release index (UNASSIGNED pseudo-row)', () => {
		const container = document.createElement('div');
		const unassigned = document.createElement('section');
		unassigned.className = 'usm-release';
		container.appendChild(unassigned);
		rects.set(unassigned, domRect(0, 0, 600, 40));
		document.body.appendChild(container);
		expect(computeReleaseSlot(container, 100, 20)).toBeNull();
	});

	it('returns null when the pointer is over no release section', () => {
		const container = mountReleaseSections([domRect(0, 0, 600, 40)]);
		expect(computeReleaseSlot(container, 500, 500)).toBeNull();
		expect(computeReleaseSlot(container, 700, 20)).toBeNull();
	});
});
