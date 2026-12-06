/**
 * Map renderer (Iteration 2 — section-based layout, T003).
 *
 * Renders a {@link GridModel} into the board view's map container
 * (`.usm-board-map`, `overflow: auto` on both axes) as a section-based
 * layout (research R-17, R-18, R-19, R-22; data-model.md V-01):
 *
 * - a sticky column-header block (`.usm-board-header`) — a CSS Grid with
 *   three rows (Activity / Task / Epic). The row elements
 *   (`.usm-header-row--*`) are `display: contents` (styles.css), so the
 *   header cells are the grid items: Activity cells span their Task
 *   children's columns, Task cells span their Epic children's columns,
 *   Epic cells are leaf columns (FR-005);
 * - a vertical stack (`.usm-board-releases`) of release sections — one
 *   `section.usm-release` per release row, with the UNASSIGNED release row
 *   rendered FIRST (R-22). Each section has a horizontal
 *   `.usm-release-header` (release title, wikilink-capable per FR-007) and
 *   a `.usm-release-body > .usm-release-grid` holding one
 *   `.usm-epic-column > .usm-epic-column-cards` per Epic leaf column
 *   (FR-008, SC-002);
 * - every grid (the header block and all section grids) carries the
 *   identical inline `--usm-grid-cols` custom property
 *   (`repeat(N, var(--usm-col-w))`, N = number of Epic leaf columns), so
 *   columns align across the header and all sections by construction —
 *   no JS geometry (R-18).
 *
 * The previous single-grid layout (one `.usm-board-grid` with a sticky
 * left release column) is removed: the release header is no longer a
 * sticky column but a horizontal section header (US7, US8).
 *
 * Preserved from the MVP:
 * - text-node insertion for all note-derived strings (FR-016) — never
 *   via `innerHTML`, so note content can never execute as markup;
 * - wikilink header clickability (FR-007): a wikilink value makes the
 *   header a clickable, keyboard-accessible link that opens the linked
 *   note; a plain-text value renders as an inert visual label;
 * - "Unassigned" headers (FR-011): the UNASSIGNED sentinel gets the
 *   `usm-header-unassigned` class (dashed border, muted text) and renders
 *   as the i18n "Unassigned" label;
 * - broken-link placeholder cards (R-11) and story-card click-to-open
 *   (FR-019) via `story-card.ts`;
 * - read-only behavior (FR-015, FR-017): the renderer emits no editing
 *   affordances — the only interactive elements are the navigation
 *   affordances (clickable wikilink headers and story cards that open
 *   their note in the standard view).
 */
import { setIcon } from 'obsidian';
import type { GridModel, LabelledNote, StoryEntry } from '../domain/types';
import { UNASSIGNED, cellKey } from '../domain/types';
import { t } from './en';
import { createStoryCard } from './story-card';
import type { ContextMenuTarget } from './context-menu';
import { createDoubleClickGate } from './inline-edit';
import { startDrag, type DragMode, type DragMoveInfo, type SlotHighlight, type SlotHighlightKind } from './drag-drop';

/** The four header levels that can carry a wikilink value (FR-007). */
type HeaderLevel = 'activity' | 'task' | 'epic' | 'release';

/**
 * Slot reported for a story drag (T012). Carries the engine-visible
 * highlight geometry plus the target cell key and the insertion boundary
 * (0..n, pre-drop display order of the target cell, including the dragged
 * story when it lives in that cell).
 */
export interface StorySlot {
	kind: SlotHighlightKind;
	orientation: 'horizontal';
	rect: DOMRect;
	edge: 'top';
	cellKey: string;
	boundary: number;
}

/** Called by the renderer on a story-drop (T012). `mode` is the drag's
 *  move/copy mode (T024: Alt-drag copies). */
export type StoryDropCallback = (
	entry: StoryEntry,
	sourceCellKey: string,
	targetCellKey: string,
	boundary: number,
	mode?: DragMode,
	// Returns a promise when the move is in flight — the drag engine keeps
	// the source dimmed (FR-007) until it settles.
) => void | Promise<void>;

/**
 * One flattened leaf column of the grid: an epic under a task under an
 * activity. The keys are the notes' identity paths (targetPath, or the
 * UNASSIGNED sentinel) — they are how the renderer maps a header cell to
 * this column and how cell keys are composed (labels are unique per key
 * because keys are note identities, data-model E-06).
 */
export interface EpicColumnInfo {
	activityKey: string;
	taskKey: string;
	epicKey: string;
}

/** Internal alias — the flattened column list (T013). */
type EpicColumn = EpicColumnInfo;

/**
 * Slot reported for an epic drag (T013): a vertical 3px accent line
 * between two leaf epic columns, plus the insertion boundary
 * (0..n, pre-drop display order of the leaf columns, including the dragged
 * epic) and the column the pointer is over.
 */
export interface EpicSlot extends SlotHighlight {
	boundary: number;
	targetColumn: EpicColumnInfo;
}

/** Called by the renderer on an epic-drop (T013). `mode` is the drag's
 *  move/copy mode (T024: Alt-drag copies). */
export type EpicDropCallback = (
	sourcePath: string,
	sourceBoundary: number,
	targetBoundary: number,
	targetColumn: EpicColumnInfo,
	mode?: DragMode,
	// Returns a promise when the move is in flight (FR-007 dim hold).
) => void | Promise<void>;

/**
 * One flattened task header cell of the grid: a task under an activity.
 */
export interface TaskInfo {
	activityKey: string;
	taskKey: string;
}

/**
 * Slot reported for a task drag (T014): a vertical 3px accent line at the
 * left or right edge of the task's header cell, plus the insertion boundary
 * (0..n, pre-drop display order of the flattened task cells, including the
 * dragged task) and the activity the pointer is over.
 */
export interface TaskSlot extends SlotHighlight {
	boundary: number;
	targetActivityKey: string;
	targetTaskKey: string;
}

/** Called by the renderer on a task-drop (T014). `mode` is the drag's
 *  move/copy mode (T024: Alt-drag copies). */
export type TaskDropCallback = (
	sourcePath: string,
	sourceBoundary: number,
	targetBoundary: number,
	targetColumn: TaskInfo,
	mode?: DragMode,
	// Returns a promise when the move is in flight (FR-007 dim hold).
) => void | Promise<void>;

/**
 * One flattened activity header cell of the grid.
 */
export interface ActivityInfo {
	activityKey: string;
}

/**
 * Slot reported for an activity drag (T015): a vertical 3px accent line at
 * the left or right edge of the activity's header cell, plus the insertion
 * boundary (0..n, pre-drop display order of the flattened activity cells,
 * including the dragged activity).
 */
