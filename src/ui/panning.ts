/**
 * T027 (US10, research R-14) — Space-panning: hold Space to grab the
 * board, pointer-drag to scroll it in both axes, release to restore.
 *
 * The listeners are global (Space can be pressed anywhere in the window)
 * but pan mode only engages over the board container, which is looked up
 * lazily — every re-render replaces it. While Space is held the board is
 * a pan surface, not a click target: pointerdown, clicks, native drags
 * and context menus that start on it are handled/suppressed at the
 * document capture phase, before the card handlers run (a card's own
 * pointerdown would otherwise start a story drag alongside the pan). The
 * same capture suppression pattern is used by the drag module for its
 * click guard.
 *
 * Capture suppression is not the whole story (T034, FR-070): a click can
 * reach a handler anyway — a re-render detaching the suppression target,
 * or the double-click gate's deferred single-click firing while Space is
 * still held. The view's action entry points therefore also consult
 * {@link SpacePanHandle.isPanning} at action time.
 *
 * The cursor classes (`usm-pan-active` / `usm-pan-dragging` on the body)
 * are the pre-placed styles.css rules (Phase 2); they carry `!important`
 * because story cards and headers set their own cursors. R-14 words the
 * cursor as "board container + viewport" — the map container IS the
 * viewport (the single scroll container, R-04), and the committed CSS
 * scopes the classes to the body app-wide; panning itself only engages
 * over the container (deviation from R-14's wording, by design).
 *
 * Pan is ignored while typing (text field / inline edit), while a modal
 * or menu is open, or while a board object has keyboard focus (spec edge
 * case: Space activates the focused control).
 */

/** Lifecycle-aware DOM registrar — the view's `registerDomEvent`. */
export type DomRegistrar = (
	target: EventTarget,
	type: string,
	listener: (evt: Event) => void,
	options?: boolean | AddEventListenerOptions,
) => void;

/** An in-flight pan drag: the pointer's start and the scroll at that moment. */
interface PanDrag {
	startX: number;
	startY: number;
	scrollLeft: number;
	scrollTop: number;
}

/**
 * What {@link registerSpacePanning} hands back: the teardown (view unload)
 * and the pan-state query (T034, FR-070) that board actions consult at
 * action time.
 */
export interface SpacePanHandle {
	/** Release everything Space-pan owns — call from the view's onClose. */
	dispose: () => void;
	/** True while Space is held and pan mode is engaged. */
	isPanning: () => boolean;
}

export function registerSpacePanning(
	register: DomRegistrar,
	getContainer: () => HTMLElement | null,
): SpacePanHandle {
	let spaceHeld = false;
	let drag: PanDrag | null = null;

	/**
	 * Pan must not hijack typing, dialogs, or keyboard activation: Space
	 * in a text field types a space, in a modal confirms the dialog, on a
	 * focused control activates it (spec edge case).
	 */
	const isSuppressed = (evt: KeyboardEvent): boolean => {
		const target = evt.target;
		if (
			target instanceof HTMLElement &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.isContentEditable)
		) {
			return true;
		}
		if (document.querySelector('.usm-inline-edit, .modal, .menu') !== null) {
			return true;
		}
		const active = document.activeElement;
		return active instanceof HTMLElement && active.tabIndex >= 0;
	};

	/** Release everything Space-pan owns — keyup, blur, or teardown. */
	const endPan = (): void => {
		spaceHeld = false;
		drag = null;
		document.body.classList.remove('usm-pan-active', 'usm-pan-dragging');
	};

	/** End an in-flight drag without touching the Space hold. */
	const endDrag = (): void => {
		drag = null;
		document.body.classList.remove('usm-pan-dragging');
	};

	register(document, 'keydown', (evt) => {
		const key = (evt as KeyboardEvent).key;
		// No rendered board → nothing to pan (the map exists only while a
		// board file is open).
		if (key !== ' ' || getContainer() === null) {
			return;
		}
		if (isSuppressed(evt as KeyboardEvent)) {
			return;
		}
		// The native page scroll would fight the pan.
		evt.preventDefault();
		spaceHeld = true;
		document.body.classList.add('usm-pan-active');
	});

	register(document, 'keyup', (evt) => {
		if ((evt as KeyboardEvent).key === ' ') {
			endPan();
		}
	});

	// Alt-tab / an OS dialog swallows the keyup: never leave a stuck grab.
	register(window, 'blur', () => endPan());

	// Capture phase: a pan-mode pointerdown must not also reach the card
	// handlers (story drag would start alongside the pan).
	register(
		document,
		'pointerdown',
		(evt) => {
			if (!spaceHeld) {
				return;
			}
			const container = getContainer();
			const target = evt.target;
			if (
				container === null ||
				!(target instanceof Node) ||
				!container.contains(target)
			) {
				return;
			}
			const down = evt as MouseEvent;
			drag = {
				startX: down.clientX,
				startY: down.clientY,
				scrollLeft: container.scrollLeft,
				scrollTop: container.scrollTop,
			};
			document.body.classList.add('usm-pan-dragging');
			evt.stopPropagation();
		},
		true,
	);

	register(document, 'pointermove', (evt) => {
		if (drag === null) {
			return;
		}
		const move = evt as MouseEvent;
		if ((move.buttons & 1) === 0) {
			// A pointerup released outside the window never reaches the
			// document: no button held means the drag is over (no phantom
			// pan from button-less moves).
			endDrag();
			return;
		}
		const container = getContainer();
		if (container === null) {
			return;
		}
		// The content follows the pointer: dragging left/up scrolls
		// right/down.
		container.scrollLeft = drag.scrollLeft + (drag.startX - move.clientX);
		container.scrollTop = drag.scrollTop + (drag.startY - move.clientY);
	});

	register(document, 'pointerup', endDrag);
	register(document, 'pointercancel', endDrag);

	// While Space is held the board is a pan surface: clicks, native drags
	// and context menus that start on it are swallowed before their handlers
	// run (T034, FR-070 adds contextmenu to the set).
	const suppress = (evt: Event): void => {
		if (!spaceHeld) {
			return;
		}
		const container = getContainer();
		const target = evt.target;
		if (
			container !== null &&
			target instanceof Node &&
			container.contains(target)
		) {
			evt.preventDefault();
			evt.stopPropagation();
		}
	};
	register(document, 'click', suppress, true);
	register(document, 'dragstart', suppress, true);
	register(document, 'contextmenu', suppress, true);

	// The lifecycle removes the listeners on unload, not the body cursor
	// classes: the view calls this disposer from onClose so a mid-hold
	// unload cannot leave a stuck grab cursor app-wide.
	return { dispose: endPan, isPanning: () => spaceHeld };
}
