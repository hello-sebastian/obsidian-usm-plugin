/**
 * T034 (US10, FR-070) — pan-mode interaction isolation on the real mounted
 * view: while Space is held, a click on a board element must not open its
 * note — not even when the click was armed before the gesture and the
 * double-click gate's deferred single-click fires mid-pan.
 *
 * jsdom caveat (honest coverage note): the module's capture-phase
 * suppression is faithful here, so a click dispatched during pan never
 * reaches the card handler at all — the gate-armed test below is the
 * regression catch for the action-time guard in `openLink` (it fails
 * without the pan check, passes with it). What jsdom cannot reproduce is
 * the production leak itself (the click reaching the handler despite
 * capture suppression — e.g. a re-render detaching the suppression
 * target); production confirmation is quickstart Q10 in a real Obsidian.
 *
 * The view's DOM is attached to `document.body` so real event propagation
 * (bubble to document) runs — same harness rule as
 * space-panning.test.ts.
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { patchHTMLElement } from '../helpers/dom-patch';
import {
	createBoardVault,
	mountBoardView,
} from '../helpers/mock-board-vault';
import { resetSplitViewState } from '../../src/ui/split-view';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURE: Record<string, string> = {
	'Board.md': ['---', 'usm-board: true', '---', '- [[Epic1]]', '- [[S1]]'].join(
		'\n',
	),
	'Epic1.md': '---\nusm-object: epic\ntitle: Epic 1\n---\n',
	'S1.md': ['---', 'epic: "[[Epic1]]"', '---', '# S1'].join('\n'),
};

const STORY_HEADER = '.usm-story-card-header[data-usm-path="S1.md"]';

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
const click = (el: Element): void => {
	el.dispatchEvent(
		new MouseEvent('click', { bubbles: true, cancelable: true }),
	);
};

/** Let the double-click gate (250 ms window) and the async open land. */
const settle = (): Promise<void> =>
	new Promise((resolve) => {
		window.setTimeout(resolve, 350);
	});

beforeAll(() => {
	patchHTMLElement();
});

beforeEach(() => {
	resetSplitViewState();
});

afterEach(() => {
	// Release any held state so the next test starts unpanned.
	keyup();
	document.body.innerHTML = '';
});

describe('T034 — pan-mode interaction isolation (US10, FR-070)', () => {
	it('a click dispatched during pan never reaches the card — no note opens', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);
		document.body.appendChild(view.contentEl);

		keydown();
		const header = view.contentEl.querySelector<HTMLElement>(STORY_HEADER);
		expect(header, 'no rendered story card').not.toBeNull();
		click(header as HTMLElement);
		await settle();

		// The capture-phase suppression swallowed the click before the card
		// handler ran (and the action-time guard would have blocked it even
		// if it had).
		expect(vault.splitOpenedFiles()).toEqual([]);
	});

	it('a gate-armed click fired while Space is held is suppressed; after release it runs', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);
		document.body.appendChild(view.contentEl);
		const header = view.contentEl.querySelector<HTMLElement>(STORY_HEADER);
		expect(header, 'no rendered story card').not.toBeNull();

		// The click arms the double-click gate (250 ms single-click window),
		// then Space goes down before the deferred open fires: the action
		// must not run while pan mode is active — the gate's timer survives
		// whatever suppressed the click (re-render, phase ordering).
		click(header as HTMLElement);
		keydown();
		await settle();
		expect(vault.splitOpenedFiles()).toEqual([]);

		// FR-061: after release the interaction is restored — a fresh click
		// opens the note normally.
		keyup();
		click(header as HTMLElement);
		await settle();
		expect(vault.splitOpenedFiles()).toEqual(['S1.md']);
	});

	it('a context menu during pan never reaches the card handler — after release it passes', async () => {
		const vault = createBoardVault(FIXTURE);
		const view = await mountBoardView(vault);
		document.body.appendChild(view.contentEl);
		const header = view.contentEl.querySelector<HTMLElement>(STORY_HEADER);
		expect(header, 'no rendered story card').not.toBeNull();

		// Spy on the card's own target-phase contextmenu path — the wiring
		// wireContextMenu uses to open the typed menu. If the module's
		// contextmenu suppression ever loses its document capture flag, this
		// listener runs BEFORE the bubble-phase suppression and the menu
		// opens mid-pan: FR-070 violated with the whole suite green.
		let spyRan = false;
		const spy = (): void => {
			spyRan = true;
		};
		(header as HTMLElement).addEventListener('contextmenu', spy);

		keydown();
		const duringPan = new MouseEvent('contextmenu', {
			bubbles: true,
			cancelable: true,
		});
		(header as HTMLElement).dispatchEvent(duringPan);
		expect(
			spyRan,
			'capture suppression must stop contextmenu before the card handler',
		).toBe(false);
		expect(duringPan.defaultPrevented).toBe(true);

		// FR-061: after release the context menu passes through.
		keyup();
		(header as HTMLElement).dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);
		expect(spyRan, 'after release the context menu reaches the card').toBe(
			true,
		);

		(header as HTMLElement).removeEventListener('contextmenu', spy);
	});

	it('the gesture-surface CSS rule disables hit-testing for both board gestures', () => {
		// FR-070 hover clause (T035): one mechanism for Space-pan and d&d —
		// both body-class hooks zero hit-testing on the map's descendants,
		// so no :hover state fires mid-gesture. The scoping is the point: a
		// bare `body.usm-pan-active *` pointer-events rule would also zero
		// the map container's own pointer-events and kill the gesture's
		// pointerdown on the container.
		const css = readFileSync(
			join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'styles.css'),
			'utf8',
		);
		expect(css).toMatch(
			/body\.usm-pan-active \.usm-board-map \*,\s*body\.usm-dragging \.usm-board-map \* \{\s*pointer-events: none;/,
		);
		// Regression guards: the suppression must never leak onto a bare
		// `*` selector under either gesture class.
		expect(css).not.toMatch(/body\.usm-pan-active \* \{[^}]*pointer-events/);
		expect(css).not.toMatch(/body\.usm-dragging \* \{[^}]*pointer-events/);
	});
});