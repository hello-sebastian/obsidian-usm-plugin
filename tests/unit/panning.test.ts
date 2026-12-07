/**
 * T027 (US10, research R-14) — the Space-panning module in isolation:
 * a fake registrar captures the listeners and synthetic events drive
 * them (full control of `target`, no DOM propagation needed). The
 * scroll container is a real div whose scrollLeft/scrollTop are
 * replaced by storing properties — jsdom has no layout, so the pan
 * math stays assertable. The mounted-view wiring is covered in
 * tests/integration/space-panning.test.ts.
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { registerSpacePanning } from '../../src/ui/panning';

interface CapturedListener {
	target: 'window' | 'document';
	type: string;
	listener: (evt: Event) => void;
}

let captured: CapturedListener[] = [];

const register = (
	target: EventTarget,
	type: string,
	listener: (evt: Event) => void,
): void => {
	captured.push({
		target: target === document ? 'document' : 'window',
		type,
		listener,
	});
};

/** The module reads key/target/clientX/clientY and calls
 *  preventDefault/stopPropagation — a stand-in covers all of it. */
interface FakeEventInit {
	key?: string;
	target?: EventTarget;
	clientX?: number;
	clientY?: number;
	buttons?: number;
}

let lastEvent = { prevented: false, stopped: false };

const fire = (type: string, init: FakeEventInit = {}): void => {
	lastEvent = { prevented: false, stopped: false };
	const evt = {
		key: init.key ?? '',
		target: init.target ?? document.body,
		clientX: init.clientX ?? 0,
		clientY: init.clientY ?? 0,
		// A real held-button pointermove carries buttons=1; the module
		// treats a button-less move as a lost pointerup (phantom-pan guard).
		buttons: init.buttons ?? 1,
		preventDefault: (): void => {
			lastEvent.prevented = true;
		},
		stopPropagation: (): void => {
			lastEvent.stopped = true;
		},
	} as unknown as Event;
	for (const c of captured) {
		if (c.type === type) {
			c.listener(evt);
		}
	}
};

let container: HTMLElement;
const scroll = { left: 0, top: 0 };

beforeEach(() => {
	captured = [];
	// Some tests assert mid-pan and leave Space held; reset the body
	// cursor classes (the existing styles.css pan CSS) so each test
	// starts unpanned.
	document.body.classList.remove('usm-pan-active', 'usm-pan-dragging');
	scroll.left = 0;
	scroll.top = 0;
	container = document.createElement('div');
	container.className = 'usm-board-map';
	Object.defineProperty(container, 'scrollLeft', {
		get: () => scroll.left,
		set: (value: number) => {
			scroll.left = value;
		},
		configurable: true,
	});
	Object.defineProperty(container, 'scrollTop', {
		get: () => scroll.top,
		set: (value: number) => {
			scroll.top = value;
		},
		configurable: true,
	});
	document.body.appendChild(container);
	registerSpacePanning(register, () => container);
});

afterEach(() => {
	document.body.innerHTML = '';
});

