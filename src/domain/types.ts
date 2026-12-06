/**
 * Shared TypeScript interfaces for the User Story Map plugin.
 *
 * These are in-memory representations derived from Markdown files via
 * `app.metadataCache` (data-model.md E-01..E-07). The plugin owns no
 * persistent data — the only persisted state is the `debugMode` setting.
 *
 * Strict mode, no `any` (Constitution Principle III).
 */

/**
 * Reserved key used at any hierarchy level when a story is missing that
 * attribute (or a hierarchy note cannot be resolved). The renderer draws a
 * dedicated "Unassigned" section/column for it.
 *
 * NOTE: kept all-lowercase so that {@link normalizeKey} (which lower-cases
 * non-empty values) is idempotent on the sentinel — i.e.
 * `normalizeKey(UNASSIGNED) === UNASSIGNED`.
 */
export const UNASSIGNED = '__usm_unassigned__';

/**
 * Normalize a hierarchy text value to a display-hint key. The
 * case-insensitive grouping (e.g. `Login` and `login` grouping together)
 * describes the 001 text-value semantics; grid object identity is
 * path-based ({@link LabelledNote}.key = note targetPath), never this
 * normalized text — two notes whose titles differ only in case are
 * distinct objects (data-model E-06). A missing/empty value maps to the
 * reserved {@link UNASSIGNED} key.
 */
export function normalizeKey(value: string | null | undefined): string {
	if (value === null || value === undefined) {
		return UNASSIGNED;
	}
	const trimmed = value.trim();
	if (trimmed.length === 0) {
		return UNASSIGNED;
	}
	return trimmed.toLowerCase();
}

/**
 * Build the composite key for a grid cell:
 * `${activityKey}::${taskKey}::${epicKey}::${releaseKey}`.
 * The components are note identity keys — the resolved note targetPath,
 * or the reserved UNASSIGNED sentinel for missing levels.
 */
export function cellKey(
	activityKey: string,
	taskKey: string,
	epicKey: string,
	releaseKey: string,
): string {
	// shortcut: composite key uses '::' as separator — a vault path containing '::' would shift cell-key components; hardening needs a contract change (001 data model), revisit only if real paths collide.
	return `${activityKey}::${taskKey}::${epicKey}::${releaseKey}`;
}

/** Kind of a link in the board body (data-model.md E-07). */
export type LinkKind = 'story' | 'release' | 'activity' | 'task' | 'epic';

/**
 * Board-level configuration parsed from the board file frontmatter
 * (data-model.md E-01). The 001-era `usm-release-order` attribute is
 * removed entirely (clean break) — body order IS the display order.
 */
export interface BoardConfig {
	/** Gate for map rendering — only `true` activates the map view. */
	isBoard: boolean;
	/**
	 * Last-selected view type. `map` (default), `edit` or `preview`.
	 * Unknown values fall back to `map`.
	 */
	usmView: 'map' | 'edit' | 'preview';
}

/**
 * A single attribute value: either plain text or a wikilink.
 * A wikilink value (`linkPath` set) makes the value clickable.
 */
export interface AttributeValue {
	/** Display text of the value (link alias for wikilinks). */
	text: string;
	/** Resolved note path when the value is a wikilink. */
	linkPath?: string;
}

/**
 * Normalized story attributes (data-model.md E-02). Relations are wikilinks
 * to hierarchy notes. `activity` is derived through the epic→task→activity
 * chain and stored optionally — when stored it must match the derived value.
 */
export interface StoryAttributes {
	activity: AttributeValue | null;
	task: AttributeValue | null;
	epic: AttributeValue | null;
	release: AttributeValue | null;
}

/**
 * A story entry — one wikilink occurrence in the board body
 * (data-model.md E-02/E-07). Duplicates are distinct entries.
 */
