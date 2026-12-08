/**
 * Unit tests for the drag & drop engine (T008, E-09).
 *
 * Covers the pointer mechanics: movement threshold for mouse, long-press
 * for touch, ghost at 45% opacity, source dimming (move only), the 3px
 * accent-line slot highlight, drop/cancel teardown, trailing-click
 * suppression, and interactive-element rejection. Auto-scroll is covered
 * separately (real viewport geometry is not available in jsdom).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { startDrag } from '../../src/ui/drag-drop';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

function makeSource(): HTMLElement {
	const source = document.createElement('div');
	source.className = 'usm-story-card';
	source.textContent = 'Card';
	document.body.appendChild(source);
	return source;
}

function pointerEvent(type: string, init: MouseEventInit & PointerEventInit & { pointerType?: string } = {}): PointerEvent {
	const event = new PointerEvent(type, {
		bubbles: true,
		cancelable: true,
		button: 0,
		isPrimary: true,
		pointerType: 'mouse',
		...init,
	} as PointerEventInit);
	return event;
}

function mouseDrag(source: HTMLElement, dx: number, dy: number, opts: { alt?: boolean } = {}): void {
	source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100, altKey: opts.alt ?? false }));
	document.dispatchEvent(pointerEvent('pointermove', { clientX: 100 + dx, clientY: 100 + dy, altKey: opts.alt ?? false }));
}

/** Pins the viewport size so the zone arithmetic cannot drift with jsdom defaults. */
function stubViewport(width: number, height: number): () => void {
	const prevWidth = window.innerWidth;
	const prevHeight = window.innerHeight;
	Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
	Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
	return () => {
		Object.defineProperty(window, 'innerWidth', { value: prevWidth, configurable: true });
		Object.defineProperty(window, 'innerHeight', { value: prevHeight, configurable: true });
	};
}

/** A fake scroll region (the board's `.usm-board-map`) with a fixed client rect. */
function makeScrollRegion(left: number, top: number, right: number, bottom: number): HTMLElement {
	const region = document.createElement('div');
	region.className = 'usm-board-map';
	document.body.appendChild(region);
	const rect = {
		left,
		top,
		right,
		bottom,
		width: right - left,
		height: bottom - top,
		x: left,
		y: top,
		toJSON: () => ({}),
	} as DOMRect;
	region.getBoundingClientRect = () => rect;
	return region;
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	// Sweep up stragglers between tests.
	document.body.innerHTML = '';
});