export interface ActivitySlot extends SlotHighlight {
	boundary: number;
	targetActivityKey: string;
}

/** Called by the renderer on an activity-drop (T015). `mode` is the
 *  drag's move/copy mode (T024: Alt-drag copies). */
export type ActivityDropCallback = (
	sourcePath: string,
	sourceBoundary: number,
	targetBoundary: number,
	targetColumn: ActivityInfo,
	mode?: DragMode,
	// Returns a promise when the move is in flight (FR-007 dim hold).
) => void | Promise<void>;

/**
 * Slot reported for a release drag (T016): a horizontal accent line
 * between two release sections, plus the insertion boundary
 * (0..n, pre-drop display order of the non-UNASSIGNED release rows,
 * including the dragged release).
 */
export interface ReleaseSlot extends SlotHighlight {
	boundary: number;
}

/** Called by the renderer on a release-drop (T016). `mode` is the drag's
 *  move/copy mode (T024: Alt-drag copies). */
export type ReleaseDropCallback = (
	sourcePath: string,
	sourceBoundary: number,
	targetBoundary: number,
	mode?: DragMode,
	// Returns a promise when the move is in flight (FR-007 dim hold).
) => void | Promise<void>;

/**
 * Target info passed to the story-add callback (T017). The keys are the
 * notes' identity paths (targetPath, or the UNASSIGNED sentinel).
 */
export interface AddStoryInfo {
	activityKey: string;
	taskKey: string;
	epicKey: string;
	releaseKey: string;
}

/**
 * Renders a {@link GridModel} into a scroll container as a section-based
 * layout (sticky column-header block + one grid per release section).
 */
export class BoardRenderer {
	private readonly containerEl: HTMLElement;

	/** Opens a note by its resolved path (provided by the view, FR-007). */
	private readonly openLink: (linkPath: string) => void;

	/** Called when a story is dropped into a target cell (T012). */
	private readonly onStoryDrop: StoryDropCallback | undefined;

	/** Called when an epic is dropped into a target position (T013). */
	private readonly onEpicDrop: EpicDropCallback | undefined;

	/** Called when a task is dropped into a target position (T014). */
	private readonly onTaskDrop: TaskDropCallback | undefined;

	/** Called when an activity is dropped into a target position (T015). */
	private readonly onActivityDrop: ActivityDropCallback | undefined;

	/** Called when a release is dropped into a target position (T016). */
	private readonly onReleaseDrop: ReleaseDropCallback | undefined;

	/** Called when a story-add button is clicked (T017). */
	private readonly onAddStory: ((info: AddStoryInfo) => void) | undefined;

	/** Called when a hierarchy add button is clicked (T018 hover "+",
	 *  T026 empty-state button — `sourcePath` is null for the latter). */
	private readonly onAddHierarchy:
		| ((level: 'activity' | 'task' | 'epic', sourcePath: string | null) => void)
		| undefined;

	/** Called when the release add button is clicked (T019). */
	private readonly onAddRelease: ((afterReleasePath: string | null) => void) | undefined;

	/**
	 * Called on an object's `contextmenu` event (T020, US4): the view builds
	 * and shows the typed native menu. `titleEl` is the element carrying the
	 * object's title (a header label span or a story-card header) — the
	 * inline-rename target for the menu's Rename action (T021). Undefined →
	 * headers/cards are inert for right-click (the container-level
	 * suppressor still applies).
	 */
	private readonly onContextMenu:
		| ((evt: MouseEvent, target: ContextMenuTarget, titleEl: HTMLElement) => void)
		| undefined;

	/**
	 * Called when an object is double-clicked for inline rename (T021,
	 * FR-030): `titleEl` is the element whose content the inline editor
	 * replaces. Undefined → clicks open notes immediately, with no rename
	 * gate (the perf harness renders without one).
	 */
	private readonly onObjectRename:
		| ((target: ContextMenuTarget, titleEl: HTMLElement) => void)
		| undefined;

	/** Flattened leaf columns of the last render (T013); set by `render`. */
	private renderedColumns: EpicColumnInfo[] = [];

	/**
	 * Per-render registry of rendered cards → {entry, sourceCellKey}.
	 * Keeps the per-card drag wiring closure-free (the renderer is rebuilt
	 * on every update, so the map is rebuilt too).
	 */
	private readonly cardOps = new Map<
		HTMLElement,
		{ entry: StoryEntry; sourceCellKey: string }
	>();

	/**
	 * Per-render registry of draggable epic headers → {targetPath,
	 * sourceBoundary}. Keeps the per-header drag wiring closure-free.
	 */
	private readonly epicCellOps = new Map<
		HTMLElement,
		{ targetPath: string; sourceBoundary: number }
	>();

	/** Stable drag-move handler shared by every card (T012). */
	private readonly onDragMove = (info: DragMoveInfo) => {
		return computeStorySlot(this.containerEl, info.x, info.y);
	};

	/** Stable drag-end handler shared by every card (T012). */
	private readonly onDragEnd = (info: DragMoveInfo) => {
		const op = this.cardOps.get(info.sourceEl);
		if (op === undefined) {
			return;
		}
		const slot = computeStorySlot(this.containerEl, info.x, info.y);
		if (slot !== null) {
			return this.onStoryDrop?.(op.entry, op.sourceCellKey, slot.cellKey, slot.boundary, info.mode);
		}
	};

	/** Stable drag config handed to every card (T012). */
	private readonly cardDrag = {
		onDragMove: this.onDragMove,
		onDragEnd: this.onDragEnd,
	};

	/** Stable drag-move handler shared by every epic header (T013). */
	private readonly onEpicDragMove = (info: DragMoveInfo) => {
		return computeEpicSlot(this.containerEl, info.x, info.y, this.renderedColumns);
	};

	/** Stable drag-end handler shared by every epic header (T013). */
	private readonly onEpicDragEnd = (info: DragMoveInfo) => {
		const op = this.epicCellOps.get(info.sourceEl);
		if (op === undefined) {
			return;
		}
		const slot = computeEpicSlot(this.containerEl, info.x, info.y, this.renderedColumns);
		if (slot !== null) {
			return this.onEpicDrop?.(op.targetPath, op.sourceBoundary, slot.boundary, slot.targetColumn, info.mode);
		}
	};

	/** Stable drag config handed to every epic header (T013). */
	private readonly epicDrag = {
		onDragMove: this.onEpicDragMove,
		onDragEnd: this.onEpicDragEnd,
	};

	/** Flattened header cells of the last render (T014); set by `render`. */
	private renderedTasks: TaskInfo[] = [];

