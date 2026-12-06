/**
 * Story card component (T015, US3).
 *
 * Renders a single {@link StoryEntry} as an interactive card:
 * - header: the card title (already resolved via the title cascade in
 *   `story-attributes.ts`, FR-009), clamped to a few lines via CSS
 *   `-webkit-line-clamp` (see `styles.css`);
 * - footer: a chips element showing the Release value only (FR-010 — no status
 *   attribute in the MVP);
 * - click / Enter / Space opens the linked note in the standard view
 *   (FR-019);
 * - keyboard accessible: `tabindex="0"`, `role="button"` (Constitution
 *   Principle IV).
 *
 * Broken-link entries (`isBroken: true`, no `targetPath`) render as dimmed,
 * inert placeholder cards (T018, research R-11) — no click or keyboard
 * activation, since there is no note to open. The card shows the link text
 * as its title plus a "Missing note" hint in the footer (label from
 * `src/ui/en.ts`). The dimmed styling (reduced opacity, dashed border,
 * no hover/focus affordances) is defined in `styles.css`.
 *
 * All note-derived strings (title, chips, hint) are inserted as text nodes
 * (FR-016) — never via `innerHTML` — so note content can never execute as
 * markup.
 *
 * Integration into the grid renderer is provided by T016.
 */
import type { StoryEntry } from '../domain/types';
import { startDrag, type DragMoveInfo, type SlotHighlight } from './drag-drop';
import { createDoubleClickGate } from './inline-edit';
import { t } from './en';

/** Drag wiring provided by the renderer (T012, FR-012..FR-019). */
export interface StoryCardDrag {
	/** Returns the slot the pointer is over (or null). */
	onDragMove: (info: DragMoveInfo) => SlotHighlight | null;
	/** Called on drop with the final pointer position (engine recomputes the slot). */
	onDragEnd: (info: DragMoveInfo) => void;
	/** Called on cancel (Escape / pointercancel). */
	onDragCancel?: () => void;
}

/**
 * Create a story card in `parent` for `entry`.
 *
 * @param parent The container element (a grid cell) to append the card to.
 * @param entry The story entry to render.
 * @param openNote Callback that opens a note by its resolved path (FR-019).
 *   Provided by the view/renderer. Never invoked for broken entries.
 * @param drag Optional drag wiring. When omitted (or for broken entries,
 *   which are never draggable — FR-012), the card is inert for pointer
 *   drags: no `.usm-draggable` class, no pointer listeners.
 * @param rename Optional inline-rename handler (T021, FR-030). When
 *   provided, pointer clicks go through a double-click gate: the first
 *   click still opens the note (after the window waits out a possible
 *   second click), a second click within the window renames in place.
 *   Never invoked for broken entries.
 * @returns The created card element.
 */
export function createStoryCard(
	parent: HTMLElement,
	entry: StoryEntry,
	openNote: (path: string) => void,
	drag?: StoryCardDrag,
	rename?: (headerEl: HTMLElement) => void,
): HTMLElement {
	const card = parent.createDiv({ cls: 'usm-story-card' });

	// Reserved DnD handle (FR-034, research R-21): structurally present but
	// inert — no event listeners, hidden by the stylesheet (T015). It is the
	// structural home for future drag-and-drop of individual stories.
	card.createDiv({ cls: 'usm-dnd-handle' });

	// Header: the resolved title (FR-009). Text-node insertion keeps the
	// note-derived title inert (FR-016).
	const header = card.createDiv({ cls: 'usm-story-card-header' });
	header.setText(entry.title);
	if (entry.targetPath !== null) {
		header.setAttribute('data-usm-path', entry.targetPath);
	}

	// Footer: the Release chips (FR-010 — Release value only in the MVP).
	// The footer is always present for consistent card height; the chips are
	// added only when a Release value exists.
	const footer = card.createDiv({ cls: 'usm-story-card-footer' });
	const release = entry.attributes.release;
	if (release !== null) {
		const chips = footer.createSpan({ cls: 'usm-story-card-chips' });
		chips.setText(release.text);
	}

	// Broken links have no note to open → the card is a dimmed, inert
	// placeholder (T018, R-11): no click or keyboard activation. The title
	// already carries the link text (set by the parser); the footer shows a
	// "Missing note" hint so the user knows the target is absent.
	const targetPath = entry.targetPath;
	if (entry.isBroken || targetPath === null) {
		card.addClass('usm-story-card--broken');
		const hint = footer.createSpan({ cls: 'usm-story-card-broken-hint' });
		hint.setText(t('card.broken'));
		return card;
	}

	// Interactive card: click / Enter / Space opens the linked note (FR-019).
	// With a rename handler (T021, FR-030) pointer clicks go through a
	// double-click gate: the first click still opens (after the window waits
	// out a possible second click), a second click within the window renames
	// in place instead. Keyboard activation stays immediate — the gate only
	// separates the two pointer gestures. A real drag never reaches here:
	// the engine suppresses the trailing click.
	const gate =
		rename === undefined
			? null
			: createDoubleClickGate({
					onSingle: () => openNote(targetPath),
					onDouble: () => {
						const headerEl = card.querySelector<HTMLElement>(
							'.usm-story-card-header',
						);
						if (headerEl !== null) {
							rename(headerEl);
						}
					},
				});
	card.setAttribute('role', 'button');
	card.setAttribute('tabindex', '0');
	card.addEventListener('click', (evt) => {
		if ((evt.target as Element).closest('.usm-inline-edit') !== null) {
			return;
		}
		if (gate === null) {
			openNote(targetPath);
		} else {
			gate.onClick(evt);
		}
	});
	card.addEventListener('keydown', (evt) => {
		if (evt.key === 'Enter' || evt.key === ' ') {
			evt.preventDefault();
			openNote(targetPath);
		}
	});

	// Drag wiring (T012, FR-012..FR-019). The engine owns the pointer
	// mechanics (ghost, slot highlight, auto-scroll, Escape-cancel,
	// interactive-element rejection). Interactive elements inside the card
	// never start the drag (FR-014, engine-enforced).
	if (drag !== undefined) {
		card.addClass('usm-draggable');
		startDrag({
			sourceEl: card,
			onDragMove: drag.onDragMove,
			onDragEnd: drag.onDragEnd,
			onDragCancel: drag.onDragCancel,
		});
	}

	return card;
}
