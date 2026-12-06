/**
 * Context menu for board objects (T020, US4, research R-07).
 *
 * A `contextmenu` event on an object (right-click, two-finger touchpad
 * click, touch long-press) opens the native Obsidian `Menu` with the
 * action list for that object's type:
 *
 * - Story: Edit / Rename / Duplicate / Delete
 * - Epic, Task, Activity: Edit / Rename / Duplicate / Delete
 * - Release: Edit / Add release / Rename / Duplicate / Delete
 *
 * (FR-022's hierarchy "Add" menu action has no owning task yet — T018's
 * hover "+" button covers add; wiring a menu Add needs a plan decision.)
 *
 * Only actions whose handler the view supplies are rendered — Duplicate
 * with US7 (T024), Delete with US6 (T022) and Rename with US5 (T021), so
 * an unwired action never appears as a dead menu entry.
 *
 * The menu is built like `showViewSwitchMenu` in board-view.ts: items are
 * added BEFORE the menu is shown and `load()` runs first, otherwise
 * `showAtMouseEvent` positions an empty menu (nothing is displayed).
 */
import { Menu } from 'obsidian';
import { t } from './en';

/** The five board object kinds that carry a context menu (E-08). */
export type BoardObjectKind = 'story' | 'release' | 'activity' | 'task' | 'epic';

/** The object a context menu was opened on. */
export interface ContextMenuTarget {
	kind: BoardObjectKind;
	/** Vault path of the linked note (never the UNASSIGNED sentinel). */
	path: string;
	/** Current title (the value the rename flow starts from). */
	title: string;
}

/** One rendered menu action. */
export interface ContextMenuAction {
	id: string;
	label: string;
	icon?: string;
	onClick: () => void;
}

/**
 * The actions the view can supply for a target. An action is included
 * only when its handler is defined (see the module docstring).
 */
export interface ContextMenuHandlers {
	edit?: (target: ContextMenuTarget) => void;
	addRelease?: (target: ContextMenuTarget) => void;
	rename?: (target: ContextMenuTarget) => void;
	duplicate?: (target: ContextMenuTarget) => void;
	delete?: (target: ContextMenuTarget) => void;
}

/**
 * Build the per-type action list for `target` (pure — no DOM, no Obsidian
 * runtime). Order follows the spec (research R-07): Edit first, Add
 * release second for releases, then Rename, Duplicate and Delete last.
 */
export function buildObjectMenu(
	kind: BoardObjectKind,
	target: ContextMenuTarget,
	handlers: ContextMenuHandlers,
): ContextMenuAction[] {
	const actions: ContextMenuAction[] = [];
	if (handlers.edit !== undefined) {
		actions.push({
			id: 'edit',
			label: t('menu.edit'),
			icon: 'pencil',
			onClick: () => handlers.edit?.(target),
		});
	}
	if (kind === 'release' && handlers.addRelease !== undefined) {
		actions.push({
			id: 'add-release',
			label: t('menu.add-release'),
			icon: 'plus',
			onClick: () => handlers.addRelease?.(target),
		});
	}
	if (handlers.rename !== undefined) {
		actions.push({
			id: 'rename',
			label: t('menu.rename'),
			onClick: () => handlers.rename?.(target),
		});
	}
	if (handlers.duplicate !== undefined) {
		actions.push({
			id: 'duplicate',
			label: t('menu.duplicate'),
			icon: 'copy',
			onClick: () => handlers.duplicate?.(target),
		});
	}
	if (handlers.delete !== undefined) {
		actions.push({
			id: 'delete',
			label: t('menu.delete'),
			icon: 'trash',
			onClick: () => handlers.delete?.(target),
		});
	}
	return actions;
}

/**
 * Show the native context menu at the event position. `evt` must already
 * have been `preventDefault()`ed by the caller (the object's own
 * `contextmenu` listener).
 */
export function showObjectContextMenu(
	evt: MouseEvent,
	actions: ContextMenuAction[],
): void {
	const menu = new Menu();
	for (const action of actions) {
		menu.addItem((item) => {
			item.setTitle(action.label);
			if (action.icon !== undefined) {
				item.setIcon(action.icon);
			}
			item.onClick(action.onClick);
		});
	}
	menu.load();
	menu.showAtMouseEvent(evt);
}