	/**
	 * Per-render registry of draggable task headers → {targetPath,
	 * sourceBoundary}. Keeps the per-header drag wiring closure-free.
	 */
	private readonly taskCellOps = new Map<
		HTMLElement,
		{ targetPath: string; sourceBoundary: number }
	>();

	/** Stable drag-move handler shared by every task header (T014). */
	private readonly onTaskDragMove = (info: DragMoveInfo) => {
		return computeTaskSlot(this.containerEl, info.x, info.y, this.renderedTasks);
	};

	/** Stable drag-end handler shared by every task header (T014). */
	private readonly onTaskDragEnd = (info: DragMoveInfo) => {
		const op = this.taskCellOps.get(info.sourceEl);
		if (op === undefined) {
			return;
		}
		const slot = computeTaskSlot(this.containerEl, info.x, info.y, this.renderedTasks);
		if (slot !== null) {
			return this.onTaskDrop?.(op.targetPath, op.sourceBoundary, slot.boundary, {
				activityKey: slot.targetActivityKey,
				taskKey: slot.targetTaskKey,
			}, info.mode);
		}
	};

	/** Stable drag config handed to every task header (T014). */
	private readonly taskDrag = {
		onDragMove: this.onTaskDragMove,
		onDragEnd: this.onTaskDragEnd,
	};

	/** Flattened header cells of the last render (T015); set by `render`. */
	private renderedActivities: ActivityInfo[] = [];

	/**
	 * Per-render registry of draggable activity headers → {targetPath,
	 * sourceBoundary}. Keeps the per-header drag wiring closure-free.
	 */
	private readonly activityCellOps = new Map<
		HTMLElement,
		{ targetPath: string; sourceBoundary: number }
	>();

	/** Stable drag-move handler shared by every activity header (T015). */
	private readonly onActivityDragMove = (info: DragMoveInfo) => {
		return computeActivitySlot(this.containerEl, info.x, info.y, this.renderedActivities);
	};

	/** Stable drag-end handler shared by every activity header (T015). */
	private readonly onActivityDragEnd = (info: DragMoveInfo) => {
		const op = this.activityCellOps.get(info.sourceEl);
		if (op === undefined) {
			return;
		}
		const slot = computeActivitySlot(this.containerEl, info.x, info.y, this.renderedActivities);
		if (slot !== null) {
			return this.onActivityDrop?.(op.targetPath, op.sourceBoundary, slot.boundary, {
				activityKey: slot.targetActivityKey,
			}, info.mode);
		}
	};

	/** Stable drag config handed to every activity header (T015). */
	private readonly activityDrag = {
		onDragMove: this.onActivityDragMove,
		onDragEnd: this.onActivityDragEnd,
	};

	/**
	 * Per-render registry of draggable release headers → {sourcePath,
	 * sourceBoundary}. Keeps the per-header drag wiring closure-free.
	 */
	private readonly releaseCellOps = new Map<
		HTMLElement,
		{ sourcePath: string; sourceBoundary: number }
	>();

	/** Stable drag-move handler shared by every release header (T016). */
	private readonly onReleaseDragMove = (info: DragMoveInfo) => {
		return computeReleaseSlot(this.containerEl, info.x, info.y);
	};

	/** Stable drag-end handler shared by every release header (T016). */
	private readonly onReleaseDragEnd = (info: DragMoveInfo) => {
		const op = this.releaseCellOps.get(info.sourceEl);
		if (op === undefined) {
			return;
		}
		const slot = computeReleaseSlot(this.containerEl, info.x, info.y);
		if (slot !== null) {
			return this.onReleaseDrop?.(op.sourcePath, op.sourceBoundary, slot.boundary, info.mode);
		}
	};

	/**
	 * @param containerEl The map scroll container (`.usm-board-map`),
	 *   which already has `overflow: auto` on both axes (research R-04).
	 * @param openLink Callback that opens a note by its resolved path. Used
	 *   to make wikilink attribute headers clickable (FR-007). When omitted,
	 *   wikilink headers still render but are inert (no-op on activation).
	 * @param onStoryDrop Callback for story-drop (T012). When omitted, story
	 *   cards still render but are not draggable.
	 * @param onEpicDrop Callback for epic-drop (T013). When omitted, epic
	 *   headers still render but are not draggable.
	 * @param onTaskDrop Callback for task-drop (T014). When omitted, task
	 *   headers still render but are not draggable.
	 * @param onActivityDrop Callback for activity-drop (T015). When omitted,
	 *   activity headers still render but are not draggable.
	 * @param onReleaseDrop Callback for release-drop (T016). When omitted,
	 *   release headers still render but are not draggable.
	 */
	constructor(
		containerEl: HTMLElement,
		openLink?: (linkPath: string) => void,
		onStoryDrop?: StoryDropCallback,
		onEpicDrop?: EpicDropCallback,
		onTaskDrop?: TaskDropCallback,
		onActivityDrop?: ActivityDropCallback,
		onReleaseDrop?: ReleaseDropCallback,
		onAddStory?: (info: AddStoryInfo) => void,
		onAddHierarchy?: (
			level: 'activity' | 'task' | 'epic',
			sourcePath: string | null,
		) => void,
		onAddRelease?: (afterReleasePath: string | null) => void,
		onContextMenu?: (
			evt: MouseEvent,
			target: ContextMenuTarget,
			titleEl: HTMLElement,
		) => void,
		onObjectRename?: (
			target: ContextMenuTarget,
			titleEl: HTMLElement,
		) => void,
	) {
		this.containerEl = containerEl;
		this.openLink = openLink ?? (() => {});
		this.onStoryDrop = onStoryDrop;
		this.onEpicDrop = onEpicDrop;
		this.onTaskDrop = onTaskDrop;
		this.onActivityDrop = onActivityDrop;
		this.onReleaseDrop = onReleaseDrop;
		this.onAddStory = onAddStory;
		this.onAddHierarchy = onAddHierarchy;
		this.onAddRelease = onAddRelease;
		this.onContextMenu = onContextMenu;
		this.onObjectRename = onObjectRename;
	}