describe('registerSpacePanning (T027, US10)', () => {
	it('Space keydown shows the grab cursor, keyup restores it (FR-059/FR-061)', () => {
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(true);
		fire('keyup', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('the Space keydown is prevented — native scroll would fight the pan', () => {
		fire('keydown', { key: ' ' });
		expect(lastEvent.prevented).toBe(true);
	});

	it('non-Space keys are ignored', () => {
		fire('keydown', { key: 'a' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('pointer-drag pans both axes while Space is held (FR-060)', () => {
		fire('keydown', { key: ' ' });
		fire('pointerdown', { target: container, clientX: 100, clientY: 80 });
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(true);
		fire('pointermove', { clientX: 60, clientY: 50 });
		// The content follows the pointer: dragging left/up scrolls right/down.
		expect(scroll.left).toBe(40);
		expect(scroll.top).toBe(30);
		fire('pointerup', {});
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(false);
		// The drag is over: further moves do not pan.
		fire('pointermove', { clientX: 10, clientY: 10 });
		expect(scroll.left).toBe(40);
		expect(scroll.top).toBe(30);
	});

	it('a drag that starts outside the board does not pan', () => {
		fire('keydown', { key: ' ' });
		fire('pointerdown', { target: document.body, clientX: 10, clientY: 10 });
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(false);
		fire('pointermove', { clientX: 0, clientY: 0 });
		expect(scroll.left).toBe(0);
		expect(scroll.top).toBe(0);
	});

	it('Space is ignored while typing in a text field', () => {
		const input = document.createElement('input');
		fire('keydown', { key: ' ', target: input });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('Space is ignored while inline editing or a modal/menu is open (R-14)', () => {
		const edit = document.createElement('div');
		edit.className = 'usm-inline-edit';
		document.body.appendChild(edit);
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
		edit.remove();

		const modal = document.createElement('div');
		modal.className = 'modal';
		document.body.appendChild(modal);
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
		modal.remove();

		// Obsidian context menus render as `.menu`, distinct from `.modal`.
		const menu = document.createElement('div');
		menu.className = 'menu';
		document.body.appendChild(menu);
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
		menu.remove();
	});

	it('a pointermove without a held button ends the drag (lost pointerup)', () => {
		fire('keydown', { key: ' ' });
		fire('pointerdown', { target: container, clientX: 100, clientY: 80 });
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(true);
		fire('pointermove', { clientX: 90, clientY: 70, buttons: 0 });
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(false);
		// No phantom pan from button-less moves.
		fire('pointermove', { clientX: 10, clientY: 10, buttons: 0 });
		expect(scroll.left).toBe(0);
		expect(scroll.top).toBe(0);
	});

	it('pointercancel ends the drag like pointerup', () => {
		fire('keydown', { key: ' ' });
		fire('pointerdown', { target: container, clientX: 10, clientY: 10 });
		fire('pointercancel', {});
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(false);
		fire('pointermove', { clientX: 50, clientY: 50 });
		expect(scroll.left).toBe(0);
	});

	it('the disposer clears the body cursor classes (view unload mid-hold)', () => {
		captured = [];
		const { dispose } = registerSpacePanning(register, () => container);
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(true);
		dispose();
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('Space is ignored while a board object has keyboard focus (spec edge case)', () => {
		const card = document.createElement('div');
		card.tabIndex = 0;
		container.appendChild(card);
		card.focus();
		expect(document.activeElement).toBe(card);
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('does nothing while the board is not rendered (no container)', () => {
		captured = [];
		registerSpacePanning(register, () => null);
		expect(() => fire('keydown', { key: ' ' })).not.toThrow();
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
		fire('pointerdown', { target: container, clientX: 0, clientY: 0 });
		fire('pointermove', { clientX: 50, clientY: 50 });
		expect(scroll.left).toBe(0);
	});

	it('window blur resets the stuck Space state', () => {
		fire('keydown', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(true);
		fire('blur', {});
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
		// The lost keyup must not leave a live drag behind.
		fire('pointermove', { clientX: 50, clientY: 50 });
		expect(scroll.left).toBe(0);
	});

	it('suppresses board clicks and native drags while Space is held (pan mode)', () => {
		fire('keydown', { key: ' ' });
		fire('click', { target: container });
		expect(lastEvent.prevented).toBe(true);
		expect(lastEvent.stopped).toBe(true);
		fire('dragstart', { target: container });
		expect(lastEvent.stopped).toBe(true);
		// Outside the board: normal behavior.
		fire('click', { target: document.body });
		expect(lastEvent.stopped).toBe(false);
		// After release: clicks pass through.
		fire('keyup', { key: ' ' });
		fire('click', { target: container });
		expect(lastEvent.stopped).toBe(false);
	});

	it('keyup without a held Space is a harmless no-op', () => {
		fire('keyup', { key: ' ' });
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('isPanning() tracks the Space hold (T034, FR-070)', () => {
		captured = [];
		const pan = registerSpacePanning(register, () => container);
		expect(pan.isPanning()).toBe(false);
		fire('keydown', { key: ' ' });
		expect(pan.isPanning()).toBe(true);
		fire('keyup', { key: ' ' });
		expect(pan.isPanning()).toBe(false);
	});

	it('suppresses the context menu while Space is held (FR-070)', () => {
		fire('keydown', { key: ' ' });
		fire('contextmenu', { target: container });
		expect(lastEvent.prevented).toBe(true);
		expect(lastEvent.stopped).toBe(true);
		// Outside the board: normal behavior.
		fire('contextmenu', { target: document.body });
		expect(lastEvent.stopped).toBe(false);
		// After release: menus pass through.
		fire('keyup', { key: ' ' });
		fire('contextmenu', { target: container });
		expect(lastEvent.stopped).toBe(false);
	});
});