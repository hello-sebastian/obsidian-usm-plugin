/**
 * Drag & drop engine (T008, data-model.md E-09).
 *
 * The single owner of drag & drop mechanics for the board (FR-001–FR-019):
 * native Pointer Events, ghost copy at 45% opacity, source-element
 * dimming (move mode only — on copy the original keeps its opacity,
 * FR-008), a 3px accent-line drop-slot highlight, edge-proximity
 * auto-scroll, long-press on touch, and Escape/cancel mid-drag.
 *
 * Slot computation and the vault write are NOT the engine's job: the
 * caller provides `onDragMove` (returning the slot to highlight, or
 * null) and performs the write in `onDragEnd`. The engine only manages
 * the pointer, the visuals, and the teardown.
 *
 * Interactive elements inside the dragged object (buttons, links,
 * inputs, role=button/link…) never start a drag (FR-014), and broken
 * story cards are excluded by the caller via `canStart` (FR-012).
 *
 * Callers must wire the stylesheet: draggable source elements need a
 * `touch-action: none` class (the stylesheet's draggable class, e.g.
 * `.usm-draggable`) so long-press touch drags start without native
 * scrolling — the engine deliberately does not set inline styles (the
 * no-inline-styling guard applies). The engine only passes dynamic
 * geometry via --usm-* custom properties; all visual styling lives in
 * styles.css (Constitution Principle VII; T011 defines the classes).
 */

/** Kind of object dragged (E-09). */
export type DragMode = 'move' | 'copy';

/** Slot kind reported by the caller (E-09 highlightedSlot). */
export type SlotHighlightKind =
	| 'before-story'
	| 'after-story'
	| 'before-epic'
	| 'after-epic'
	| 'before-task'
	| 'after-task'
	| 'before-activity'
	| 'after-activity'
	| 'between-releases';

/** The slot to highlight, reported by the caller (E-09). */
export interface SlotHighlight {
	kind: SlotHighlightKind;
	/** Orientation of the accent line ('horizontal' = left-right, 'vertical' = top-bottom). */
	orientation: 'horizontal' | 'vertical';
	/** Viewport-space rect of the target slot. */
	rect: DOMRect;
	/** Edge of the rect where the line is drawn. */
	edge: 'top' | 'bottom' | 'left' | 'right';
}

/** Pointer info passed to the caller during the drag (E-09). */
export interface DragMoveInfo {
	/** Pointer position in viewport coordinates. */
	x: number;
	/** Pointer position in viewport coordinates. */
	y: number;
	/** `'move'` or `'copy'` (Alt/Option, E-09). */
	mode: DragMode;
	/** The slot the caller reports under the cursor (null = none). */
	slot: SlotHighlight | null;
	/** The element the drag started from (the card / header / cell). */
	sourceEl: HTMLElement;
}

export interface DragStartOptions {
	/** The element being dragged (carries the dimming class in move mode). */
	sourceEl: HTMLElement;
	/** Optional factory for the ghost element (defaults to a clone of `sourceEl`). */
	ghostEl?: () => HTMLElement;
	/** Optional scroll container; defaults to the nearest scrollable ancestor, then the window. */
	scrollContainer?: HTMLElement | null;
	/** Return false to disallow the drag (e.g. broken-link story cards). */
	canStart?: (evt: PointerEvent) => boolean;
	/** Called once the drag begins. */
	onDragStart?: () => void;
	/**
	 * Called on each pointer move (and once at drop time). Returns the slot
	 * to highlight, or null. The returned slot is also passed to `onDragEnd`.
	 */
	onDragMove?: (info: DragMoveInfo) => SlotHighlight | null;
	/**
	 * Called on drop with the final info (slot included). Return a promise
	 * when the drop consumes the gesture and performs an async write: the
	 * source keeps its 30% dim (FR-007) until the promise settles.
	 */
	onDragEnd?: (info: DragMoveInfo) => void | Promise<void>;
	/** Called on cancel (Escape / pointercancel). */
	onDragCancel?: () => void;
}