	/**
	 * Render the grid model into the container, replacing any previous
	 * render. The model is rebuilt from scratch on every (debounced)
	 * update, so a full re-render is the expected path (research R-03).
	 */
	render(model: GridModel): void {
		this.containerEl.empty();
		const board = this.containerEl.createDiv({ cls: 'usm-board' });
		const epicColumns = this.flattenEpicColumns(model);
		this.renderedColumns = epicColumns;
		const taskList: TaskInfo[] = [];
		const activityList: ActivityInfo[] = [];
		for (const activity of model.activities) {
			const activityKey = activity.activity.key;
			activityList.push({ activityKey });
			for (const task of activity.tasks) {
				taskList.push({ activityKey, taskKey: task.task.key });
			}
		}
		this.renderedTasks = taskList;
		this.renderedActivities = activityList;
		// Empty-state buttons (T026) sit at the top of the board — the
		// position of the first object of the first empty level.
		this.renderEmptyStateButton(board, model);
		// The shared grid template (R-18): every grid (the header block and
		// all section grids) uses the identical column template so columns
		// align across the header and all sections by construction. The
		// fixed column width (--usm-col-w) is defined in styles.css so a
		// mobile media query can shrink it for small screens without
		// changing this geometry logic. One track per epic column plus one
		// placeholder track per empty hierarchy group (FR-068): a task
		// without epics spans one track, an activity without tasks one.
		let totalTracks = 0;
		for (const activity of model.activities) {
			if (activity.tasks.length === 0) {
				totalTracks += 1;
				continue;
			}
			for (const task of activity.tasks) {
				totalTracks += task.epics.length > 0 ? task.epics.length : 1;
			}
		}
		const gridCols =
			totalTracks > 0
				? `repeat(${totalTracks}, var(--usm-col-w))`
				: 'var(--usm-col-w)';
		// The header block renders whenever any group exists — including a
		// board carrying only empty hierarchy groups (FR-068).
		if (model.activities.length > 0) {
			this.renderHeaderBlock(board, model, gridCols);
		}
		// The release sections render without epic columns too: a board
		// carrying only release links shows its rows with the add button
		// below the last one (Q9); a truly empty board renders just the
		// button (T019).
		this.renderReleaseSections(board, model, epicColumns, gridCols);
	}

	/**
	 * Build the sticky column-header block: a CSS Grid with three rows
	 * (Activity / Task / Epic). The row elements are `display: contents`
	 * (styles.css), so the header cells are the grid items and span their
	 * children's columns via `--usm-col` (FR-005).
	 */
	private renderHeaderBlock(
		board: HTMLElement,
		model: GridModel,
		gridCols: string,
	): void {
		const header = board.createDiv({ cls: 'usm-board-header' });
		header.setCssProps({ '--usm-grid-cols': gridCols });

		// Row 1: Activity cells span their Task children's Epic columns.
		const activityRow = header.createDiv({
			cls: 'usm-header-row--activity',
		});
		let activityIndex = 0;
		for (const activity of model.activities) {
			// An empty activity (no tasks) or empty task (no epics) still
			// occupies one placeholder track so its cell stays visible
			// (FR-068); the span tiles the shared gridCols template exactly.
			const span =
				activity.tasks.length === 0
					? 1
					: activity.tasks.reduce(
							(sum, task) =>
								sum + (task.epics.length > 0 ? task.epics.length : 1),
							0,
						);
			const cell = activityRow.createDiv({
				cls: 'usm-header-cell--activity',
			});
			cell.setCssProps({ '--usm-col': `span ${span}`, '--usm-row': '1' });
			this.renderHeaderContent(cell, 'activity', activity.activity);
			this.wireActivityDrag(cell, activity.activity, activityIndex);
			activityIndex += 1;
		}

		// Row 2: Task cells span their Epic children's columns (one
		// placeholder track when a task has no epics — FR-068).
		const taskRow = header.createDiv({ cls: 'usm-header-row--task' });
		let taskIndex = 0;
		for (const activity of model.activities) {
			for (const task of activity.tasks) {
				const cell = taskRow.createDiv({ cls: 'usm-header-cell--task' });
				cell.setCssProps({
					'--usm-col': `span ${task.epics.length > 0 ? task.epics.length : 1}`,
					'--usm-row': '2',
				});
				this.renderHeaderContent(cell, 'task', task.task);
				this.wireTaskDrag(cell, task.task, taskIndex);
				taskIndex += 1;
			}
		}

		// Row 3: Epic cells are leaf columns (one column each).
		const epicRow = header.createDiv({ cls: 'usm-header-row--epic' });
		let epicIndex = 0;
		for (const activity of model.activities) {
			for (const task of activity.tasks) {
				for (const epic of task.epics) {
					const cell = epicRow.createDiv({ cls: 'usm-header-cell--epic' });
					cell.setCssProps({ '--usm-col': 'span 1', '--usm-row': '3' });
					this.renderHeaderContent(cell, 'epic', epic);
					this.wireEpicDrag(cell, epic, epicIndex);
					epicIndex += 1;
				}
			}
		}
	}

	/**
	 * Build the vertical stack of release sections (one per release row).
	 * The UNASSIGNED release row is rendered FIRST (R-22); the remaining
	 * rows keep their `GridModel` order (FR-006). Each section has a
	 * horizontal header and a grid of Epic leaf columns; a release row
	 * with no stories renders an empty grid without an error — reachable
	 * on a real board carrying release links but no stories yet (e.g.
	 * right after the first "+ Add release", Q9).
	 */
	private renderReleaseSections(
		board: HTMLElement,
		model: GridModel,
		epicColumns: EpicColumn[],
		gridCols: string,
	): void {
		const releases = board.createDiv({ cls: 'usm-board-releases' });
		const orderedReleases = [
			...model.releases.filter((release) => release.key === UNASSIGNED),
			...model.releases.filter((release) => release.key !== UNASSIGNED),
		];

		// Keys are note identities (targetPath), unique per entry — the
		// position among the non-UNASSIGNED entries is the release index.
		const nonUnassigned = orderedReleases.filter((r) => r.key !== UNASSIGNED);
		for (const release of orderedReleases) {
			const section = releases.createEl('section', { cls: 'usm-release' });
			const releaseIndex =
				release.key === UNASSIGNED ? -1 : nonUnassigned.indexOf(release);
			if (releaseIndex >= 0) {
				section.setAttribute('data-usm-release-index', String(releaseIndex));
			}
			this.renderReleaseHeader(section, release, releaseIndex);

			const body = section.createDiv({ cls: 'usm-release-body' });
			const grid = body.createDiv({ cls: 'usm-release-grid' });
			grid.setCssProps({ '--usm-grid-cols': gridCols });

			const releaseKey = release.key;
			epicColumns.forEach((epicColumn, columnIndex) => {
				const column = grid.createDiv({ cls: 'usm-epic-column' });
				column.setCssProps({ '--usm-col': `${columnIndex + 1}` });
				const cards = column.createDiv({ cls: 'usm-epic-column-cards' });
				const key = cellKey(
					epicColumn.activityKey,
					epicColumn.taskKey,
					epicColumn.epicKey,
					releaseKey,
				);
				column.setAttribute('data-usm-cell-key', key);
				const entries = model.cells.get(key);
				if (entries !== undefined) {
					for (const entry of entries) {
						this.renderCard(cards, entry, key);
					}
				}
				// "+ Add story" button rendered full-width directly below the cards (T017).
				if (this.onAddStory !== undefined) {
					const addBtn = column.createEl('button', { cls: 'usm-add-story-btn' });
					addBtn.createSpan({ cls: 'usm-add-icon' });
					setIcon(addBtn.firstElementChild as HTMLElement, 'plus');
					addBtn.appendChild(document.createTextNode(' ' + t('add.story')));
					addBtn.addEventListener('click', (evt) => {
						evt.stopPropagation();
						this.onAddStory?.({
							activityKey: epicColumn.activityKey,
							taskKey: epicColumn.taskKey,
							epicKey: epicColumn.epicKey,
							releaseKey,
						});
					});
				}
			});
		}
		this.renderReleaseAddButton(releases);
	}

