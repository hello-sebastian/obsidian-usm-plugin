/**
 * Structural tests for the full-width "+ Add story" button (T017).
 *
 * Figma ("Task Column", and the Button set — Ghost variant): the column
 * surface fills the full release-row height (FR-069), and the button
 * stretches to the column content width, sits directly below the cards
 * (8px gap — it is NOT pinned to the column bottom), is left-aligned
 * (icon, 8px gap, label), 30px tall, 13px normal-weight label, 14px icon.
 *
 * jsdom cannot compute layout, so these tests assert the DOM structure
 * (button presence / position / label) and the static styles.css rules.
 * Pixel-level verification happens in the user's live Obsidian session
 * (and the usm-e2e skill for future manual runs).
 */
// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoardEntries } from '../../src/obsidian/board-parser';
import { buildGridModel } from '../../src/domain/board-model';
import { loadFixtureApp } from '../helpers/fixture-app';
import { patchHTMLElement } from '../helpers/dom-patch';
import { BoardRenderer } from '../../src/ui/board-renderer';
import type { GridModel } from '../../src/domain/types';

beforeAll(() => {
	patchHTMLElement();
});

/** Build the GridModel for the versioned fixture board. */
function buildFixtureModel(): GridModel {
	const fixture = loadFixtureApp();
	const boardFile = fixture.file('board.md');
	const parsed = parseBoardEntries(fixture.app, boardFile);
	return buildGridModel(parsed.stories, parsed.hierarchy);
}

/** Render the fixture model with the add-story callback wired in. */
function renderWithAddStory(): HTMLElement {
	const container = document.createElement('div');
	container.className = 'usm-board-map';
	new BoardRenderer(
		container,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		() => {},
	).render(buildFixtureModel());
	return container;
}

const STYLES_CSS = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'..',
	'styles.css',
);

/** Extract a selector's block from the stylesheet (selector + first `{`). */
function cssBlock(selector: string, css: string): string {
	const start = css.indexOf(selector + ' {');
	expect(start).toBeGreaterThan(-1);
	const end = css.indexOf('}', start);
	return css.slice(start, end);
}

describe('T017 — full-width "+ Add story" button (Figma Task Column)', () => {
	it('renders exactly one add-story button per epic column', () => {
		const container = renderWithAddStory();
		const columns = container.querySelectorAll('.usm-epic-column');
		expect(columns.length).toBeGreaterThan(0);
		for (const column of Array.from(columns)) {
			const buttons = column.querySelectorAll('button.usm-add-story-btn');
			expect(buttons.length).toBe(1);
		}
	});

	it('renders the button after the card stack, not pinned to the bottom', () => {
		const container = renderWithAddStory();
		for (const column of Array.from(
			container.querySelectorAll('.usm-epic-column'),
		)) {
			const cards = column.querySelector('.usm-epic-column-cards');
			const button = column.querySelector('button.usm-add-story-btn');
			expect(cards).not.toBeNull();
			expect(button).not.toBeNull();
			// The button is the last child of the column, directly following
			// the card stack (a bottom-pinned button would still be last, so
			// the DOM order alone is not enough — the static CSS check below
			// covers the pinning rule).
			expect(column.lastElementChild).toBe(button!);
			const children = Array.from(column.children);
			expect(children.indexOf(button!)).toBeGreaterThan(
				children.indexOf(cards!),
			);
		}
	});

	it('renders the icon wrapper and the "Add story" label', () => {
		// The test-only `setIcon` stub renders the real glyph (lucide-style
		// svg) for the icons this plugin uses — the same family Obsidian's
		// built-in set renders.
		const container = renderWithAddStory();
		const button = container.querySelector('button.usm-add-story-btn');
		expect(button).not.toBeNull();
		const icon = button!.querySelector('.usm-add-icon');
		expect(icon).not.toBeNull();
		const svg = button!.querySelector('svg');
		expect(svg).not.toBeNull();
		expect(svg!.getAttribute('data-icon')).toBe('plus');
		expect(button!.textContent).toContain('Add story');
	});

	it('does not pin the button to the bottom and matches the Figma spec', () => {
		const css = readFileSync(STYLES_CSS, 'utf8');
		const block = cssBlock('.usm-add-story-btn', css);
		// Not pinned to the bottom (the Figma button sits directly below
		// the cards, even when the column surface stretches to the row).
		expect(block).not.toContain('margin-top: auto');
		expect(block).not.toContain('inline-flex');
		// Ghost variant: full-width, left-aligned, 13px/400 label, 30px height.
		expect(block).toContain('justify-content: flex-start');
		expect(block).toContain('font-size: 13px');
		expect(block).toContain('height: 30px');
		// Label is text/normal at rest (Figma Button set), not muted.
		expect(block).toContain('color: var(--text-normal)');
		const iconBlock = cssBlock('.usm-add-story-btn svg', css);
		expect(iconBlock).toContain('14px');
		// Full-height column surfaces (FR-069, Figma Task Column): the grid
		// stretches every column to the release-row height.
		const releaseGrid = cssBlock('.usm-release-grid', css);
		expect(releaseGrid).toContain('align-items: stretch');
		// The stretched column must keep the button below the cards: any
		// bottom-pin mechanism would break FR-069 — a flex-end/space-between/
		// end justification on the column, or a growing cards block.
		const columnBlock = cssBlock('.usm-epic-column', css);
		expect(columnBlock).not.toContain('justify-content: flex-end');
		expect(columnBlock).not.toContain('justify-content: space-between');
		expect(columnBlock).not.toContain('justify-content: end');
		const cardsBlock = cssBlock('.usm-epic-column-cards', css);
		expect(cardsBlock).not.toContain('margin-top: auto');
		expect(cardsBlock).not.toContain('flex: 1');
	});
});