export interface DragSession {
	/** `'move'` or `'copy'` (recorded at drag begin). */
	readonly mode: DragMode;
	/** True while the drag is active. */
	isActive(): boolean;
	/** Cancel mid-drag (Escape path). */
	cancel(): void;
}

/** Movement threshold before a mouse drag begins (px). */
const MOUSE_DRAG_THRESHOLD = 5;
/** Maximum finger movement before the pending long-press drag is cancelled (px). */
const TOUCH_BREAK_PX = 10;
/** Hold duration before a touch drag begins (ms). */
const LONG_PRESS_MS = 250;
/**
 * Maximum auto-scroll activation band (px). The actual per-axis band is
 * `min(AUTO_SCROLL_EDGE, AUTO_SCROLL_EDGE_PCT × region dimension)`: the cap
 * dominates on large regions, while small regions shrink the band
 * proportionally so a neutral central field is preserved at any size.
 */
const AUTO_SCROLL_EDGE = 60;
/** Activation band as a fraction of the scroll region's dimension (per axis). */
const AUTO_SCROLL_EDGE_PCT = 0.1;
/** Auto-scroll speed per animation frame (px). */
const AUTO_SCROLL_SPEED = 14;

/** Interactive elements (nested inside the source) that never start a drag. */
const INTERACTIVE_SELECTOR =
	'button, a, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [contenteditable="true"]';

function findScrollParent(sourceEl: HTMLElement): HTMLElement | Window {
	let el = sourceEl.parentElement;
	while (el !== null) {
		const style = window.getComputedStyle(el);
		if (/(auto|scroll)/.test(style.overflowY) || /(auto|scroll)/.test(style.overflowX)) {
			return el;
		}
		el = el.parentElement;
	}
	return window;
}

/**
 * The scroll region's visible rect, clipped to the viewport. The auto-scroll
 * zones anchor to this rect — for the board, the scroll container filling the
 * view's content area — so open side panels cannot push them off the board.
 * The window fallback derives from `innerWidth`/`innerHeight` (the same source
 * the window-based zones used before), not from a document-element rect.
 */