	/**
	 * The "+ Add release" button below the last release (T019); always
	 * rendered so the first release can be added on an empty board.
	 */
	private renderReleaseAddButton(releases: HTMLElement): void {
		if (this.onAddRelease === undefined) {
			return;
		}
		const btn = releases.createEl('button', { cls: 'usm-add-release-btn' });
		btn.createSpan({ cls: 'usm-add-icon' });
		setIcon(btn.firstElementChild as HTMLElement, 'plus');
		btn.appendChild(document.createTextNode(' ' + t('add.release')));
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.onAddRelease?.(null);
		});
	}

	/**
	 * Empty-state button (T026, FR-055–FR-057): the first hierarchy level
	 * with no note on the board gets its "+ Add" button at the top of the
	 * board — the position of the first object of that level. The ladder
	 * (activity → task → epic) implements US9's build-from-empty flow: a
	 * level's button appears once the levels above it carry notes. The
	 * trigger is note presence per level, not per parent: a childless
	 * activity/task renders as an empty header group (FR-068), but the
	 * ladder stays board-level — it marks the first empty level, not a
	 * per-parent position. The release
	 * level keeps its own always-rendered button (T019, FR-058).
	 */
	private renderEmptyStateButton(
		board: HTMLElement,
		model: GridModel,
	): void {
		if (this.onAddHierarchy === undefined) {
			return;
		}
		const levels = model.levels;
		const level = (['activity', 'task', 'epic'] as const).find(
			(l) => !levels[l],
		);
		if (level === undefined) {
			return;
		}
		const btn = board.createEl('button', { cls: 'usm-add-level-btn' });
		btn.createSpan({ cls: 'usm-add-icon' });
		setIcon(btn.firstElementChild as HTMLElement, 'plus');
		btn.appendChild(document.createTextNode(' ' + t(`add.${level}`)));
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.onAddHierarchy?.(level, null);
		});
	}

	/**
	 * Build a release section's horizontal header: the release title
	 * (text node, sanitized; wikilink-capable per FR-007).
	 */
	private renderReleaseHeader(
		section: HTMLElement,
		release: LabelledNote,
		releaseIndex: number = -1,
		collapsed: boolean = false,
	): void {
		const header = section.createDiv({ cls: 'usm-release-header' });
		// "Unassigned" release section (FR-011): mark the header itself so
		// the stylesheet can render a dedicated, visually distinct section
		// (dashed top divider, muted title) without a full-box border on
		// the title element.
		if (release.key === UNASSIGNED) {
			header.addClass('usm-release-header--unassigned');
		}
		// Reserved release toggle (FR-034, R-21): a visible chevron that is
		// structurally present but inert — no click handler, no
		// aria-expanded, aria-hidden + tabindex=-1 so it is skipped by
		// assistive tech and keyboard navigation. Collapse/expand is a
		// future feature; the button is its structural home. The Figma
		// design carries both states (chevron-down = expanded, chevron-right
		// = collapsed); `collapsed` selects the chevron, expanded by default.
		const toggle = header.createEl('button', { cls: 'usm-release-toggle' });
		toggle.setAttribute('aria-hidden', 'true');
		toggle.setAttribute('tabindex', '-1');
		setIcon(toggle, collapsed ? 'chevron-right' : 'chevron-down');
		const title = header.createDiv({ cls: 'usm-release-title' });
		this.renderHeaderContent(title, 'release', release);
		if (releaseIndex >= 0) {
			this.wireReleaseDrag(title, release, releaseIndex);
		}
	}

	/**
	 * Wire release drag & drop on the release title bar (T016). The title
	 * bar is draggable only when it resolves to a real note — the
	 * UNASSIGNED sentinel is never draggable. The engine allows the source
	 * itself to be interactive (role=button); interactive elements inside
	 * it (e.g. buttons) never start a drag.
	 */
	private wireReleaseDrag(
		title: HTMLElement,
		release: LabelledNote,
		index: number,
	): void {
		if (this.onReleaseDrop === undefined) {
			return;
		}
		// The entry key IS the note path (UNASSIGNED → inert).
		const linkPath = release.key === UNASSIGNED ? undefined : release.key;
		if (linkPath === undefined) {
			return;
		}
		title.setAttribute('data-usm-path', linkPath);
		title.addClass('usm-draggable');
		this.releaseCellOps.set(title, { sourcePath: linkPath, sourceBoundary: index });
		startDrag({
			sourceEl: title,
			onDragMove: this.onReleaseDragMove,
			onDragEnd: this.onReleaseDragEnd,
		});
	}

	/**
	 * Flatten the Activity → Task → Epic hierarchy into the ordered list
	 * of leaf (Epic) columns. Each level's key is the note's identity path
	 * ({@link LabelledNote}.key — targetPath, or the UNASSIGNED sentinel),
	 * so two notes sharing a display title stay distinct columns
	 * (data-model E-06).
	 */
	private flattenEpicColumns(model: GridModel): EpicColumn[] {
		const columns: EpicColumn[] = [];
		for (const activity of model.activities) {
			const activityKey = activity.activity.key;
			for (const task of activity.tasks) {
				const taskKey = task.task.key;
				for (const epic of task.epics) {
					columns.push({
						activityKey,
						taskKey,
						epicKey: epic.key,
					});
				}
			}
		}
		return columns;
	}

	/**
	 * Map a model label to its display text: the reserved UNASSIGNED
	 * sentinel renders as the i18n "Unassigned" label (FR-011); all other
	 * labels are shown verbatim (original first-appearance casing).
	 */
	private displayLabel(label: string): string {
		return label === UNASSIGNED ? t('unassigned') : label;
	}

	/**
	 * Fill a header element with its content (FR-007). When the entry
	 * resolves to a note (its key is a note path — not the UNASSIGNED
	 * sentinel), the header becomes a clickable, keyboard-accessible link
	 * that opens the linked note. Otherwise it renders as an inert visual
	 * label.
	 *
	 * Used for the column-header cells (Activity / Task / Epic) and the
	 * release section titles. The element's grid placement (if any) is set
	 * by the caller; this only fills the content and, for wikilinks, wires
	 * up the interaction.
	 */
	private renderHeaderContent(
		headerEl: HTMLElement,
		level: HeaderLevel,
		entry: LabelledNote,
	): void {
		// The entry key IS the note path (UNASSIGNED → inert, no link).
		const linkPath = entry.key === UNASSIGNED ? undefined : entry.key;
		// Hierarchy cells (Activity / Task / Epic) wrap their label in the
		// bordered inner element (Figma "Top instance header"): the cell is
		// a transparent flex row that spans the columns, the inner is the
		// visible pill, and the add button renders as a sibling AFTER the
		// inner (after the pill) so the header shrinks to make room for it.
		// The release level renders the label directly in the title element.
		const hierarchy = level !== 'release';
		const content = hierarchy
			? headerEl.createDiv({ cls: 'usm-header-inner' })
			: headerEl;
		// "Unassigned" section header (FR-011): mark it so the stylesheet
		// can render a dedicated, visually distinct section (dashed border,
		// muted text). UNASSIGNED headers are always inert. The release
		// level is handled by the release header's own modifier class (see
		// renderReleaseHeader) so the title does not inherit a full-box
		// dashed border.
		if (entry.label === UNASSIGNED && level !== 'release') {
			content.addClass('usm-header-unassigned');
		}
		// The label is wrapped in a span so the parent can be a flex
		// container (vertical centering) while the span carries the
		// ellipsis clipping.
		const labelSpan = content.createSpan({ cls: 'usm-header-label' });
		labelSpan.setText(this.displayLabel(entry.label));
		if (linkPath === undefined) {
			// Plain-text value → inert visual label.
			return;
		}
		// Wikilink value → clickable, keyboard-accessible link (FR-007).
		headerEl.addClass('usm-header-link');
		headerEl.setAttribute('role', 'button');
		headerEl.setAttribute('tabindex', '0');
		// Inline rename (T021, FR-030): when the view supplies a rename
		// handler, pointer clicks go through a double-click gate — a single
		// click still opens the note (after the window waits out a possible
		// second click), a double click renames in place. The label span is
		// the edit target (the same element the add-flow marks for editing).
		const renameTarget = this.onObjectRename;
		if (renameTarget === undefined) {
			headerEl.addEventListener('click', () => {
				this.openLink(linkPath);
			});
		} else {
			const gate = createDoubleClickGate({
				onSingle: () => this.openLink(linkPath),
				onDouble: () =>
					renameTarget(
						{ kind: level, path: linkPath, title: entry.label },
						labelSpan,
					),
			});
			headerEl.addEventListener('click', (evt) => {
				// Clicks inside the inline editor (caret moves, word-select
				// double-clicks) never reach the gate — mirroring the card
				// component's guard. Without it a word-select inside the
				// field would nest a second editor session (double write,
				// stale title on Enter).
				if ((evt.target as Element).closest('.usm-inline-edit') !== null) {
					return;
				}
				gate.onClick(evt);
			});
		}
		headerEl.addEventListener('keydown', (evt) => {
			// Keys inside the inline editor belong to the editor
			// (FR-032). Sessions whose target IS this element (the
			// release-add flow and the rename recovery path edit the
			// release title div) share the element with this listener —
			// same-element listeners all fire and stopPropagation is too
			// late, so the guard must live here: without it Space is
			// swallowed and Enter/Space navigate away mid-edit.
			if ((evt.target as Element).closest('.usm-inline-edit') !== null) {
				return;
			}
			if (evt.key === 'Enter' || evt.key === ' ') {
				evt.preventDefault();
				this.openLink(linkPath);
			}
		});
		// Typed context menu (T020, US4) — the label itself is the object's
		// title (UNASSIGNED never reaches here: no linkPath). The label span
		// is also the rename target for the menu's Rename action (T021).
		this.wireContextMenu(headerEl, level, linkPath, entry.label, labelSpan);
	}

	/**
	 * Wire task drag & drop on a task header cell (T014). The cell is
	 * draggable only when it resolves to a real note — the UNASSIGNED
	 * sentinel and broken-chain ghost cells are inert, exactly like broken
	 * story cards (FR-012).
	 */
	private wireTaskDrag(
		cell: HTMLElement,
		entry: LabelledNote,
		index: number,
	): void {
		// The entry key IS the note path (UNASSIGNED → inert).
		const linkPath = entry.key === UNASSIGNED ? undefined : entry.key;
		if (linkPath === undefined) {
			return;
		}
		this.markLabelPath(cell, linkPath);
		this.addHierarchyAddButton(cell, 'task', linkPath);
		if (this.onTaskDrop === undefined) {
			return;
		}
		cell.addClass('usm-draggable');
		this.taskCellOps.set(cell, { targetPath: linkPath, sourceBoundary: index });
		startDrag({
			sourceEl: cell,
			onDragMove: this.onTaskDragMove,
			onDragEnd: this.onTaskDragEnd,
		});
	}

	/**
	 * Wire activity drag & drop on an activity header cell (T015). The cell
	 * is draggable only when it resolves to a real note — the UNASSIGNED
	 * sentinel and broken-chain ghost cells are inert, exactly like broken
	 * story cards (FR-012).
	 */
	private wireActivityDrag(
		cell: HTMLElement,
		entry: LabelledNote,
		index: number,
	): void {
		// The entry key IS the note path (UNASSIGNED → inert).
		const linkPath = entry.key === UNASSIGNED ? undefined : entry.key;
		if (linkPath === undefined) {
			return;
		}
		this.markLabelPath(cell, linkPath);
		this.addHierarchyAddButton(cell, 'activity', linkPath);
		if (this.onActivityDrop === undefined) {
			return;
		}
		cell.addClass('usm-draggable');
		this.activityCellOps.set(cell, { targetPath: linkPath, sourceBoundary: index });
		startDrag({
			sourceEl: cell,
			onDragMove: this.onActivityDragMove,
			onDragEnd: this.onActivityDragEnd,
		});
	}

	/**
	 * Wire epic drag & drop on a leaf epic header cell (T013). The cell is
	 * draggable only when it resolves to a real note — the UNASSIGNED
	 * sentinel and broken-chain ghost cells are inert, exactly like broken
	 * story cards (FR-012).
	 */
	private wireEpicDrag(
		cell: HTMLElement,
		entry: LabelledNote,
		index: number,
	): void {
		// The entry key IS the note path (UNASSIGNED → inert).
		const linkPath = entry.key === UNASSIGNED ? undefined : entry.key;
		if (linkPath === undefined) {
			return;
		}
		this.markLabelPath(cell, linkPath);
		this.addHierarchyAddButton(cell, 'epic', linkPath);
		if (this.onEpicDrop === undefined) {
			return;
		}
		cell.addClass('usm-draggable');
		this.epicCellOps.set(cell, { targetPath: linkPath, sourceBoundary: index });
		startDrag({
			sourceEl: cell,
			onDragMove: this.onEpicDragMove,
			onDragEnd: this.onEpicDragEnd,
		});
	}

	/**
	 * Render a story card via the `story-card.ts` component (T015, T016,
	 * T012): clamped title, Release badge, click-to-open, keyboard access
	 * and drag & drop (wired via the drag engine — see `computeStorySlot`).
	 * The card's open callback reuses the renderer's `openLink` so cards
	 * and wikilink headers open notes the same way.
	 */
	private renderCard(
		parent: HTMLElement,
		entry: StoryEntry,
		sourceCellKey: string,
	): void {
		// Cards are draggable only when a drop handler is provided — the perf
		// harness renders without one (T034).
		const drag = this.onStoryDrop === undefined ? undefined : this.cardDrag;
		// Inline rename (T021, FR-030): the card header is the edit target;
		// the gate lives in the card component (double-click vs single click).
		const targetPath = entry.targetPath;
		const renameTarget = this.onObjectRename;
		const rename =
			renameTarget === undefined || targetPath === null
				? undefined
				: (headerEl: HTMLElement) => {
						renameTarget(
							{ kind: 'story', path: targetPath, title: entry.title },
							headerEl,
						);
					};
		const card = createStoryCard(parent, entry, this.openLink, drag, rename);
		if (drag !== undefined) {
			this.cardOps.set(card, { entry, sourceCellKey });
		}
		// Typed context menu (T020, US4). Broken-link cards are inert
		// (FR-012): there is no note to act on. The card header is the rename
		// target for the menu's Rename action (T021).
		if (!entry.isBroken && targetPath !== null) {
			const titleEl = card.querySelector<HTMLElement>(
				'.usm-story-card-header',
			);
			if (titleEl !== null) {
				this.wireContextMenu(card, 'story', targetPath, entry.title, titleEl);
			}
		}
	}


	/**
	 * Mark the cell's label span as the inline-edit target for the note
	 * at `path` (T017–T019): starts an inline edit of the new object.
	 */
	private markLabelPath(cell: HTMLElement, path: string): void {
		const label = cell.querySelector('.usm-header-label');
		if (label !== null) {
			label.setAttribute('data-usm-path', path);
		}
	}

	/**
	 * Wire the typed context menu on an object element (T020, US4):
	 * `contextmenu` → `preventDefault()` → view-supplied native menu.
	 * Inert (no listener) when the view supplies no menu handler, when
	 * the object has no resolved note path (UNASSIGNED sentinel, plain
	 * text), or for broken-link story cards (FR-012 — nothing to act on).
	 */
	private wireContextMenu(
		el: HTMLElement,
		kind: ContextMenuTarget['kind'],
		path: string,
		title: string,
		titleEl: HTMLElement,
	): void {
		if (this.onContextMenu === undefined) {
			return;
		}
		const onContextMenu = this.onContextMenu;
		el.addEventListener('contextmenu', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
			onContextMenu(evt, { kind, path, title }, titleEl);
		});
	}

	/**
	 * Add the hover/focus "+" button on the right side of a hierarchy object
	 * header (T018). Hidden until the cell is hovered/focused via CSS.
	 */
	private addHierarchyAddButton(
		cell: HTMLElement,
		level: 'activity' | 'task' | 'epic',
		sourcePath: string,
	): void {
		if (this.onAddHierarchy === undefined) {
			return;
		}
		const btn = cell.createEl('button', { cls: 'usm-add-btn' });
		setIcon(btn, 'plus');
		btn.setAttribute('aria-label', t(`add.${level}`));
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.onAddHierarchy?.(level, sourcePath);
		});
		btn.addEventListener('keydown', (evt) => {
			evt.stopPropagation();
		});
	}
}