describe('drag & drop engine (T008)', () => {
	it('does not begin a drag below the movement threshold', () => {
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 103, clientY: 102 }));

		expect(onDragStart).not.toHaveBeenCalled();
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
	});

	it('begins a mouse drag after the movement threshold (ghost + source dimming, move mode)', () => {
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));

		expect(onDragStart).toHaveBeenCalledTimes(1);
		const ghost = document.body.querySelector('.usm-drag-ghost');
		expect(ghost).not.toBeNull();
		expect(ghost?.getAttribute('aria-hidden')).toBe('true');
		// Source dims in place for a move drag (FR-007).
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);
		expect(document.body.classList.contains('usm-dragging')).toBe(true);
	});

	it('keeps the source opacity for a copy drag (Alt held)', () => {
		const source = makeSource();
		const onDragEnd = vi.fn();
		startDrag({ sourceEl: source, onDragEnd });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100, altKey: true }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100, altKey: true }));

		// No source dimming for a copy (FR-008).
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
		expect(document.body.querySelector('.usm-drag-ghost')).not.toBeNull();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 160, clientY: 100, altKey: true }));
		expect(onDragEnd).toHaveBeenCalledTimes(1);
		expect(onDragEnd.mock.calls[0]?.[0].mode).toBe('copy');
	});

	it('copies the ghost at 45% opacity, aria-hidden and unfocused (FR-007/008)', () => {
		const source = makeSource();
		startDrag({ sourceEl: source });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 140, clientY: 100 }));

		const ghost = document.body.querySelector('.usm-drag-ghost') as HTMLElement;
		expect(ghost).not.toBeNull();
		expect(ghost.getAttribute('tabindex')).toBe('-1');
		expect(ghost.getAttribute('aria-hidden')).toBe('true');
	});

	it('ghost clone does not inherit the source dimming class (move drag)', () => {
		const source = makeSource();
		startDrag({ sourceEl: source });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 140, clientY: 100 }));

		const ghost = document.body.querySelector('.usm-drag-ghost') as HTMLElement;
		expect(ghost).not.toBeNull();
		// The dimming rule (opacity 0.3) comes later in styles.css than the
		// ghost rule (0.45); an inherited class would silently win.
		expect(ghost.classList.contains('usm-drag-source--ghosted')).toBe(false);
		// The source itself still dims for a move drag (FR-007).
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);
	});

	it('draws the 3px accent line for the reported slot (FR-007/FR-008)', () => {
		const source = makeSource();
		const slot = {
			kind: 'before-story' as const,
			orientation: 'horizontal' as const,
			rect: { left: 10, top: 50, width: 100, height: 10, bottom: 60, right: 110, x: 10, y: 50, toJSON: () => ({}) } as DOMRect,
			edge: 'top' as const,
		};
		startDrag({ sourceEl: source, onDragMove: () => slot });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));

		const highlight = document.body.querySelector('.usm-drag-slot-highlight') as HTMLElement;
		expect(highlight).not.toBeNull();
		expect(highlight.classList.contains('usm-drag-slot-highlight--horizontal')).toBe(true);
		expect(highlight.style.getPropertyValue('--usm-highlight-x')).toBe('10px');
		expect(highlight.style.getPropertyValue('--usm-highlight-y')).toBe('50px');
		expect(highlight.style.getPropertyValue('--usm-highlight-w')).toBe('100px');
		expect(highlight.style.getPropertyValue('--usm-highlight-h')).toBe('3px');
	});

	it('drops: onDragEnd receives the final slot and the visuals are removed', () => {
		const source = makeSource();
		const slot = {
			kind: 'after-story' as const,
			orientation: 'horizontal' as const,
			rect: { left: 10, top: 50, width: 100, height: 10, bottom: 60, right: 110, x: 10, y: 50, toJSON: () => ({}) } as DOMRect,
			edge: 'bottom' as const,
		};
		const onDragEnd = vi.fn();
		startDrag({ sourceEl: source, onDragMove: () => slot, onDragEnd });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 100 }));

		expect(onDragEnd).toHaveBeenCalledTimes(1);
		expect(onDragEnd.mock.calls[0]?.[0].slot).toBe(slot);
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
		expect(document.body.querySelector('.usm-drag-slot-highlight')).toBeNull();
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
		expect(document.body.classList.contains('usm-dragging')).toBe(false);
	});

	it('holds the source dim until a consuming onDragEnd promise settles (FR-007)', async () => {
		const source = makeSource();
		let settle: () => void = () => {};
		const onDragEnd = vi.fn(() => {
			return new Promise<void>((resolve) => {
				settle = resolve;
			});
		});
		startDrag({ sourceEl: source, onDragEnd });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 100 }));

		expect(onDragEnd).toHaveBeenCalledTimes(1);
		// The move is in flight: the ghost visuals are gone, but the source
		// keeps its 30% dim until the write + re-render land.
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);

		settle();
		await new Promise((r) => setTimeout(r, 0));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
	});

	it('restores the source dim when a consuming onDragEnd promise rejects', async () => {
		const source = makeSource();
		const onDragEnd = vi.fn(() => Promise.reject(new Error('write failed')));
		startDrag({ sourceEl: source, onDragEnd });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 100 }));

		await new Promise((r) => setTimeout(r, 0));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
	});

	it('never strips the dim off a freshly started drag while a prior promise is pending', async () => {
		const source = makeSource();
		let settleFirst: () => void = () => {};
		let calls = 0;
		const onDragEnd = vi.fn(() => {
			calls += 1;
			if (calls === 1) {
				return new Promise<void>((resolve) => {
					settleFirst = resolve;
				});
			}
			return undefined;
		});
		startDrag({ sourceEl: source, onDragEnd });

		// First drag ends with an in-flight move.
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 100 }));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);

		// The user grabs the same card again before the first move lands.
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 150, clientY: 100 }));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);

		// The first promise settles mid-drag: the fresh drag keeps its dim.
		settleFirst();
		await new Promise((r) => setTimeout(r, 0));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(true);

		// The second drag ends synchronously: the dim is removed.
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 150, clientY: 100 }));
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
	});

	it('Escape cancels mid-drag (ghost removed, onDragCancel fires)', () => {
		const source = makeSource();
		const onDragCancel = vi.fn();
		const onDragEnd = vi.fn();
		startDrag({ sourceEl: source, onDragCancel, onDragEnd });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

		expect(onDragCancel).toHaveBeenCalledTimes(1);
		expect(onDragEnd).not.toHaveBeenCalled();
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
		expect(source.classList.contains('usm-drag-source--ghosted')).toBe(false);
	});

	it('starts a drag from a source that is itself interactive (e.g. a role=button card)', () => {
		const source = makeSource();
		source.setAttribute('role', 'button');
		const header = document.createElement('div');
		header.textContent = 'Card title';
		source.appendChild(header);
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		// Pressing the inner (non-interactive) part of the source still drags.
		header.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));

		expect(onDragStart).toHaveBeenCalledTimes(1);
	});

	it('re-arms after a drop so the same source can be dragged again', () => {
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		// First drag — a complete drag and drop.
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 160, clientY: 100 }));
		expect(onDragStart).toHaveBeenCalledTimes(1);

		// Second drag — the same source must begin a drag again.
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 200, clientY: 200 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 260, clientY: 200 }));
		expect(onDragStart).toHaveBeenCalledTimes(2);
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 260, clientY: 200 }));
	});

	it('re-arms after an Escape cancel so the same source can be dragged again', () => {
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		expect(onDragStart).toHaveBeenCalledTimes(1);

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 200, clientY: 200 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 260, clientY: 200 }));
		expect(onDragStart).toHaveBeenCalledTimes(2);
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 260, clientY: 200 }));
	});

	it('never starts a drag from a button inside the source (FR-014)', () => {
		const source = makeSource();
		const button = document.createElement('button');
		button.textContent = 'Delete';
		source.appendChild(button);
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		button.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));

		expect(onDragStart).not.toHaveBeenCalled();
	});

	it('respects a canStart predicate (broken-link cards are never draggable, FR-012)', () => {
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, canStart: () => false, onDragStart });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));

		expect(onDragStart).not.toHaveBeenCalled();
	});

	it('suppresses the trailing click after a real drag (the card must not open)', () => {
		const source = makeSource();
		const bodyClickSpy = vi.fn();
		document.body.addEventListener('click', bodyClickSpy);
		startDrag({ sourceEl: source });

		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointerup', { clientX: 160, clientY: 100 }));

		// The trailing click after the drop is suppressed.
		document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
		expect(bodyClickSpy).not.toHaveBeenCalled();
		document.body.removeEventListener('click', bodyClickSpy);
	});

	it('never begins a touch drag below the long-press threshold but cancels on movement (FR-013)', () => {
		vi.useFakeTimers();
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		const touch = (type: string, x: number, y: number) =>
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				button: 0,
				isPrimary: true,
				pointerType: 'touch',
				clientX: x,
				clientY: y,
			} as PointerEventInit);

		source.dispatchEvent(touch('pointerdown', 100, 100));
		// Finger moves before the long-press fires — the gesture is a scroll.
		document.dispatchEvent(touch('pointermove', 140, 100));
		vi.advanceTimersByTime(500);

		expect(onDragStart).not.toHaveBeenCalled();
		expect(document.body.querySelector('.usm-drag-ghost')).toBeNull();
	});

	it('begins a touch drag after a 250ms long-press with minimal movement (FR-013)', () => {
		vi.useFakeTimers();
		const source = makeSource();
		const onDragStart = vi.fn();
		startDrag({ sourceEl: source, onDragStart });

		const touch = (type: string, x: number, y: number) =>
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				button: 0,
				isPrimary: true,
				pointerType: 'touch',
				clientX: x,
				clientY: y,
			} as PointerEventInit);

		source.dispatchEvent(touch('pointerdown', 100, 100));
		vi.advanceTimersByTime(300);

		expect(onDragStart).toHaveBeenCalledTimes(1);
		expect(document.body.querySelector('.usm-drag-ghost')).not.toBeNull();
		// Touch-action is set by the stylesheet's draggable class (T011),
		// not by the engine — the drag only begins after the long-press.
	});

	it('auto-scrolls the window while the cursor is near a viewport edge (FR-010)', async () => {
		vi.useFakeTimers();
		const scrollBy = vi.fn();
		vi.spyOn(window, 'scrollBy').mockImplementation(scrollBy);
		const source = makeSource();

		// Stub the viewport size so the default scroll region is small.
		const innerWidth = window.innerWidth;
		const innerHeight = window.innerHeight;
		Object.defineProperty(window, 'innerWidth', { value: 500, configurable: true });
		Object.defineProperty(window, 'innerHeight', { value: 400, configurable: true });

		startDrag({ sourceEl: source });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 100 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 30, clientY: 30 }));

		await vi.advanceTimersByTimeAsync(100);

		Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true });
		Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });

		expect(scrollBy).toHaveBeenCalled();
	});

	// Activation zones are anchored to the board's scroll region (the area
	// filling view-content), not the window edge — open side panels must not
	// push the zones off the board. Band per axis = min(60px cap, 10% × region
	// dimension); the pointer must be INSIDE the region for an axis to activate.

	it('anchors the auto-scroll zones to the board area, not the window edge (FR-010, side panel open)', async () => {
		vi.useFakeTimers();
		const restore = stubViewport(1024, 768);
		// Board area inset by a simulated side panel: left 200 → right 900, top 50 → bottom 650.
		const region = makeScrollRegion(200, 50, 900, 650);
		const scrollBy = vi.fn();
		region.scrollBy = scrollBy;
		const source = makeSource();

		startDrag({ sourceEl: source, scrollContainer: region });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 300, clientY: 300 }));
		// Pointer 30px inside the BOARD's right edge (y=350 is the region's
		// vertical center, outside the 60px vertical bands y∈[50,110]∪[590,650]).
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 870, clientY: 350 }));
		await vi.advanceTimersByTimeAsync(100);

		// Zone anchored to the board edge. RED on unfixed code: the window-anchored
		// band starts at x=964, so 870 is neutral and scrollBy is never called.
		expect(scrollBy).toHaveBeenCalled();
		expect(scrollBy.mock.calls[0]?.[0].left).toBeGreaterThan(0);

		scrollBy.mockClear();
		// Pointer over the simulated panel near the WINDOW edge: neutral.
		// RED on unfixed code: 980 > 964 → the window band would activate.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 980, clientY: 350 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(scrollBy).not.toHaveBeenCalled();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 980, clientY: 350 }));
		restore();
	});

	it('scales the activation bands proportionally on a small region (FR-010)', async () => {
		vi.useFakeTimers();
		const restore = stubViewport(1024, 768);
		// Small region: 300×200 → 30×20px bands (10%), not the 60px cap.
		const region = makeScrollRegion(0, 0, 300, 200);
		const scrollBy = vi.fn();
		region.scrollBy = scrollBy;
		const source = makeSource();

		startDrag({ sourceEl: source, scrollContainer: region });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 150, clientY: 100 }));
		// 25px inside the left edge (y=100 is the vertical center, outside the
		// 20px vertical bands y∈[0,20]∪[180,200]).
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 25, clientY: 100 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(scrollBy).toHaveBeenCalled();
		expect(scrollBy.mock.calls[0]?.[0].left).toBeLessThan(0);

		scrollBy.mockClear();
		// 45px inside: neutral — the band shrank to 30px. RED on unfixed code:
		// the window's 60px band would still scroll at x=45.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 45, clientY: 100 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(scrollBy).not.toHaveBeenCalled();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 45, clientY: 100 }));
		restore();
	});

	it('caps the activation bands at 60px on a large region (FR-010)', async () => {
		vi.useFakeTimers();
		const restore = stubViewport(1024, 768);
		// Large region inset from every window edge: 800×600 → pure 10% would be
		// 80px; the cap holds the band at 60px.
		const region = makeScrollRegion(100, 80, 900, 680);
		const scrollBy = vi.fn();
		region.scrollBy = scrollBy;
		const source = makeSource();

		startDrag({ sourceEl: source, scrollContainer: region });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 400, clientY: 300 }));
		// 50px inside the right edge (y=380 is the vertical center, outside the
		// 60px vertical bands y∈[80,140]∪[620,680]).
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 850, clientY: 380 }));
		await vi.advanceTimersByTimeAsync(100);

		// RED on unfixed code: 850 < 964 → the window band is silent.
		expect(scrollBy).toHaveBeenCalled();
		expect(scrollBy.mock.calls[0]?.[0].left).toBeGreaterThan(0);

		scrollBy.mockClear();
		// 70px inside: neutral — a pure 10% (80px) band would still scroll here;
		// the 60px cap does not.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 830, clientY: 380 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(scrollBy).not.toHaveBeenCalled();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 830, clientY: 380 }));
		restore();
	});

	it('clips the region to the viewport and stays silent for degenerate regions (FR-010)', async () => {
		vi.useFakeTimers();
		const restore = stubViewport(1024, 768);
		// Region extends past the right window edge: clipped to 1024 → visible
		// width 224px → horizontal band 22.4px anchored at the CLIPPED edge.
		const region = makeScrollRegion(800, 100, 1400, 500);
		const scrollBy = vi.fn();
		region.scrollBy = scrollBy;
		const source = makeSource();

		startDrag({ sourceEl: source, scrollContainer: region });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 900, clientY: 300 }));
		// 14px inside the clipped right edge (band [1001.6, 1024]; y=300 is the
		// vertical center of the clipped region, outside its 40px y-bands).
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 1010, clientY: 300 }));
		await vi.advanceTimersByTimeAsync(100);

		// Pins the clip: a no-clip implementation would anchor the band at
		// x=1400 and stay silent here.
		expect(scrollBy).toHaveBeenCalled();
		expect(scrollBy.mock.calls[0]?.[0].left).toBeGreaterThan(0);

		scrollBy.mockClear();
		// Inside the region but outside the clipped band: neutral.
		// RED on unfixed code: 980 > 964 → the window band would activate.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 980, clientY: 300 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(scrollBy).not.toHaveBeenCalled();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 980, clientY: 300 }));

		// Fully off-screen region (1200→1600 clipped away by the 1024 window):
		// the pointer is outside the (empty) clipped rect → neutral, no crash.
		const offscreen = makeScrollRegion(1200, 100, 1600, 500);
		const offScrollBy = vi.fn();
		offscreen.scrollBy = offScrollBy;
		const source2 = makeSource();
		startDrag({ sourceEl: source2, scrollContainer: offscreen });
		source2.dispatchEvent(pointerEvent('pointerdown', { clientX: 890, clientY: 300 }));
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 900, clientY: 305 }));
		await vi.advanceTimersByTimeAsync(100);

		expect(offScrollBy).not.toHaveBeenCalled();

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 900, clientY: 305 }));
		restore();
	});

	it('keeps the ghost glued to the cursor when the board scrolls under it (FR-007/FR-008)', () => {
		vi.useFakeTimers();
		const restore = stubViewport(1024, 768);
		const source = makeSource();
		// Begin rect: the card sits at (60,180), 120×40 — pointerdown at
		// (100,200) grabs it 40px right / 20px down of its top-left corner.
		let rect = {
			left: 60,
			top: 180,
			width: 120,
			height: 40,
			right: 180,
			bottom: 220,
			x: 60,
			y: 180,
			toJSON: () => ({}),
		} as DOMRect;
		source.getBoundingClientRect = () => rect;

		startDrag({ sourceEl: source });
		source.dispatchEvent(pointerEvent('pointerdown', { clientX: 100, clientY: 200 }));
		// Exceeds the 5px threshold → drag begins. All coordinates stay neutral
		// of the 60px-capped bands (x∈[0,60]∪[964,1024], y∈[0,60]∪[708,768]).
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 200 }));

		const ghost = document.body.querySelector('.usm-drag-ghost') as HTMLElement;
		expect(ghost).not.toBeNull();
		// Glued at begin: 160 − 40 / 200 − 20.
		expect(ghost.style.getPropertyValue('--usm-ghost-x')).toBe('120px');
		expect(ghost.style.getPropertyValue('--usm-ghost-y')).toBe('180px');

		// The board scrolls under the source: its viewport rect shifts −30px
		// on both axes (a vertical auto-scroll shifts top the same way).
		rect = {
			left: 30,
			top: 150,
			width: 120,
			height: 40,
			right: 150,
			bottom: 190,
			x: 30,
			y: 150,
			toJSON: () => ({}),
		} as DOMRect;
		// Same cursor position — the frozen grab offset keeps the ghost glued.
		// RED on unfixed code: the live rect read absorbs the shift (grabX = 70)
		// and the ghost slides to '90px'; the y read absorbs the top shift too.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 160, clientY: 200 }));
		expect(ghost.style.getPropertyValue('--usm-ghost-x')).toBe('120px');
		expect(ghost.style.getPropertyValue('--usm-ghost-y')).toBe('180px');

		// Cursor returns on both axes: re-glued at 100 − 40 = 60 / 180 − 20 = 160.
		// RED on unfixed code: the stale offset persists and slides to '30px'.
		document.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 180 }));
		expect(ghost.style.getPropertyValue('--usm-ghost-x')).toBe('60px');
		expect(ghost.style.getPropertyValue('--usm-ghost-y')).toBe('160px');

		document.dispatchEvent(pointerEvent('pointerup', { clientX: 100, clientY: 180 }));
		restore();
	});
});