function scrollBounds(
	container: HTMLElement | Window,
): { left: number; top: number; right: number; bottom: number } {
	if (container instanceof HTMLElement) {
		const rect = container.getBoundingClientRect();
		return {
			left: Math.max(rect.left, 0),
			top: Math.max(rect.top, 0),
			right: Math.min(rect.right, window.innerWidth),
			bottom: Math.min(rect.bottom, window.innerHeight),
		};
	}
	return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/**
 * Auto-scroll direction along one axis: -1 inside the low band, +1 inside the
 * high band, 0 in the neutral field. Strict containment — a position outside
 * `[lo, hi]` (over a side panel, or a region clipped away entirely) is neutral
 * and the band arithmetic never runs on an empty region.
 */
function edgeDirection(pos: number, lo: number, hi: number, band: number): number {
	if (pos < lo || pos > hi || hi - lo <= 0) {
		return 0;
	}
	if (pos < lo + band) {
		return -1;
	}
	if (pos > hi - band) {
		return 1;
	}
	return 0;
}

/**
 * Start a drag session on `sourceEl`. Listeners attach on pointerdown and
 * are removed at the first terminal event; a plain click never starts a
 * drag. The drag begins on mouse after the movement threshold, or on
 * touch after a 250ms long-press (FR-013).
 */
export function startDrag(options: DragStartOptions): DragSession {
	const sourceEl = options.sourceEl;
	const canStart = options.canStart ?? (() => true);
	let mode: DragMode = 'move';
	let phase: 'pending' | 'active' | 'done' = 'pending';
	let isTouch = false;
	let startX = 0;
	let startY = 0;
	let lastX = 0;
	let lastY = 0;
	// Grab offset frozen at drag begin — the ghost glues to the cursor for the
	// whole drag (no live source-rect read: auto-scroll cannot desync it).
	let grabDX = 0;
	let grabDY = 0;
	let longPressTimer: ReturnType<typeof setTimeout> | null = null;
	let ghost: HTMLElement | null = null;
	let highlight: HTMLElement | null = null;
	let dragStarted = false;
	let rafId: number | null = null;
	let lastSlot: SlotHighlight | null = null;

	const applyGhost = (rect: DOMRect): void => {
		// Capture the grab offset once, from the begin rect — syncGhost reuses it
		// frozen for the whole drag (see the grabDX/grabDY declaration).
		grabDX = startX - rect.left;
		grabDY = startY - rect.top;
		ghost =
			options.ghostEl !== undefined
				? options.ghostEl()
				: (sourceEl.cloneNode(true) as HTMLElement);
		// Move mode dims the source before cloning, so the clone inherits
		// .usm-drag-source--ghosted; its 0.3 rule comes later in styles.css
		// than the ghost's 0.45 and would silently override it.
		ghost.classList.remove('usm-drag-source--ghosted');
		// All visual styling lives in styles.css (Constitution Principle VII).
		ghost.classList.add('usm-drag-ghost');
		ghost.setCssProps({
			'--usm-ghost-w': `${rect.width}px`,
			'--usm-ghost-h': `${rect.height}px`,
			'--usm-ghost-x': '0px',
			'--usm-ghost-y': '0px',
		});
		ghost.setAttribute('aria-hidden', 'true');
		ghost.setAttribute('tabindex', '-1');
		document.body.appendChild(ghost);
		syncGhost();
	};

	const syncGhost = (): void => {
		if (ghost === null) {
			return;
		}
		// The ghost follows the cursor, anchored where the user grabbed it.
		ghost.setCssProps({
			'--usm-ghost-x': `${lastX - grabDX}px`,
			'--usm-ghost-y': `${lastY - grabDY}px`,
		});
	};

	const drawHighlight = (slot: SlotHighlight | null): void => {
		if (highlight !== null) {
			highlight.remove();
			highlight = null;
		}
		lastSlot = slot;
		if (slot === null) {
			return;
		}
		highlight = document.createElement('div');
		highlight.classList.add(
			'usm-drag-slot-highlight',
			slot.orientation === 'horizontal'
				? 'usm-drag-slot-highlight--horizontal'
				: 'usm-drag-slot-highlight--vertical',
		);
		if (slot.orientation === 'horizontal') {
			const top = slot.edge === 'top' ? slot.rect.top : slot.rect.bottom;
			highlight.setCssProps({
				'--usm-highlight-x': `${slot.rect.left}px`,
				'--usm-highlight-y': `${top}px`,
				'--usm-highlight-w': `${slot.rect.width}px`,
				'--usm-highlight-h': '3px',
			});
		} else {
			const left = slot.edge === 'left' ? slot.rect.left : slot.rect.right;
			highlight.setCssProps({
				'--usm-highlight-x': `${left}px`,
				'--usm-highlight-y': `${slot.rect.top}px`,
				'--usm-highlight-w': '3px',
				'--usm-highlight-h': `${slot.rect.height}px`,
			});
		}
		document.body.appendChild(highlight);
	};

	const autoScrollStep = (): void => {
		if (phase !== 'active') {
			return;
		}
		// Zones anchor to the scroll region's visible rect (the area filling the
		// view's content), re-resolved per frame so panel toggles and resizes
		// mid-drag are absorbed. Band = min(cap, 10% × region dimension) per axis.
		const container = options.scrollContainer ?? findScrollParent(sourceEl);
		const bounds = scrollBounds(container);
		const bandX = Math.min(AUTO_SCROLL_EDGE, AUTO_SCROLL_EDGE_PCT * (bounds.right - bounds.left));
		const bandY = Math.min(AUTO_SCROLL_EDGE, AUTO_SCROLL_EDGE_PCT * (bounds.bottom - bounds.top));
		const vx = edgeDirection(lastX, bounds.left, bounds.right, bandX);
		const vy = edgeDirection(lastY, bounds.top, bounds.bottom, bandY);
		if (vx === 0 && vy === 0) {
			rafId = requestAnimationFrame(autoScrollStep);
			return;
		}
		if (container === window) {
			window.scrollBy({ left: vx * AUTO_SCROLL_SPEED, top: vy * AUTO_SCROLL_SPEED });
		} else {
			container.scrollBy({ left: vx * AUTO_SCROLL_SPEED, top: vy * AUTO_SCROLL_SPEED });
		}
		rafId = requestAnimationFrame(autoScrollStep);
	};

	const beginDrag = (): void => {
		if (phase !== 'pending') {
			return;
		}
		phase = 'active';
		dragStarted = true;
		clearTimeout(longPressTimer ?? undefined);
		// Move mode: the source dims to 30% opacity in place (FR-007).
		// Copy mode: the original keeps its opacity (FR-008).
		if (mode === 'move') {
			sourceEl.addClass('usm-drag-source--ghosted');
		}
		document.body.classList.add('usm-dragging');
		applyGhost(sourceEl.getBoundingClientRect());
		options.onDragStart?.();
		if (rafId === null) {
			rafId = requestAnimationFrame(autoScrollStep);
		}
	};

	const teardown = (keepGhosted = false): void => {
		phase = 'done';
		clearTimeout(longPressTimer ?? undefined);
		if (rafId !== null) {
			cancelAnimationFrame(rafId);
			rafId = null;
		}
		document.removeEventListener('pointermove', onPointerMove);
		document.removeEventListener('pointerup', onPointerUp);
		document.removeEventListener('pointercancel', onPointerCancel);
		document.removeEventListener('keydown', onKeydown);
		// Suppress the trailing click after a real drag: the source may be a
		// clickable card and a stray click would open its note.
		if (dragStarted) {
			const suppressClick = (evt: MouseEvent): void => {
				evt.stopPropagation();
				evt.preventDefault();
				document.removeEventListener('click', suppressClick, true);
			};
			document.addEventListener('click', suppressClick, true);
			setTimeout(() => document.removeEventListener('click', suppressClick, true), 300);
		}
		if (highlight !== null) {
			highlight.remove();
			highlight = null;
		}
		if (ghost !== null) {
			ghost.remove();
			ghost = null;
		}
		if (!keepGhosted) {
			sourceEl.classList.remove('usm-drag-source--ghosted');
		}
		document.body.classList.remove('usm-dragging');
		rearm();
	};

	/**
	 * Re-arm the session after a terminal event so the same source can be
	 * dragged again. The default wiring never calls the session's cancel()
	 * — terminal events (drop, cancel, plain click, cancelled long-press)
	 * all end the active gesture, not the source.
	 */
	function rearm(): void {
		phase = 'pending';
		dragStarted = false;
		mode = 'move';
		isTouch = false;
		longPressTimer = null;
		ghost = null;
		highlight = null;
		rafId = null;
		lastSlot = null;
		startX = 0;
		startY = 0;
		lastX = 0;
		lastY = 0;
		sourceEl.addEventListener('pointerdown', onPointerDown);
	}

	function onPointerMove(evt: PointerEvent): void {
		lastX = evt.clientX;
		lastY = evt.clientY;
		if (phase === 'pending') {
			const dist = Math.hypot(lastX - startX, lastY - startY);
			if (isTouch) {
				if (dist > TOUCH_BREAK_PX) {
					// The finger moved before the long-press fired — the gesture
					// is a scroll, not a drag.
					tightenUp();
					return;
				}
				return;
			}
			if (dist < MOUSE_DRAG_THRESHOLD) {
				return;
			}
			beginDrag();
		}
		if (phase !== 'active') {
			return;
		}
		if (evt.cancelable && isTouch) {
			evt.preventDefault();
		}
		syncGhost();
		const info: DragMoveInfo = {
			x: lastX,
			y: lastY,
			mode,
			slot: lastSlot,
			sourceEl,
		};
		const slot = options.onDragMove?.(info) ?? null;
		drawHighlight(slot);
	}

	function onPointerUp(evt: PointerEvent): void {
		if (phase === 'pending') {
			tightenUp();
			return;
		}
		if (phase !== 'active') {
			return;
		}
		lastX = evt.clientX;
		lastY = evt.clientY;
		// Re-evaluate the slot at the final drop position.
		const info: DragMoveInfo = { x: lastX, y: lastY, mode, slot: lastSlot, sourceEl };
		const slot = options.onDragMove?.(info) ?? null;
		drawHighlight(slot);
		const finalInfo: DragMoveInfo = { x: lastX, y: lastY, mode, slot, sourceEl };
		const result = options.onDragEnd?.(finalInfo);
		if (mode === 'move' && result instanceof Promise) {
			// FR-007: the move is in flight — the source keeps its 30% dim
			// until the write + re-render land. The re-render replaces the
			// element (the deferred removal is then a no-op); on failure it
			// restores the card. The phase guard keeps a deferred removal
			// from stripping the class off a freshly started drag.
			const release = (): void => {
				if (phase !== 'active') {
					sourceEl.classList.remove('usm-drag-source--ghosted');
				}
			};
			result.then(release, release);
		}
		teardown(result instanceof Promise && mode === 'move');
	}

	function onPointerCancel(): void {
		cancelSession();
	}

	function onKeydown(evt: KeyboardEvent): void {
		if (phase === 'active' && evt.key === 'Escape') {
			evt.preventDefault();
			evt.stopPropagation();
			cancelSession();
		}
	}

	function tightenUp(): void {
		// Pending phase ends without a drag (plain click / cancelled long-press).
		phase = 'done';
		clearTimeout(longPressTimer ?? undefined);
		document.removeEventListener('pointermove', onPointerMove);
		document.removeEventListener('pointerup', onPointerUp);
		document.removeEventListener('pointercancel', onPointerCancel);
		document.removeEventListener('keydown', onKeydown);
		rearm();
	}

	function cancelSession(): void {
		if (phase !== 'active') {
			tightenUp();
			return;
		}
		teardown();
		options.onDragCancel?.();
	}

	function addListeners(): void {
		document.addEventListener('pointermove', onPointerMove);
		document.addEventListener('pointerup', onPointerUp);
		document.addEventListener('pointercancel', onPointerCancel);
		document.addEventListener('keydown', onKeydown);
	}

	function onPointerDown(evt: PointerEvent): void {
		if (phase !== 'pending') {
			return;
		}
		if (evt.button !== 0 || !evt.isPrimary) {
			return;
		}
		// Interactive elements inside the dragged object never start a drag.
		// The source element itself (e.g. a role=button card) is not
		// "inside the source" — it is the dragged object.
		const target = evt.target as Element | null;
		const interactive: Element | null = target?.closest(INTERACTIVE_SELECTOR) ?? null;
		if (
			interactive !== null &&
			interactive !== sourceEl &&
			sourceEl.contains(interactive)
		) {
			return;
		}
		if (!canStart(evt)) {
			return;
		}
		mode = evt.altKey || evt.metaKey ? 'copy' : 'move';
		isTouch = evt.pointerType === 'touch';
		startX = evt.clientX;
		startY = evt.clientY;
		lastX = startX;
		lastY = startY;
		if (isTouch) {
			longPressTimer = setTimeout(() => beginDrag(), LONG_PRESS_MS);
		}
		addListeners();
	}
	sourceEl.addEventListener('pointerdown', onPointerDown);

	return {
		get mode() {
			return mode;
		},
		isActive: () => phase === 'active',
		cancel: () => cancelSession(),
	};
}