/**
 * Compute the drop slot for a story drag (T012). The slot's `boundary`
 * is the insertion index within the target cell's displayed cards
 * (pre-drop display order, including the dragged story when it lives
 * in that cell). Returns `null` when the pointer is over no cell.
 * Broken cards are excluded by the card wiring, so no special case here.
 */
export function computeStorySlot(
	containerEl: HTMLElement,
	x: number,
	y: number,
): StorySlot | null {
	const columns = containerEl.querySelectorAll('.usm-epic-column');
	for (const column of Array.from(columns)) {
		const colRect = column.getBoundingClientRect();
		if (
			x < colRect.left ||
			x > colRect.right ||
			y < colRect.top ||
			y > colRect.bottom
		) {
			continue;
		}
		const cellKey = (column as HTMLElement).getAttribute('data-usm-cell-key');
		if (cellKey === null) {
			continue;
		}
		const cards = Array.from(column.querySelectorAll('.usm-story-card'));
		let boundary = cards.length;
		let top = colRect.top;
		for (let i = 0; i < cards.length; i += 1) {
			const cardRect = cards[i]?.getBoundingClientRect();
			if (cardRect === undefined) {
				continue;
			}
			const midY = cardRect.top + cardRect.height / 2;
			if (y < midY) {
				boundary = i;
				top = cardRect.top;
				break;
			}
		}
		if (boundary === cards.length && cards.length > 0) {
			const lastRect = cards[cards.length - 1]?.getBoundingClientRect();
			if (lastRect !== undefined) {
				top = lastRect.bottom;
			}
		}
		const kind =
			boundary === cards.length && cards.length > 0
				? 'after-story'
				: 'before-story';
		const rect = {
			left: colRect.left,
			top,
			bottom: top,
			right: colRect.right,
			width: colRect.width,
			height: 0,
			x: colRect.left,
			y: top,
			toJSON: () => ({}),
		} as DOMRect;
		return {
			kind,
			orientation: 'horizontal',
			rect,
			edge: 'top',
			cellKey,
			boundary,
		};
	}
	return null;
}

