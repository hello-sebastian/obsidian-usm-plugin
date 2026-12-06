/**
 * T027 (US10) — the Space-panning wiring on the real mounted view:
 * the module's listeners reach the view's scroll container through the
 * component lifecycle (the obsidian stub's `registerDomEvent` attaches
 * for real). One mount serves the whole file: the stub does not tear
 * listeners down on close, so a single listener set must not
 * accumulate — each test releases Space in `afterEach`.
 *
 * The view's DOM is attached to `document.body` so real event
 * propagation (bubble to window, capture at document) runs; the scroll
 * offsets are replaced by storing properties because jsdom has no
 * layout.
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
	settleBoardWrite,
} from '../helpers/mock-board-vault';
import type { BoardVaultMock } from '../helpers/mock-board-vault';

const CONTENTS: Record<string, string> = {
	'Board.md': '---\nusm-board: true\n---\n',
};

const keydown = (): void => {
	document.body.dispatchEvent(
		new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }),
	);
};
const keyup = (): void => {
	document.body.dispatchEvent(
		new KeyboardEvent('keyup', { key: ' ', bubbles: true }),
	);
};

let contentEl: HTMLElement;
let map: HTMLElement;
let vault: BoardVaultMock;

beforeAll(async () => {
	patchHTMLElement();
	vault = createBoardVault(CONTENTS);
	const view = await mountBoardView(vault);
	document.body.appendChild(view.contentEl);
	contentEl = view.contentEl;
	const found = contentEl.querySelector<HTMLElement>('.usm-board-map');
	if (found === null) {
		throw new Error('map container missing');
	}
	map = found;
	// jsdom has no layout: store scroll offsets so the pan math is
	// assertable.
	let left = 0;
	let top = 0;
	Object.defineProperty(map, 'scrollLeft', {
		get: () => left,
		set: (value: number) => {
			left = value;
		},
		configurable: true,
	});
	Object.defineProperty(map, 'scrollTop', {
		get: () => top,
		set: (value: number) => {
			top = value;
		},
		configurable: true,
	});
});

afterEach(() => {
	// Release any held state so the next test starts clean.
	keyup();
});

describe('T027 — Space-panning wiring (US10, FR-059–FR-061)', () => {
	it('holding Space shows the grab cursor on the board; releasing restores it', () => {
		keydown();
		expect(document.body.classList.contains('usm-pan-active')).toBe(true);
		keyup();
		expect(document.body.classList.contains('usm-pan-active')).toBe(false);
	});

	it('dragging while Space is held pans both axes', () => {
		keydown();
		const board = contentEl.querySelector<HTMLElement>('.usm-board');
		expect(board).not.toBeNull();
		board?.dispatchEvent(
			new MouseEvent('pointerdown', {
				bubbles: true,
				cancelable: true,
				clientX: 100,
				clientY: 80,
			}),
		);
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(true);
		document.body.dispatchEvent(
			new MouseEvent('pointermove', {
				bubbles: true,
				clientX: 60,
				clientY: 50,
				buttons: 1,
			}),
		);
		expect(map.scrollLeft).toBe(40);
		expect(map.scrollTop).toBe(30);
		document.body.dispatchEvent(
			new MouseEvent('pointerup', { bubbles: true }),
		);
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(false);
	});

	it('a pan-mode pointerdown never reaches board elements — no concurrent story drag', () => {
		keydown();
		const board = contentEl.querySelector<HTMLElement>('.usm-board');
		expect(board).not.toBeNull();
		let reached = false;
		const spy = (): void => {
			reached = true;
		};
		board?.addEventListener('pointerdown', spy);
		board?.dispatchEvent(
			new MouseEvent('pointerdown', {
				bubbles: true,
				cancelable: true,
				clientX: 10,
				clientY: 10,
			}),
		);
		board?.removeEventListener('pointerdown', spy);
		// The module's capture-phase handler stopped propagation at the
		// document — a card's own pointerdown (story drag) never runs.
		expect(reached).toBe(false);
		// The pan itself engaged.
		expect(document.body.classList.contains('usm-pan-dragging')).toBe(true);
	});

	it('a pan-mode click never reaches the board — the add button stays inert', async () => {
		keydown();
		const button = contentEl.querySelector<HTMLElement>('.usm-add-level-btn');
		expect(button).not.toBeNull();
		button?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settleBoardWrite();
		// The click was suppressed at the document capture phase: no note,
		// no board link.
		expect(vault.content('Board.md')).toBe(CONTENTS['Board.md']);
	});
});