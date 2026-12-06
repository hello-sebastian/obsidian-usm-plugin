/**
 * English label dictionary (single locale for MVP).
 *
 * All user-facing strings MUST come from this dictionary — code never
 * hardcodes UI text (research R-09). The flat `Record<string, string>`
 * keyed by semantic string IDs is the agreed foundation for future
 * multilingual support (additional locale files in later iterations).
 */
export const en: Record<string, string> = {
	// "Unassigned" section label (per-level: column group / sub-column / row)
	'unassigned': 'Unassigned',

	// View display names (view-switch menu, FR-027)
	'view.board': 'USM board',
	'view.edit': 'Edit MD',
	'view.preview': 'View MD',

	// Dedicated view-switch button tooltip (FR-027, amended)
	'view.switch': 'Change view',

	// Settings tab (T021)
	'settings.debug-mode': 'Debug mode',
	'settings.debug-mode.desc':
		'Show rendering metrics (fps, story count, render time) on the map view.',

	// Debug panel labels (used by the debug/dev mode, FR-020)
	'debug.fps': 'FPS',
	'debug.stories': 'Stories',
	'debug.render': 'Render (ms)',

	// Broken-link placeholder card
	'card.broken': 'Missing note',

	// Adding objects (T011, US3) — button labels
	'add.story': 'Add story',
	'add.activity': 'Add activity',
	'add.task': 'Add task',
	'add.epic': 'Add epic',
	'add.release': 'Add release',

	// Context menu actions (T011, US4) — Edit/Split, Rename, Duplicate, Delete, Add
	'menu.edit': 'Edit',
	'menu.rename': 'Rename',
	'menu.duplicate': 'Duplicate',
	'menu.delete': 'Delete',
	'menu.add': 'Add',
	'menu.add-release': 'Add release',

	// Panning (T011, US10) — hint for the Space-panning affordance
	'panning.hint': 'Hold Space to pan the board',

	// Children-confirmation dialogs (T010, T022)
	'dialog.delete.title': 'Delete this object?',
	'dialog.delete.message':
		'Choose what happens to its children: delete them together with the object, or keep them by moving them to Unassigned.',
	'dialog.delete.with-contents': 'Delete with contents',
	'dialog.delete.keep-contents': 'Delete but keep contents',
	'dialog.duplicate.title': 'Duplicate this object?',
	'dialog.duplicate.message':
		'Choose what happens to its children: copy them together with the object, or create an empty copy.',
	'dialog.duplicate.empty': 'Duplicate empty',
	'dialog.duplicate.with-contents': 'Duplicate with contents',
	'dialog.cancel': 'Cancel',
};

/**
 * Resolve a semantic string ID to its English label.
 * Falls back to the ID itself when a key is missing so a missing
 * translation never renders as an empty string.
 */
export function t(id: string): string {
	return en[id] ?? id;
}