/**
 * Compute the drop slot for an activity drag (T015). The slot's `boundary`
 * is the insertion index within the flattened activity-cell order
 * (pre-drop display order, including the dragged activity) — a line at the
 * left edge of the hovered cell (boundary before it) or at the right edge
 * (boundary after it). Returns `null` when the pointer is over no activity
 * header cell.
 */
export function computeActivitySlot(
	containerEl: HTMLElement,
	x: number,
	y: number,
	activities: readonly ActivityInfo[],
): ActivitySlot | null {
	const cells = Array.from(containerEl.querySelectorAll('.usm-header-cell--activity'));
	for (let i = 0; i < cells.length; i += 1) {
		const cell = cells[i];
		const activity = activities[i];
		if (cell === undefined || activity === undefined) {
			continue;
		}
		const rect = cell.getBoundingClientRect();
		if (
			x < rect.left ||
			x > rect.right ||
			y < rect.top ||
			y > rect.bottom
		) {
			continue;
		}
		const midX = rect.left + rect.width / 2;
		const before = x < midX;
		const boundary = before ? i : i + 1;
		const boundaryX = before ? rect.left : rect.right;
		const rect0 = {
			left: boundaryX,
			top: rect.top,
			right: boundaryX,
			bottom: rect.bottom,
			width: 0,
			height: rect.height,
			x: boundaryX,
			y: rect.top,
			toJSON: () => ({}),
		} as DOMRect;
		return {
			kind: before ? 'before-activity' : 'after-activity',
			orientation: 'vertical',
			rect: rect0,
			edge: before ? 'left' : 'right',
			boundary,
			targetActivityKey: activity.activityKey,
		};
	}
	return null;
}