export interface StoryEntry {
	/** Stable per-occurrence key (board file path + occurrence index). */
	id: string;
	/** Resolved note path; `null` for broken links. */
	targetPath: string | null;
	/** Display text of the wikilink (fallback for broken links). */
	displayText: string;
	/** Normalized relations (epic/task/release/activity — wikilinks). */
	attributes: StoryAttributes;
	/** Resolved via the title cascade (FR-009). */
	title: string;
	/** `true` when the wikilink resolves to no note. */
	isBroken: boolean;
	/**
	 * Line index of the wikilink inside the board file body (0-based).
	 * Captured by the parser at build time; the writer re-verifies the
	 * line still matches the entry before mutating (defensive).
	 */
	bodyLineIndex: number;
}

/**
 * A resolved hierarchy note (release/activity/task/epic) from the board
 * body (data-model.md E-03..E-06). `parentPath` is the resolved path of
 * the parent note: epic→task, task→activity; releases and activities are
 * top-level and carry `null`.
 */
export interface HierarchyNoteEntry {
	kind: 'release' | 'activity' | 'task' | 'epic';
	/** Resolved path of the note (always present — broken notes are excluded by the parser). */
	targetPath: string;
	/** Resolved title (cascade: title → first alias → file name). */
	title: string;
	/**
	 * Normalized title kept as a DISPLAY hint only — NOT object identity;
	 * identity is {@link targetPath} (data-model E-03/E-06).
	 */
	key: string;
	/** Resolved path of the parent note, or `null` for top-level/unknown. */
	parentPath: string | null;
	/**
	 * Line index of the wikilink inside the board file body (0-based).
	 * Captured by the parser at build time; the writer re-verifies the
	 * line still matches the entry before mutating (defensive).
	 */
	bodyLineIndex: number;
}

/** One entry of the derived board link list (data-model.md E-07). */
export interface BoardLinkEntry {
	index: number;
	kind: LinkKind;
	targetPath: string | null;
	displayText: string;
	isBroken: boolean;
}

/**
 * A grid entry that carries both the display label and the object
 * identity of a hierarchy note: `label` is the display title (or the
 * UNASSIGNED sentinel label), `key` is the note's targetPath (or the
 * UNASSIGNED sentinel for the sentinel row/column). Identity is the
 * path, never the label — two notes sharing a display title are
 * distinct entries (data-model E-03/E-06).
 */
export interface LabelledNote {
	/** Display title (or the UNASSIGNED sentinel label). */
	label: string;
	/** Note targetPath (or the UNASSIGNED sentinel key). */
	key: string;
}

/**
 * One Task (second-level column group) inside an Activity group.
 * `epics` are the leaf column entries, in body order.
 */
export interface TaskGroup {
	/** Task entry: display label + note path identity (or UNASSIGNED). */
	task: LabelledNote;
	/** Epic entries (or the UNASSIGNED sentinel), ordered by body order. */
	epics: LabelledNote[];
}

/**
 * Top-level column group (Activity). `tasks` are ordered by first
 * appearance in the body (consecutive grouping by note path).
 */
export interface ColumnGroup {
	/** Activity entry: display label + note path identity (or UNASSIGNED). */
	activity: LabelledNote;
	/** Nested Task level, in body order. */
	tasks: TaskGroup[];
}

/**
 * The in-memory grid model built from the parsed board (stories +
 * hierarchy notes). Rebuilt from scratch on every (debounced) update event.
 */
export interface GridModel {
	/** Column hierarchy, ordered by epic body order (consecutive grouping). */
	activities: ColumnGroup[];
	/**
	 * Release rows in body order — one entry per release note (no title
	 * dedup), with the UNASSIGNED row first when any story lacks a
	 * release.
	 */
	releases: LabelledNote[];
	/**
	 * Cell contents keyed by `${activityKey}::${taskKey}::${epicKey}::${releaseKey}`.
	 */
	cells: Map<string, StoryEntry[]>;
	/** Per-level flags: does an Unassigned section exist at that level? */
	unassigned: {
		activity: boolean;
		task: boolean;
		epic: boolean;
		release: boolean;
	};
	/**
	 * Level presence (T026, FR-055–FR-057): does the board carry at least
	 * one resolved note of each hierarchy level? The renderer shows the
	 * empty-state button of the first level without a note. Computed from
	 * the board's hierarchy notes — release notes are not a level.
	 */
	levels: {
		activity: boolean;
		task: boolean;
		epic: boolean;
	};
}