/**
 * Compute the drop slot for a task drag (T014). The slot's `boundary`
 * is the insertion index within the flattened task-cell order
 * (pre-drop display order, including the dragged task) — a line at the
 * left edge of the hovered cell (boundary before it) or at the right
 * edge (boundary after it). Returns `null` when the pointer is over no
 * task header cell.
 */
export function computeTaskSlot(
	containerEl: HTMLElement,
	x: number,
	y: number,
	tasks: readonly TaskInfo[],
): TaskSlot | null {
	const cells = Array.from(containerEl.querySelectorAll('.usm-header-cell--task'));
	for (let i = 0; i < cells.length; i += 1) {
		const cell = cells[i];
		const task = tasks[i];
		if (cell === undefined || task === undefined) {
			continue;
		}
		const rect = cell.getBoundingClientRect();
		if (
			x < rect.left ||
			x > rect.right ||
			y < rect.top ||
			y > rect.bottom
		) {
			continue;
		}
		const midX = rect.left + rect.width / 2;
		const before = x < midX;
		const boundary = before ? i : i + 1;
		const boundaryX = before ? rect.left : rect.right;
		const rect0 = {
			left: boundaryX,
			top: rect.top,
			right: boundaryX,
			bottom: rect.bottom,
			width: 0,
			height: rect.height,
			x: boundaryX,
			y: rect.top,
			toJSON: () => ({}),
		} as DOMRect;
		return {
			kind: before ? 'before-task' : 'after-task',
			orientation: 'vertical',
			rect: rect0,
			edge: before ? 'left' : 'right',
			boundary,
			targetActivityKey: task.activityKey,
			targetTaskKey: task.taskKey,
		};
	}
	return null;
}

/**
 * Compute the drop slot for a release drag (T016). The slot's `boundary`
 * is the insertion index within the display order of the non-UNASSIGNED
 * release rows (pre-drop order, including the dragged release). Each
 * section claims exactly ONE gap — the gap above it (boundary = its index),
 * with a horizontal line at its top edge — except the last section, which
 * also claims the gap after it (boundary = index + 1, line at its bottom
 * edge). This guarantees one slot per gap between two releases: a gap can
 * never be claimed by two adjacent sections. Returns `null` when the
 * pointer is over no release section (UNASSIGNED is not a drop target).
 */
export function computeReleaseSlot(
	containerEl: HTMLElement,
	x: number,
	y: number,
): ReleaseSlot | null {
	const sections = Array.from(
		containerEl.querySelectorAll<HTMLElement>('.usm-release'),
	).filter((section) => section.getAttribute('data-usm-release-index') !== null);
	for (let i = 0; i < sections.length; i += 1) {
		const section = sections[i]!;
		const rect = section.getBoundingClientRect();
		if (
			x < rect.left ||
			x > rect.right ||
			y < rect.top ||
			y > rect.bottom
		) {
			continue;
		}
		const index = Number(section.getAttribute('data-usm-release-index'));
		const isLast = i === sections.length - 1;
		const midY = rect.top + rect.height / 2;
		const belowLast = isLast && y >= midY;
		const edgeY = belowLast ? rect.bottom : rect.top;
		const rect0 = {
			left: rect.left,
			top: edgeY,
			right: rect.right,
			bottom: edgeY,
			width: rect.width,
			height: 0,
			x: rect.left,
			y: edgeY,
			toJSON: () => ({}),
		} as DOMRect;
		return {
			kind: 'between-releases',
			orientation: 'horizontal',
			rect: rect0,
			edge: belowLast ? 'bottom' : 'top',
			boundary: belowLast ? index + 1 : index,
		};
	}
	return null;
}

/**
 * Compute the drop slot for an epic drag (T013). The slot's `boundary`
 * is the insertion index within the flattened leaf-column order
 * (pre-drop display order, including the dragged epic) — a line at the
 * left edge of the hovered column (boundary before it) or at the right
 * edge (boundary after it). Returns `null` when the pointer is over no
 * leaf epic column.
 */
export function computeEpicSlot(
	containerEl: HTMLElement,
	x: number,
	y: number,
	columns: readonly EpicColumnInfo[],
): EpicSlot | null {
	const cells = Array.from(containerEl.querySelectorAll('.usm-header-cell--epic'));
	for (let i = 0; i < cells.length; i += 1) {
		const cell = cells[i];
		const column = columns[i];
		if (cell === undefined || column === undefined) {
			continue;
		}
		const rect = cell.getBoundingClientRect();
		if (
			x < rect.left ||
			x > rect.right ||
			y < rect.top ||
			y > rect.bottom
		) {
			continue;
		}
		const midX = rect.left + rect.width / 2;
		const before = x < midX;
		const boundary = before ? i : i + 1;
		const boundaryX = before ? rect.left : rect.right;
		const rect0 = {
			left: boundaryX,
			top: rect.top,
			right: boundaryX,
			bottom: rect.bottom,
			width: 0,
			height: rect.height,
			x: boundaryX,
			y: rect.top,
			toJSON: () => ({}),
		} as DOMRect;
		return {
			kind: before ? 'before-epic' : 'after-epic',
			orientation: 'vertical',
			rect: rect0,
			edge: before ? 'left' : 'right',
			boundary,
			targetColumn: column,
		};
	}
	return null;
}
