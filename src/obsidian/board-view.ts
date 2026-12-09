/**
 * Board view (T045) — map-only FileView for board notes (research R-01, R-14).
 *
 * Subclasses `FileView` with a custom view type (`usm-board-view`). The view
 * renders ONLY the visual map — no plugin-provided text display (FR-025).
 * Text display and editing are always Obsidian's standard Markdown view
 * ("Edit MD" / "View MD"). View switching is offered through a dedicated
 * pane-header view-switch button (a distinct icon, not "…") that presents
 * the three options "USM board", "Edit MD", and "View MD" (FR-027, amended);
 * the button is available in all three view states. No command-palette
 * command is provided (FR-002, amended). See {@link ensureViewSwitchAction}.
 *
 * The last-selected view is persisted as the `usm-view` frontmatter
 * attribute (`map` / `edit` / `preview`, default `map`) and restored when
 * the note is reopened (FR-026). See {@link writeUsmView} and
 * {@link registerBoardViewRouting}.
 *
 * Live updates (T019): `metadataCache.on('changed')` and `vault.on('modify')`
 * are filtered to the board file and its linked story files, then debounced
 * so a burst of edits triggers a single model rebuild + re-render within 2
 * seconds (FR-013, SC-005; research R-03).
 *
 * Read-only (T049): the map exposes no editing affordances; the only
 * board-file mutation is the `usm-view` attribute (FR-026, FR-028).
 */
import {
	App,
	FileView,
	MarkdownView,
	Menu,
	Plugin,
	TAbstractFile,
	TFile,
	WorkspaceLeaf,
	type IconName,
} from 'obsidian';
import { t } from '../ui/en';
import {
	buildHierarchyNoteContent,
	buildStoryNoteContent,
	sanitizeFileName,
	UNTITLED,
} from '../domain/templates';
import { startInlineEdit, type InlineEditSession } from '../ui/inline-edit';
import {
	buildObjectMenu,
	showObjectContextMenu,
	type BoardObjectKind,
	type ContextMenuTarget,
} from '../ui/context-menu';
import { openInSplitView } from '../ui/split-view';
import { registerSpacePanning, type SpacePanHandle } from '../ui/panning';
import type { AddStoryInfo } from '../ui/board-renderer';
import {
	readBoardConfig,
	parseBoardEntries,
	parseBoardConfigFromContent,
} from './board-parser';
import { buildGridModel } from '../domain/board-model';
import { BoardRenderer } from '../ui/board-renderer';
import type { ActivityInfo, EpicColumnInfo, TaskInfo } from '../ui/board-renderer';
import {
	addLinkToBoard,
	buildDuplicateContent,
	clearRelationSlot,
	createNote,
	deleteNote,
	moveActivityInBoard,
	moveEpicInBoard,
	moveReleaseInBoard,
	removeBoardLinks,
	renameTitle,
	moveStoryInBoard,
	moveTaskInBoard,
	type ActivityMovePlan,
	type BoardLineRemoval,
	type EpicMovePlan,
	type ReleaseMovePlan,
	type StoryMovePlan,
	type TaskMovePlan,
} from './board-file-writer';
import { confirmDelete, confirmDuplicate, type DeleteChoice } from '../ui/dialogs';
import { DebugPanel } from '../ui/debug-panel';
import { debounce, type DebouncedFn } from '../domain/debounce';
import type { GridModel, HierarchyNoteEntry, StoryEntry } from '../domain/types';
import { UNASSIGNED, cellKey } from '../domain/types';
import { parseBoardFile, parseBoardLinks, type BoardLink } from '../domain/board-file';
import { parseWikilink, getFrontmatterValue } from './story-attributes';
import { computeDuplicateTitle } from '../domain/duplicate';
import type { DragMode } from '../ui/drag-drop';

/** Custom view type for the board view (stable once released). */
export const BOARD_VIEW_TYPE = 'usm-board-view';

/** The three view types (FR-026). */
export type UsmView = 'map' | 'edit' | 'preview';

/**
 * The dedicated view-switch button icon (FR-027, amended). A distinct icon
 * (not "…") so the pane header's "…" remains the native context menu.
 */
const VIEW_SWITCH_ICON: IconName = 'columns-2';

/**
 * Bounded retry for first-open routing (defect 1). On every fresh open the
 * leaf may not be ready for `setViewState` when `file-open` fires, so the
 * routing retries a bounded number of times until the view settles.
 */
const ROUTE_MAX_ATTEMPTS = 5;
const ROUTE_RETRY_DELAY_MS = 50;

/**
 * Tracks `MarkdownView` instances that already have the dedicated
 * view-switch button (FR-027, amended), so repeated `file-open` events do
 * not add a duplicate action. The set is marked synchronously (before the
 * deferred `addAction`) so concurrent events cannot schedule duplicate adds.
 */
const markdownViewsWithSwitchAction = new WeakSet<MarkdownView>();

/**
 * Maps each `MarkdownView` to the `HTMLElement` returned by
 * `view.addAction(...)` for the dedicated view-switch button (FR-027,
 * amended). Provides the handle needed to remove the button when the view
 * later shows a non-board note (Defect 5). Present only while the button is
 * actually added (the add is deferred behind an async board check).
 */
const markdownViewSwitchActionEls = new WeakMap<MarkdownView, HTMLElement>();

/**
 * A child discovered under a deletable object (T022 deletion flow): the
 * resolved note path (identity — never the title, T021a), the child's kind
 * (for recursive descendant discovery) and its board-body line index (for
 * link removal).
 */
interface DeletionChild {
	path: string;
	kind: BoardObjectKind;
	bodyLineIndex: number;
}

/**
 * Dual-mode view for board notes. See the module doc for the design.
 */
export class BoardView extends FileView {
	/** The map container element (present only while the map is rendered). */
	private mapContainerEl: HTMLElement | null = null;

	/**
	 * The Space-pan handle: dispose on unload (T027) + the pan-state query
	 * guarding board actions while panning (T034, FR-070).
	 */
	private pan: SpacePanHandle | null = null;

	/**
	 * The active inline-edit session (FR-035): disposed wherever the board
	 * DOM is torn down (re-render, unload, close) so the body class marking
	 * the edit — and the session's document listener — cannot outlive it.
	 */
	private inlineEditSession: InlineEditSession | null = null;

	/** The last built grid model (used by the renderer / debug panel). */
	private model: GridModel | null = null;

	/** Hierarchy notes from the last parse (T012–T015 move resolution). */
	private hierarchy: HierarchyNoteEntry[] = [];

	/**
	 * Debounced map refresh (T019, FR-013). Coalesces bursts of
	 * metadata/vault change events into a single model rebuild + re-render.
	 */
	private refreshDebounced: DebouncedFn<[]>;

	/**
	 * Paths of the notes that affect this map: the board file plus every
	 * linked story file (T019). Used to filter change events so edits to
	 * unrelated notes never trigger a re-render.
	 */
	private relevantPaths: Set<string> = new Set();

	/**
	 * Returns whether debug mode is enabled (T022). Injected by the plugin
	 * so the view reacts to the setting without a hard dependency on the
	 * settings module.
	 */
	private readonly getDebugMode: () => boolean;

	/** The debug metrics panel (present only while active, T022). */
	private debugPanel: DebugPanel | null = null;

	/** Duration of the last map render in ms (reported to the panel). */
	private lastRenderMs = 0;

	/**
	 * The dedicated view-switch button element (FR-027, amended). Present
	 * once per view instance; null until {@link ensureViewSwitchAction}
	 * adds it.
	 */
	private viewSwitchActionEl: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf, getDebugMode: () => boolean) {
		super(leaf);
		this.icon = 'layout-dashboard';
		// The view can be opened without a file (e.g. an empty leaf); the
		// map simply renders nothing until a board note is opened.
		this.allowNoFile = true;
		this.getDebugMode = getDebugMode;
		this.refreshDebounced = debounce(() => this.refreshMap(), 250);
		// T027 (US10, R-14): Space-panning. The listeners live for the view's
		// lifetime (component lifecycle cleanup); the scroll container is
		// looked up lazily because every re-render replaces it.
		this.pan = registerSpacePanning(
			(target, type, listener, options) => {
				// The lifecycle registrar is overloaded per target/event pair;
				// the module registers a fixed generic set (cast at this
				// boundary — runtime behaviour is identical).
				this.registerDomEvent(
					target as never,
					type as never,
					listener as never,
					options,
				);
			},
			() => this.mapContainerEl,
		);
	}

	getViewType(): string {
		return BOARD_VIEW_TYPE;
	}

	/**
	 * The tab / breadcrumb label. Returns the file name when a file is
	 * loaded so the tab stays consistent with the file list and
	 * breadcrumbs (a constant "USM board" label previously overrode the
	 * file name). Falls back to the view label when no file is loaded.
	 */
	getDisplayText(): string {
		// `this.file` is undefined (not null) on a leaf restored from
		// workspace state before the file resolves — a truthy check keeps
		// tab-title rendering from crashing on such leaves.
		return this.file ? this.file.basename : t('view.board');
	}

	/**
	 * Whether this view can accept a file with the given extension.
	 *
	 * Returns `false` for every extension (Defect 1). The board view must
	 * NOT claim `.md` files for leaf reuse: doing so made Obsidian reuse the
	 * board leaf when opening a regular `.md` note, which left an empty panel
	 * (the board view renders nothing for non-board files). Board notes are
	 * routed into the board view by the `file-open` handler
	 * (`handleBoardFileOpen` → `restoreView` → `setViewState`), which works
	 * regardless of `canAcceptExtension`.
	 */
	canAcceptExtension(_ext: string): boolean {
		return false;
	}

	/**
	 * Ensure the dedicated view-switch button is present in the pane
	 * header (FR-027, amended). The button is added once per view instance
	 * (guarded by {@link viewSwitchActionEl}); it opens a menu with the
	 * three view options, the current one checked. "…" remains the native
	 * context menu.
	 */
	private ensureViewSwitchAction(): void {
		if (this.viewSwitchActionEl !== null) {
			return;
		}
		this.viewSwitchActionEl = this.addAction(
			VIEW_SWITCH_ICON,
			t('view.switch'),
			(evt) => {
				const file = this.file;
				if (file === null) {
					return;
				}
				showViewSwitchMenu(evt, this.currentView(), (view) =>
					this.switchView(file, view),
				);
			},
		);
	}

	/**
	 * The current view for this leaf (FR-027). Used to mark the active
	 * option in the view-switch menu.
	 */
	private currentView(): UsmView {
		return detectCurrentView(this) ?? 'map';
	}

	/**
	 * Switch this leaf to the given view and persist the choice (FR-026).
	 * Used by the dedicated view-switch button (see
	 * {@link ensureViewSwitchAction}).
	 */
	private switchView(file: TFile, view: UsmView): void {
		restoreView(this.leaf, file, view);
		void writeUsmView(this.app, file, view);
	}

	// --- FileView lifecycle ---

	onload(): void {
		super.onload();
		this.registerLiveUpdateEvents();
		this.ensureViewSwitchAction();
	}

	protected async onClose(): Promise<void> {
		this.refreshDebounced.cancel();
		this.debugPanel?.stop();
		this.debugPanel = null;
		this.mapContainerEl = null;
		this.model = null;
		this.relevantPaths = new Set();
		this.viewSwitchActionEl = null;
		this.pan?.dispose();
		this.pan = null;
		this.inlineEditSession?.destroy();
		this.inlineEditSession = null;
		await super.onClose();
	}

	async onLoadFile(file: TFile): Promise<void> {
		await super.onLoadFile(file);
		// The view-switch button is added in onload; re-ensure it here as a
		// safety net in case the action was added before the view finished
		// loading (FR-027, amended).
		this.ensureViewSwitchAction();
		this.render();
	}

	async onUnloadFile(_file: TFile): Promise<void> {
		this.cleanupRender();
		await super.onUnloadFile(_file);
	}

	async onRename(file: TFile): Promise<void> {
		await super.onRename(file);
		if (this.file === file) {
			this.render();
		}
	}

	// --- Board detection ---

	/**
	 * Whether a file is a board note (`usm-board: true`). Reads the board
	 * config from the metadata cache (research R-02).
	 */
	isBoardFile(file: TFile | null): boolean {
		if (file === null) {
			return false;
		}
		return readBoardConfig(this.app, file).isBoard;
	}

	// --- Rendering ---

	/**
	 * Render the view content. The view renders ONLY the visual map
	 * (FR-025). If the current file is not a board note, nothing is
	 * rendered (the user should switch to the standard Markdown view via
	 * the native picker).
	 */
	private render(): void {
		if (this.file === null) {
			// This branch empties the board DOM like every other teardown
			// site: dispose any active session so the body class marking
			// it can never outlive the board (FR-035).
			this.inlineEditSession?.destroy();
			this.inlineEditSession = null;
			this.contentEl.empty();
			return;
		}
		if (this.isBoardFile(this.file)) {
			this.renderMap();
		} else {
			this.cleanupRender();
		}
	}

	/**
	 * Clean up the renderer, debug panel, and model.
	 */
	private cleanupRender(): void {
		this.inlineEditSession?.destroy();
		this.inlineEditSession = null;
		this.model = null;
		this.relevantPaths = new Set();
		this.mapContainerEl?.empty();
		this.mapContainerEl = null;
		this.debugPanel?.stop();
		this.debugPanel = null;
	}

	/**
	 * Render the visual map container. Builds the grid model from the
	 * metadata cache, creates the map scroll container, and renders the
	 * grid of story cards via {@link BoardRenderer} (T011).
	 */
	private renderMap(): void {
		const file = this.file;
		if (file === null) {
			return;
		}
		// Capture the outgoing scroll position so the re-render restores it
		// (T012–T015) — a full re-render would otherwise snap the board back
		// to the top after every drag & drop.
		const prevContainer = this.mapContainerEl;
		const scrollTop = prevContainer?.scrollTop ?? 0;
		const scrollLeft = prevContainer?.scrollLeft ?? 0;

		const parsed = parseBoardEntries(this.app, file);
		this.model = buildGridModel(parsed.stories, parsed.hierarchy);
		this.hierarchy = parsed.hierarchy;

		// Track the board file + every linked note so live-update events
		// can be filtered to only the notes that affect this map (T019,
		// FR-013). Broken links have no targetPath and are skipped.
		this.relevantPaths = new Set([file.path]);
		for (const link of parsed.links) {
			if (link.targetPath !== null) {
				this.relevantPaths.add(link.targetPath);
			}
		}

		// A re-render replaces the board DOM: dispose any active inline
		// edit first — its input is about to be detached, and the body
		// class marking it must not leak (FR-035).
		this.inlineEditSession?.destroy();
		this.inlineEditSession = null;

		this.contentEl.empty();
		const container = this.contentEl.createDiv({ cls: 'usm-board-map' });
		this.mapContainerEl = container;

		// Suppress the native context menu on empty map areas (T020, FR-015):
		// objects carry their own typed menu (onObjectContextMenu, which
		// stopPropagation()s before this fires); blank space offers nothing.
		container.addEventListener('contextmenu', (evt) => {
			evt.preventDefault();
		});

		// Objects and wikilink-attribute headers open their linked note
		// (FR-007) in the split view's right pane (FR-049, T025) — the
		// same action as the context-menu Edit, so the split view keeps a
		// single implementation (research R-01).
		const openLink = (linkPath: string): void => {
			if (this.file === null) {
				return;
			}
			// T034 (FR-070): while Space-pan is active the board is a pan
			// surface — an action that reaches this entry point anyway (the
			// capture suppression missed it: a re-render detached the target,
			// or the double-click gate's deferred single-click fires mid-pan)
			// must not open the note. Checked at action time: releasing Space
			// (FR-061) lets it through again.
			if (this.pan !== null && this.pan.isPanning()) {
				return;
			}
			this.handleObjectEdit(linkPath);
		};
		// Measure the render duration for the debug panel (T022, FR-020).
		const renderStart = performance.now();
		new BoardRenderer(container, openLink, this.onStoryDrop, this.onEpicDrop, this.onTaskDrop, this.onActivityDrop, this.onReleaseDrop, this.onAddStory, this.onAddHierarchy, this.onAddRelease, this.onObjectContextMenu, this.onObjectRename).render(this.model);
		this.lastRenderMs = performance.now() - renderStart;
		container.scrollTop = scrollTop;
		container.scrollLeft = scrollLeft;
		this.syncDebugPanel();
	}

	/**
	 * Bound handler for the renderer's story-drop callback (T012).
	 * `this.onStoryDrop` is passed to the renderer so no re-render is
	 * scheduled from inside the callback. An Alt-drag (`mode === 'copy'`,
	 * FR-043) copies instead of moving — through the same duplicate core
	 * as the menu (stories never ask, FR-046).
	 */
	private readonly onStoryDrop = (
		entry: StoryEntry,
		sourceCellKey: string,
		targetCellKey: string,
		boundary: number,
		mode?: DragMode,
	): void | Promise<void> => {
		if (mode === 'copy') {
			if (entry.targetPath !== null) {
				void this.handleDuplicate('story', entry.targetPath).catch(
					(err: unknown) => {
						console.error('USM: duplication failed', err);
					},
				);
			}
			return;
		}
		return this.handleStoryDrop(entry, sourceCellKey, targetCellKey, boundary);
	};

	/**
	 * Bound handler for the renderer's epic-drop callback (T013).
	 * `this.onEpicDrop` is passed to the renderer so no re-render is
	 * scheduled from inside the callback. An Alt-drag (`mode === 'copy'`,
	 * FR-043) copies instead of moving — objects with children ask first
	 * (the same dialog as the menu, FR-044).
	 */
	private readonly onEpicDrop = (
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: EpicColumnInfo,
		mode?: DragMode,
	): void | Promise<void> => {
		if (mode === 'copy') {
			void this.handleDuplicate('epic', sourcePath).catch((err: unknown) => {
				console.error('USM: duplication failed', err);
			});
			return;
		}
		return this.handleEpicDrop(sourcePath, sourceBoundary, targetBoundary, targetColumn);
	};

	/**
	 * Bound handler for the renderer's task-drop callback (T014).
	 * `this.onTaskDrop` is passed to the renderer so no re-render is
	 * scheduled from inside the callback. An Alt-drag (`mode === 'copy'`,
	 * FR-043) copies instead of moving — objects with children ask first
	 * (the same dialog as the menu, FR-044).
	 */
	private readonly onTaskDrop = (
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: TaskInfo,
		mode?: DragMode,
	): void | Promise<void> => {
		if (mode === 'copy') {
			void this.handleDuplicate('task', sourcePath).catch((err: unknown) => {
				console.error('USM: duplication failed', err);
			});
			return;
		}
		return this.handleTaskDrop(sourcePath, sourceBoundary, targetBoundary, targetColumn);
	};

	/**
	 * Bound handler for the renderer's activity-drop callback (T015).
	 * `this.onActivityDrop` is passed to the renderer so no re-render is
	 * scheduled from inside the callback. An Alt-drag (`mode === 'copy'`,
	 * FR-043) copies instead of moving — objects with children ask first
	 * (the same dialog as the menu, FR-044).
	 */
	private readonly onActivityDrop = (
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: ActivityInfo,
		mode?: DragMode,
	): void | Promise<void> => {
		if (mode === 'copy') {
			void this.handleDuplicate('activity', sourcePath).catch(
				(err: unknown) => {
					console.error('USM: duplication failed', err);
				},
			);
			return;
		}
		return this.handleActivityDrop(sourcePath, sourceBoundary, targetBoundary, targetColumn);
	};

	/**
	 * Bound handler for the renderer's release-drop callback (T016).
	 * `this.onReleaseDrop` is passed to the renderer so no re-render is
	 * scheduled from inside the callback. An Alt-drag (`mode === 'copy'`,
	 * FR-043) copies instead of moving — the whole release content copies
	 * (T024), and objects with children ask first (FR-044).
	 */
	private readonly onReleaseDrop = (
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		mode?: DragMode,
	): void | Promise<void> => {
		if (mode === 'copy') {
			void this.handleDuplicate('release', sourcePath).catch(
				(err: unknown) => {
					console.error('USM: duplication failed', err);
				},
			);
			return;
		}
		return this.handleReleaseDrop(sourcePath, sourceBoundary, targetBoundary);
	};

	/**
	 * Bound handler for the renderer's story-add callback (T017). Invoked by
	 * the "+ Add story" button in a cell; never re-renders from inside.
	 */
	private readonly onAddStory = (info: AddStoryInfo): void => {
		void this.handleAddStory(info).catch((err: unknown) => {
			console.error('USM: story addition failed', err);
		});
	};

	/**
	 * Bound handler for the renderer's hierarchy-add callback (T018 hover
	 * "+", T026 empty-state button — `sourcePath` is null for the latter).
	 */
	private readonly onAddHierarchy = (
		level: 'activity' | 'task' | 'epic',
		sourcePath: string | null,
	): void => {
		void this.handleAddHierarchy(level, sourcePath).catch((err: unknown) => {
			console.error('USM: hierarchy addition failed', err);
		});
	};

	/**
	 * Bound handler for the renderer's release-add callback (T019).
	 */
	private readonly onAddRelease = (afterReleasePath: string | null): void => {
		void this.handleAddRelease(afterReleasePath).catch((err: unknown) => {
			console.error('USM: release addition failed', err);
		});
	};

	/**
	 * Bound handler for the renderer's context-menu callback (T020,
	 * US4): builds the per-type action list and shows the native menu
	 * at the event position. Edit opens the file in the split view's
	 * right pane (T009, R-01); Add release runs the US3 release-addition
	 * flow (T019); Rename starts the inline editor on the object's title
	 * element (T021, FR-030); Duplicate runs the US7 duplication flow
	 * (T024, FR-043–FR-048); Delete runs the US6 deletion flow (T022,
	 * FR-037–FR-042). Unwired actions are never rendered.
	 */
	private readonly onObjectContextMenu = (
		evt: MouseEvent,
		target: ContextMenuTarget,
		titleEl: HTMLElement,
	): void => {
		const actions = buildObjectMenu(target.kind, target, {
			edit: (menuTarget) => this.handleObjectEdit(menuTarget.path),
			addRelease: (menuTarget) => {
				void this.handleAddRelease(menuTarget.path).catch((err: unknown) => {
					console.error('USM: release addition failed', err);
				});
			},
			rename: () => this.handleMenuRename(target, titleEl),
			duplicate: (menuTarget) => {
				void this.handleDuplicate(menuTarget.kind, menuTarget.path).catch(
					(err: unknown) => {
						console.error('USM: duplication failed', err);
					},
				);
			},
			delete: (menuTarget) => {
				void this.handleMenuDelete(menuTarget).catch((err: unknown) => {
					console.error('USM: deletion failed', err);
				});
			},
		});
		showObjectContextMenu(evt, actions);
	};

	/**
	 * Bound handler for the renderer's double-click-rename callback
	 * (T021, FR-030): starts the same inline editor as the menu's Rename.
	 */
	private readonly onObjectRename = (
		target: ContextMenuTarget,
		titleEl: HTMLElement,
	): void => {
		this.handleMenuRename(target, titleEl);
	};

	/**
	 * Handle a story dropped onto a target cell (T012). Computes the write
	 * plan (self-drop = cancel; relation updates via the board-file writer)
	 * and re-renders with scroll preservation once the write lands.
	 */
	private handleStoryDrop(
		entry: StoryEntry,
		sourceCellKey: string,
		targetCellKey: string,
		boundary: number,
	): Promise<void> | undefined {
		const model = this.model;
		const file = this.file;
		if (model === null || file === null) {
			return;
		}
		const sourceCell = model.cells.get(sourceCellKey);
		if (sourceCell === undefined) {
			return;
		}
		const sourceIndex = sourceCell.indexOf(entry);
		if (sourceIndex === -1) {
			return;
		}

		// Self-drop = cancel: the story lands back at its current slot.
		const sameCell = targetCellKey === sourceCellKey;
		if (sameCell && (boundary === sourceIndex || boundary === sourceIndex + 1)) {
			return;
		}

		const targetCell = model.cells.get(targetCellKey) ?? [];
		const remaining = targetCell.filter((candidate) => candidate !== entry);
		const insertAt = sameCell
			? boundary < sourceIndex
				? boundary
				: boundary - 1
			: boundary;
		if (insertAt < 0 || insertAt > remaining.length) {
			return;
		}

		const plan = {
			remaining,
			insertAt,
			...this.resolveStoryMoveSlots(targetCellKey),
		};
		return this.applyStoryMove(file, entry, plan).catch((err: unknown) => {
			console.error('USM: story move failed', err);
		});
	}

	/**
	 * Resolve the relation slots for a story landing in `targetCellKey`
	 * (T012): epic and release always (set or remove); stored task/activity
	 * re-derive from the target chain (or remove when broken). The cell
	 * key components are note targetPaths (object identity), so the target
	 * epic/release resolve directly by path.
	 */
	private resolveStoryMoveSlots(
		targetCellKey: string,
	): {
		epicLink: string | null;
		releaseLink: string | null;
		taskLink: string | null;
		activityLink: string | null;
	} {
		const parts = targetCellKey.split('::');
		const epicKey = parts[2] ?? UNASSIGNED;
		const releaseKey = parts[3] ?? UNASSIGNED;
		const basename = (path: string): string =>
			path.split('/').pop()?.replace(/\.md$/, '') ?? path;

		// Cell key components ARE the note paths (data-model E-03).
		const epicPath = epicKey !== UNASSIGNED ? epicKey : undefined;
		const releasePath = releaseKey !== UNASSIGNED ? releaseKey : undefined;

		let epicLink: string | null = null;
		let taskLink: string | null = null;
		let activityLink: string | null = null;
		if (epicPath !== undefined) {
			epicLink = `[[${basename(epicPath)}]]`;
			// Derive the task/activity chain from the epic's own note.
			const epicNote = this.hierarchy.find((n) => n.targetPath === epicPath);
			const taskNote =
				epicNote?.parentPath != null
					? this.hierarchy.find((n) => n.targetPath === epicNote.parentPath)
					: undefined;
			const activityNote =
				taskNote?.parentPath != null
					? this.hierarchy.find((n) => n.targetPath === taskNote.parentPath)
					: undefined;
			taskLink = taskNote != null ? `[[${basename(taskNote.targetPath)}]]` : null;
			activityLink = activityNote != null ? `[[${basename(activityNote.targetPath)}]]` : null;
		}
		const releaseLink =
			releasePath !== undefined ? `[[${basename(releasePath)}]]` : null;

		return { epicLink, releaseLink, taskLink, activityLink };
	}

	/** Write the moved story via the board-file writer, then re-render. */
	private async applyStoryMove(
		file: TFile,
		entry: StoryEntry,
		plan: StoryMovePlan,
	): Promise<void> {
		await moveStoryInBoard(this.app, file, entry, plan);
		// Render once the cache catches up — see renderAfterWrite.
		await this.renderAfterWrite(file);
	}

	/**
	 * Handle an epic dropped onto a target position (T013). The epic's own
	 * `task` relation (and its child stories' stored `task`/`activity`
	 * relations) update when the epic crosses parents; within-task reorders
	 * leave relations untouched. Self-drop cancels. A broken target chain
	 * (unresolvable task/activity) is a cancel.
	 */
	private handleEpicDrop(
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: EpicColumnInfo,
	): Promise<void> | undefined {
		const model = this.model;
		const file = this.file;
		if (model === null || file === null) {
			return;
		}
		const source = this.hierarchy.find(
			(n) => n.kind === 'epic' && n.targetPath === sourcePath,
		);
		if (source === undefined) {
			return;
		}

		// Self-drop = cancel: the epic lands back at its current slot.
		if (targetBoundary === sourceBoundary || targetBoundary === sourceBoundary + 1) {
			return;
		}

		// Resolve the target chain through the flattened column the pointer
		// hovers over — the epic lands in that column's parent context.
		const targetTask = this.hierarchy.find(
			(n) => n.kind === 'task' && n.targetPath === targetColumn.taskKey,
		);
		const targetActivity =
			targetTask?.parentPath != null
				? this.hierarchy.find((n) => n.targetPath === targetTask.parentPath)
				: undefined;
		if (
			targetTask === undefined ||
			targetTask.targetPath === null ||
			targetActivity === undefined
		) {
			return;
		}

		const sameTask = source.parentPath === targetTask.targetPath;
		const basename = (path: string): string =>
			path.split('/').pop()?.replace(/\.md$/, '') ?? path;
		const newTaskLink = sameTask ? null : `[[${basename(targetTask.targetPath)}]]`;
		const newActivityLink = sameTask
			? null
			: `[[${basename(targetActivity.targetPath)}]]`;

		// Healthy-chain epics in body order — the same sequence the renderer
		// flattens into leaf columns (broken-chain epics are not draggable).
		const isHealthy = (n: HierarchyNoteEntry): boolean => {
			const task =
				n.parentPath !== null
					? this.hierarchy.find((x) => x.targetPath === n.parentPath)
					: undefined;
			if (task === undefined) {
				return false;
			}
			const activity =
				task.parentPath !== null
					? this.hierarchy.find((x) => x.targetPath === task.parentPath)
					: undefined;
			return activity !== undefined;
		};
		const healthy = this.hierarchy.filter(
			(n) => n.kind === 'epic' && isHealthy(n),
		);
		const allRemaining = healthy.filter((n) => n.targetPath !== sourcePath);
		// The boundary is an insertion point into the pre-drop flattened order.
		// Removing the dragged epic shifts every later position down by one.
		const globalPosition =
			targetBoundary > sourceBoundary ? targetBoundary - 1 : targetBoundary;
		let localIndex = 0;
		for (let i = 0; i < allRemaining.length && i < globalPosition; i += 1) {
			if (allRemaining[i]?.parentPath === targetTask.targetPath) {
				localIndex += 1;
			}
		}

		const children: StoryEntry[] = [];
		for (const cell of model.cells.values()) {
			for (const story of cell) {
				if (story.attributes.epic?.linkPath === sourcePath) {
					children.push(story);
				}
			}
		}

		const plan: EpicMovePlan = {
			source,
			targetTaskPath: targetTask.targetPath,
			insertAt: localIndex,
			newTaskLink,
			newChildTaskLink: newTaskLink,
			newChildActivityLink: newActivityLink,
			children,
		};
		return this.applyEpicMove(file, plan).catch((err: unknown) => {
			console.error('USM: epic move failed', err);
		});
	}

	/** Write the moved epic via the board-file writer, then re-render. */
	private async applyEpicMove(file: TFile, plan: EpicMovePlan): Promise<void> {
		await moveEpicInBoard(this.app, file, plan);
		await this.renderAfterWrite(file);
	}

	/**
	 * Handle a task dropped onto a target position (T014). The task's own
	 * `activity` relation (and its child stories' stored `activity` relations)
	 * update when the task crosses parents; within-activity reorders leave
	 * relations untouched. Self-drop cancels. A broken target chain
	 * (unresolvable activity) is a cancel.
	 */
	private handleTaskDrop(
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: TaskInfo,
	): Promise<void> | undefined {
		const model = this.model;
		const file = this.file;
		if (model === null || file === null) {
			return;
		}
		const source = this.hierarchy.find(
			(n) => n.kind === 'task' && n.targetPath === sourcePath,
		);
		if (source === undefined) {
			return;
		}

		// Self-drop = cancel: the task lands back at its current slot.
		if (targetBoundary === sourceBoundary || targetBoundary === sourceBoundary + 1) {
			return;
		}

		// Resolve the target activity by key — the task lands in that
		// activity's sequence of tasks.
		const targetActivity = this.hierarchy.find(
			(n) => n.kind === 'activity' && n.targetPath === targetColumn.activityKey,
		);
		if (targetActivity === undefined || targetActivity.targetPath === null) {
			return;
		}

		// Healthy-chain tasks in body order — the same sequence the renderer
		// flattens into header cells (broken-chain tasks are inert).
		const isHealthy = (n: HierarchyNoteEntry): boolean => {
			if (n.kind !== 'task' || n.parentPath === null) {
				return false;
			}
			return this.hierarchy.some(
				(x) => x.kind === 'activity' && x.targetPath === n.parentPath,
			);
		};
		const healthy = this.hierarchy.filter(isHealthy);
		const allRemaining = healthy.filter((n) => n.targetPath !== sourcePath);
		// The boundary is an insertion point into the pre-drop flattened order.
		// Removing the dragged task shifts every later position down by one.
		const globalPosition =
			targetBoundary > sourceBoundary ? targetBoundary - 1 : targetBoundary;
		let localIndex = 0;
		for (let i = 0; i < allRemaining.length && i < globalPosition; i += 1) {
			if (allRemaining[i]?.parentPath === targetActivity.targetPath) {
				localIndex += 1;
			}
		}

		const children: StoryEntry[] = [];
		for (const cell of model.cells.values()) {
			for (const story of cell) {
				const epicLinkPath = story.attributes.epic?.linkPath;
				if (epicLinkPath === null || epicLinkPath === undefined) {
					continue;
				}
				const epicNote = this.hierarchy.find(
					(n) => n.kind === 'epic' && n.targetPath === epicLinkPath,
				);
				if (epicNote === undefined || epicNote.parentPath === null) {
					continue;
				}
				if (epicNote.parentPath === sourcePath) {
					children.push(story);
				}
			}
		}

		const sameActivity = source.parentPath === targetActivity.targetPath;
		const basename = (path: string): string =>
			path.split('/').pop()?.replace(/\.md$/, '') ?? path;
		const newActivityLink = sameActivity
			? null
			: `[[${basename(targetActivity.targetPath)}]]`;

		const plan: TaskMovePlan = {
			source,
			targetActivityPath: targetActivity.targetPath,
			insertAt: localIndex,
			newActivityLink,
			newChildActivityLink: newActivityLink,
			children,
		};
		return this.applyTaskMove(file, plan).catch((err: unknown) => {
			console.error('USM: task move failed', err);
		});
	}

	/** Write the moved task via the board-file writer, then re-render. */
	private async applyTaskMove(file: TFile, plan: TaskMovePlan): Promise<void> {
		await moveTaskInBoard(this.app, file, plan);
		await this.renderAfterWrite(file);
	}

	/**
	 * Handle an activity dropped onto a target position (T015). Activities
	 * are top-level and carry no relations — only the body order moves.
	 * Self-drop cancels.
	 */
	private handleActivityDrop(
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
		targetColumn: ActivityInfo,
	): Promise<void> | undefined {
		const file = this.file;
		if (file === null) {
			return;
		}
		const source = this.hierarchy.find(
			(n) => n.kind === 'activity' && n.targetPath === sourcePath,
		);
		if (source === undefined) {
			return;
		}

		// Self-drop = cancel: the activity lands back at its current slot.
		if (targetBoundary === sourceBoundary || targetBoundary === sourceBoundary + 1) {
			return;
		}

		// Resolve the target activity by key — the activity lands in that
		// position in the activities sequence.
		const targetActivity = this.hierarchy.find(
			(n) => n.kind === 'activity' && n.targetPath === targetColumn.activityKey,
		);
		if (targetActivity === undefined || targetActivity.targetPath === null) {
			return;
		}

		// Activities are top-level — the insertion index is the global position
		// (Removing the dragged activity shifts every later position down by one).
		const healthy = this.hierarchy.filter((n) => n.kind === 'activity');
		const allRemaining = healthy.filter((n) => n.targetPath !== sourcePath);
		const globalPosition =
			targetBoundary > sourceBoundary ? targetBoundary - 1 : targetBoundary;
		const insertAt = Math.max(0, Math.min(globalPosition, allRemaining.length));

		const plan: ActivityMovePlan = { source, insertAt };
		return this.applyActivityMove(file, plan).catch((err: unknown) => {
			console.error('USM: activity move failed', err);
		});
	}

	/** Write the moved activity via the board-file writer, then re-render. */
	private async applyActivityMove(file: TFile, plan: ActivityMovePlan): Promise<void> {
		await moveActivityInBoard(this.app, file, plan);
		await this.renderAfterWrite(file);
	}

	/**
	 * Handle a release dropped onto a target position (T016). Releases are
	 * top-level — only the body order moves; stories and their lines are
	 * never touched. Self-drop cancels.
	 */
	private handleReleaseDrop(
		sourcePath: string,
		sourceBoundary: number,
		targetBoundary: number,
	): Promise<void> | undefined {
		const file = this.file;
		if (file === null) {
			return;
		}
		const source = this.hierarchy.find(
			(n) => n.kind === 'release' && n.targetPath === sourcePath,
		);
		if (source === undefined) {
			return;
		}

		// Self-drop = cancel: the release lands back at its current slot.
		if (targetBoundary === sourceBoundary || targetBoundary === sourceBoundary + 1) {
			return;
		}

		const healthy = this.hierarchy.filter((n) => n.kind === 'release');
		const allRemaining = healthy.filter((n) => n.targetPath !== sourcePath);
		// The boundary is an insertion point into the pre-drop flattened order.
		// Removing the dragged release shifts every later position down by one.
		const globalPosition =
			targetBoundary > sourceBoundary ? targetBoundary - 1 : targetBoundary;
		const insertAt = Math.max(0, Math.min(globalPosition, allRemaining.length));

		const plan: ReleaseMovePlan = { source, insertAt };
		return this.applyReleaseMove(file, plan).catch((err: unknown) => {
			console.error('USM: release move failed', err);
		});
	}

	/** Write the moved release via the board-file writer, then re-render. */
	private async applyReleaseMove(file: TFile, plan: ReleaseMovePlan): Promise<void> {
		await moveReleaseInBoard(this.app, file, plan);
		await this.renderAfterWrite(file);
	}

	// --- Adding objects (T017–T019, US3) ---

	/** Basename of a vault path (`note.md` → `note`), matching the wikilink form used in the board. */
	private basenameOf(path: string): string {
		return path.split('/').pop()?.replace(/\.md$/, '') ?? path;
	}

	/** Raw wikilink in a frontmatter slot → resolved note path (or null). */
	private resolveLinkPath(rawValue: unknown, sourcePath: string): string | null {
		if (typeof rawValue !== 'string') {
			return null;
		}
		const wikilink = parseWikilink(rawValue);
		if (wikilink === null) {
			return null;
		}
		return this.app.metadataCache.getFirstLinkpathDest(wikilink.target, sourcePath)?.path ?? null;
	}

	/**
	 * Create a note in the board folder, retrying with a numbered suffix when
	 * the target name is taken (FR-034). Returns `null` when every attempt
	 * is refused (e.g. the name exists up to the retry limit).
	 */
	private async createUniqueNote(file: TFile, name: string, content: string): Promise<TFile | null> {
		const safe = sanitizeFileName(name);
		for (let attempt = 1; attempt <= 100; attempt++) {
			const candidate = attempt === 1 ? safe : `${safe} ${attempt}`;
			const created = await createNote(this.app, file, candidate, content);
			if (created !== null) {
				return created;
			}
		}
		return null;
	}

	/**
	 * Start the inline edit on the freshly-added note's label, after the
	 * re-render (the element is found by its `data-usm-path` attribute).
	 */
	private startInlineEditForPath(path: string, kind: 'story' | 'release' | 'activity' | 'task' | 'epic'): void {
		const container = this.mapContainerEl;
		if (container === null) {
			return;
		}
		const target = container.querySelector<HTMLElement>(`[data-usm-path="${path.replace(/"/g, '\\"')}"]`);
		if (target === null || !(target instanceof HTMLElement)) {
			return;
		}
		// Defensive: never orphan a prior session — the re-entry guard is
		// per-element, and the no-orphan invariant should not rest on the
		// inertness CSS alone (unreachable via the board UI today).
		this.inlineEditSession?.destroy();
		this.inlineEditSession = startInlineEdit({
			target,
			targetPath: path,
			kind,
			initialValue: UNTITLED,
			label: t('menu.rename'),
			onCommit: (value) => {
				const file = this.app.vault.getAbstractFileByPath(path) as TFile | null;
				if (file === null) {
					return;
				}
				void renameTitle(this.app, file, value).catch(() => {});
			},
		});
	}

	/** Read the current board body (for insertion-index computation). */
	private async readBoardBody(file: TFile): Promise<string[]> {
		const content = await this.app.vault.read(file);
		return parseBoardFile(content).body;
	}

	/**
	 * T017 — add a story to a cell. Creates the note with the cell's
	 * relations, inserts the link at the bottom of the cell's story block
	 * (or the end of the body for an empty cell), then starts the inline
	 * edit to name it. The cell key components are note targetPaths
	 * (object identity), so the chain resolves directly by path.
	 */
	private async handleAddStory(info: AddStoryInfo): Promise<void> {
		const file = this.file;
		const model = this.model;
		if (file === null || model === null) {
			return;
		}

		// Chain: epic → task → activity (mirrors resolveStoryMoveSlots).
		// Relation values are the resolved notes' BASENAMES: wikilink
		// resolution is filename/alias-based (metadataCache.getFirstLinkpathDest),
		// a frontmatter title is never a resolution source — a title can collide
		// with another note's name (two "Untitled" notes) or resolve to nothing
		// after a rename (T021 renames the title, never the file name).
		let activityLink: string | null = null;
		let taskLink: string | null = null;
		let epicLink: string | null = null;
		let releaseLink: string | null = null;
		if (info.epicKey !== UNASSIGNED) {
			const epicNote = this.hierarchy.find((n) => n.targetPath === info.epicKey);
			epicLink = epicNote === undefined ? null : this.basenameOf(epicNote.targetPath);
			const taskPath = epicNote?.parentPath ?? undefined;
			const taskNote = taskPath !== undefined ? this.hierarchy.find((n) => n.targetPath === taskPath) : undefined;
			taskLink = taskNote === undefined ? null : this.basenameOf(taskNote.targetPath);
			const activityPath = taskNote?.parentPath ?? undefined;
			const activityNote = activityPath !== undefined ? this.hierarchy.find((n) => n.targetPath === activityPath) : undefined;
			activityLink = activityNote === undefined ? null : this.basenameOf(activityNote.targetPath);
		}
		if (info.releaseKey !== UNASSIGNED) {
			const releaseNote = this.hierarchy.find((n) => n.targetPath === info.releaseKey);
			releaseLink = releaseNote === undefined ? null : this.basenameOf(releaseNote.targetPath);
		}

		const content = buildStoryNoteContent({
			title: UNTITLED,
			activity: activityLink,
			task: taskLink,
			epic: epicLink,
			release: releaseLink,
		});
		const newFile = await this.createUniqueNote(file, sanitizeFileName(UNTITLED), content);
		if (newFile === null) {
			return;
		}

		const body = await this.readBoardBody(file);
		const key = cellKey(info.activityKey, info.taskKey, info.epicKey, info.releaseKey);
		const entries = model.cells.get(key) ?? [];
		let beforeLineIndex: number;
		if (entries.length > 0) {
			beforeLineIndex = Math.max(...entries.map((e) => e.bodyLineIndex)) + 1;
		} else {
			beforeLineIndex = body.length;
		}
		await addLinkToBoard(this.app, file, beforeLineIndex, `- [[${this.basenameOf(newFile.path)}]]`);

		await this.renderAfterWrite(file, () => this.startInlineEditForPath(newFile.path, 'story'));
	}

	/**
	 * T018 — add a hierarchy object (activity / task / epic) after the
	 * source. T026 — the empty-state buttons (FR-055–FR-057) call this
	 * with `sourcePath: null`: the new object takes the first note of the
	 * level above as its parent. The note is created with the parent
	 * relation, the link is inserted after the source's block (task line +
	 * child epic lines, or the activity's whole block) — for the empty
	 * state after the parent's block (FR-029: never silently appended),
	 * or at the body end when there is no parent (activity; the release
	 * button keeps its own FR-025 append path) — and the inline edit
	 * starts.
	 */
	private async handleAddHierarchy(
		level: 'activity' | 'task' | 'epic',
		sourcePath: string | null,
	): Promise<void> {
		const file = this.file;
		if (file === null) {
			return;
		}
		// Hover "+" (T018): the source object the new sibling follows; a
		// stale path (note deleted externally) is a no-op. The empty
		// state (T026) passes null — there is no source.
		const source =
			sourcePath === null
				? undefined
				: this.hierarchy.find(
						(n) => n.kind === level && n.targetPath === sourcePath,
					);
		if (sourcePath !== null && source === undefined) {
			return;
		}

		// The parent relation is written from the resolved parent's BASENAME
		// (wikilink resolution is filename-based; a title is never a
		// resolution source — same reason as handleAddStory). With a source
		// the parent is the source's parent (the new object is its
		// sibling); an empty-state add parents to the FIRST note of the
		// level above (task → first activity, epic → first task) so the
		// chain stays healthy when the next level is added; an activity
		// carries no parent. The resolved parent note also anchors the
		// empty-state insertion (FR-029).
		let parentLink: string | null = null;
		let parentNote: HierarchyNoteEntry | undefined;
		const parentKind: 'activity' | 'task' | null =
			level === 'task' ? 'activity' : level === 'epic' ? 'task' : null;
		if (parentKind !== null) {
			if (source === undefined) {
				parentNote = this.hierarchy.find((n) => n.kind === parentKind);
			} else {
				const parentPath = source.parentPath;
				parentNote =
					parentPath !== undefined && parentPath !== null
						? this.hierarchy.find((n) => n.targetPath === parentPath)
						: undefined;
			}
			parentLink =
				parentNote === undefined ? null : this.basenameOf(parentNote.targetPath);
		}

		const content = buildHierarchyNoteContent({ object: level, title: UNTITLED, parent: parentLink });
		const newFile = await this.createUniqueNote(file, sanitizeFileName(UNTITLED), content);
		if (newFile === null) {
			return;
		}

		const body = await this.readBoardBody(file);
		const links = parseBoardLinks(body);

		let insertion: number;
		if (source === undefined) {
			// Empty state (T026): FR-029 — the link belongs next to its
			// parent, not silently at the body end. Task/epic insert
			// after the first parent note's block (the ladder guarantees
			// a parent exists; body-end is the defensive fallback).
			// Activity has no parent (parentKind === null): append at
			// the body end, the same position the "+ Add release" path
			// uses (FR-025).
			if (parentNote === undefined || parentKind === null) {
				insertion = body.length;
			} else {
				insertion =
					this.hierarchyBlockEnd(parentKind, parentNote, links, file) + 1;
			}
		} else if (level === 'epic') {
			// Insert immediately after the source epic line; the block (epic +
			// its stories) is consecutive-grouped per task.
			insertion = source.bodyLineIndex + 1;
		} else {
			// task/activity: insert after the source's whole block (its line
			// plus child epic lines / descendant task-epic lines).
			insertion = this.hierarchyBlockEnd(level, source, links, file) + 1;
		}

		await addLinkToBoard(this.app, file, insertion, `- [[${this.basenameOf(newFile.path)}]]`);
		await this.renderAfterWrite(file, () => this.startInlineEditForPath(newFile.path, level));
	}

	/**
	 * The last body line of a task/activity source's block (T018, extracted
	 * verbatim so the T024 duplicate flow anchors at the same point): the
	 * source line plus its child epic lines (task), or the whole descendant
	 * task/epic block (activity — stories group under epics, not here).
	 */
	private hierarchyBlockEnd(
		level: 'task' | 'activity',
		source: HierarchyNoteEntry,
		links: BoardLink[],
		file: TFile,
	): number {
		const sourcePath = source.targetPath;
		let blockEnd = source.bodyLineIndex;
		if (level === 'task') {
			// The task's block = its line plus its child epic lines.
			for (const link of links) {
				if (link.lineIndex <= source.bodyLineIndex) {
					continue;
				}
				const dest = this.app.metadataCache.getFirstLinkpathDest(link.target, file.path);
				if (dest === null) {
					continue;
				}
				const frontmatter = this.app.metadataCache.getFileCache(dest)?.frontmatter;
				const kind = typeof frontmatter?.['usm-object'] === 'string' ? frontmatter['usm-object'].trim().toLowerCase() : null;
				if (kind !== 'epic') {
					continue;
				}
				if (this.resolveLinkPath(frontmatter?.['task'], dest.path) === sourcePath) {
					blockEnd = Math.max(blockEnd, link.lineIndex);
				}
			}
		} else {
			// activity: the whole block — the activity line plus descendant
			// task/epic lines (stories excluded).
			for (const link of links) {
				if (link.lineIndex === source.bodyLineIndex) {
					continue;
				}
				const dest = this.app.metadataCache.getFirstLinkpathDest(link.target, file.path);
				if (dest === null) {
					continue;
				}
				const frontmatter = this.app.metadataCache.getFileCache(dest)?.frontmatter;
				const raw = typeof frontmatter?.['usm-object'] === 'string' ? frontmatter['usm-object'] : null;
				if (raw === null) {
					continue;
				}
				const kind = raw.trim().toLowerCase();
				if (kind === 'activity') {
					if (dest.path === sourcePath) {
						blockEnd = Math.max(blockEnd, link.lineIndex);
					}
					continue;
				}
				if (kind === 'task') {
					if (this.resolveLinkPath(frontmatter?.['activity'], dest.path) === sourcePath) {
						blockEnd = Math.max(blockEnd, link.lineIndex);
					}
					continue;
				}
				if (kind === 'epic') {
					const taskPath = this.resolveLinkPath(frontmatter?.['task'], dest.path);
					if (taskPath === null) continue;
					const taskFrontmatter = this.app.metadataCache.getFileCache(this.app.vault.getAbstractFileByPath(taskPath) as TFile)?.frontmatter;
					if (this.resolveLinkPath(taskFrontmatter?.['activity'], taskPath) === sourcePath) {
						blockEnd = Math.max(blockEnd, link.lineIndex);
					}
				}
			}
		}
		return blockEnd;
	}

	/**
	 * T019 — add a release. The button path (`afterReleasePath` null)
	 * appends the link at the end of the body; the context-menu path inserts
	 * it directly below the source release's link line (FR-025). Release
	 * order follows body order; inline title editing starts on the new
	 * release.
	 */
	private async handleAddRelease(afterReleasePath: string | null): Promise<void> {
		const file = this.file;
		if (file === null) {
			return;
		}
		const content = buildHierarchyNoteContent({ object: 'release', title: UNTITLED });
		const newFile = await this.createUniqueNote(file, sanitizeFileName(UNTITLED), content);
		if (newFile === null) {
			return;
		}

		const body = await this.readBoardBody(file);
		let insertion = body.length;
		if (afterReleasePath !== null) {
			// FR-025: directly below the source release. A source line that
			// is gone (deleted externally) falls back to the append position.
			const source = parseBoardLinks(body).find(
				(link) =>
					link.target === afterReleasePath ||
					link.target === afterReleasePath.replace(/\.md$/, ''),
			);
			if (source !== undefined) {
				insertion = source.lineIndex + 1;
			}
		}
		await addLinkToBoard(this.app, file, insertion, `- [[${this.basenameOf(newFile.path)}]]`);
		await this.renderAfterWrite(file, () => this.startInlineEditForPath(newFile.path, 'release'));
	}

	/**
	 * Edit action (FR-049, T020 context menu + T025 click-to-open): open
	 * the object's note in the split view's right pane (research R-01). A
	 * missing file (broken link deleted externally) is a no-op —
	 * rendering stays crash-free.
	 */
	private handleObjectEdit(path: string): void {
		const file = this.app.vault.getAbstractFileByPath(path) as TFile | null;
		if (file === null) {
			return;
		}
		void openInSplitView(this.app, file).catch((err: unknown) => {
			console.error('USM: split-view open failed', err);
		});
	}

	/**
	 * Inline rename (T021, US5 / FR-030–FR-035): start the editor on the
	 * object's title element (`titleEl` — a header label span or a
	 * story-card header). Enter/outside-click commits the new title to the
	 * note's frontmatter via the title cascade (FR-033 — the md body is
	 * never touched); the board re-renders through the live-update
	 * watchers. Escape cancels with no write (handled by the editor). An
	 * empty value is a no-op: `renameTitle` has no empty guard.
	 *
	 * A re-render between menu-open and the Rename click detaches
	 * `titleEl`; the current element is then re-resolved by its
	 * `data-usm-path` attribute (the add-flow convention). A second
	 * invocation while an editor session is already open on the element
	 * is a no-op — nesting sessions would double-write on Enter.
	 */
	private handleMenuRename(
		target: ContextMenuTarget,
		titleEl: HTMLElement,
	): void {
		// Re-resolution: the menu's closure captured the element at
		// contextmenu time; a live-update re-render since then detaches
		// it. Find the current element (same query the add-flow uses)
		// and fall back to the captured one when the object left the
		// board.
		const current = titleEl.isConnected
			? titleEl
			: (this.mapContainerEl?.querySelector<HTMLElement>(
					`[data-usm-path="${target.path.replace(/"/g, '\\"')}"]`,
				) ?? titleEl);
		// Re-entry guard: never nest a second session on an element that
		// already hosts one.
		if (current.querySelector('.usm-inline-edit') !== null) {
			return;
		}
		// Defensive: never orphan a prior session (see startInlineEditForPath).
		this.inlineEditSession?.destroy();
		this.inlineEditSession = startInlineEdit({
			target: current,
			targetPath: target.path,
			kind: target.kind,
			initialValue: target.title,
			label: t('menu.rename'),
			onCommit: (value) => {
				if (value.length === 0) {
					return;
				}
				const file = this.app.vault.getAbstractFileByPath(
					target.path,
				) as TFile | null;
				if (file === null) {
					return;
				}
				void renameTitle(this.app, file, value).catch((err: unknown) => {
					console.error('USM: rename failed', err);
				});
			},
		});
	}

	/**
	 * Deletion flow (T022, US6 / FR-037–FR-042): a story deletes directly —
	 * its note goes to the trash and its board link is removed, no dialog
	 * (FR-041). Epic/Task/Activity/Release with children ask first (FR-038):
	 * "Delete with contents" trashes the object and every descendant
	 * recursively (FR-039, R-06); "Delete but keep contents" trashes only
	 * the object and clears the parent relation on each direct child, so
	 * children land in Unassigned with order preserved (FR-040); Cancel
	 * writes nothing.
	 *
	 * Children are discovered from the view's cached parse — identity is the
	 * resolved note path, never the display title (T021a). The relation slot
	 * a child uses to point at its parent is named after the parent's kind
	 * (`epic:` / `task:` / `activity:` / `release:`), so keep-contents clears
	 * `target.kind` on every direct child. A note already deleted externally
	 * is handled gracefully: its link is still removed, nothing throws (R-06).
	 * The board links are removed FIRST as one verified batch — the writer
	 * re-resolves every line against the current body (mirroring the move
	 * flows' mismatch convention), so a concurrent board edit inside the
	 * dialog window aborts the whole delete before any note is trashed.
	 * Writes touch only the deleted objects, the relation-cleared children
	 * and the board file (FR-042).
	 */
	private async handleMenuDelete(target: ContextMenuTarget): Promise<void> {
		const boardFile = this.file;
		if (boardFile === null) {
			return;
		}
		// Stories delete directly (FR-041); objects with children ask first
		// (FR-038). The cache is from the last render — the same state the
		// user is looking at when they open the menu.
		const children =
			target.kind === 'story'
				? []
				: this.collectChildren(target.kind, target.path);
		let outcome: DeleteChoice = 'with-contents';
		if (children.length > 0) {
			const choice = await confirmDelete(this.app, {
				title: t('dialog.delete.title'),
				message: t('dialog.delete.message'),
			});
			if (choice === 'cancel') {
				return;
			}
			outcome = choice;
		}
		// The view may have closed while the dialog was open — never half-
		// delete (note trashed, board link left behind) when nothing can
		// re-render the outcome.
		if (this.file === null) {
			return;
		}
		// Deletion set: the object's own board lines (a wikilink may occur
		// more than once), plus every descendant for "with contents".
		const trashPaths = new Set<string>([target.path]);
		const removals: BoardLineRemoval[] = this.boardLinesOf(
			target.kind,
			target.path,
		);
		if (outcome === 'with-contents') {
			for (const descendant of this.collectDescendants(
				target.kind,
				target.path,
				new Set<string>([target.path]),
			)) {
				trashPaths.add(descendant.path);
				removals.push({
					lineIndex: descendant.bodyLineIndex,
					targetPath: descendant.path,
				});
			}
		}
		// The board write goes FIRST, as one verified batch: every line must
		// still resolve to the expected note (or to no file — R-06), the
		// same convention as the move flows. A mismatch refuses the whole
		// write — `vault.process` aborts, nothing is written — so the delete
		// aborts before a single note is trashed: no wrong-line removal, no
		// half-delete. The error surfaces through the menu's
		// 'USM: deletion failed' log and the render stays intact.
		await removeBoardLinks(this.app, boardFile, removals);
		// Trash the notes — root first, then per deletion-walk level: stories
		// before hierarchy children (collectChildren pushes stories first),
		// so the recorded order follows the walk, not the board line order.
		// A note already gone externally is skipped (R-06): its link was
		// already removed above and nothing throws.
		for (const path of trashPaths) {
			const file = this.app.vault.getAbstractFileByPath(path) as TFile | null;
			if (file !== null) {
				await deleteNote(this.app, file);
			}
		}
		// Keep-contents: clear the parent relation on each direct child —
		// the slot is named after the parent's kind (FR-040).
		if (outcome === 'keep-contents' && target.kind !== 'story') {
			for (const child of children) {
				const file = this.app.vault.getAbstractFileByPath(
					child.path,
				) as TFile | null;
				if (file !== null) {
					await clearRelationSlot(this.app, file, target.kind);
				}
			}
		}
		await this.renderAfterWrite(boardFile);
	}

	/**
	 * T024 (US7) — the duplication flow (FR-043–FR-048): the entry point
	 * behind the context menu's Duplicate action and the Alt-drag copy.
	 * Stories copy directly (FR-046); objects with children ask first
	 * (FR-044 — the dialog copy comes from `en.ts`, never hardcoded). The
	 * children come from the last render's cache — the state the user is
	 * looking at when the menu opens or the drag ends.
	 */
	private async handleDuplicate(
		kind: BoardObjectKind,
		path: string,
	): Promise<void> {
		const children = kind === 'story' ? [] : this.collectChildren(kind, path);
		let withContents = false;
		if (children.length > 0) {
			const choice = await confirmDuplicate(this.app, {
				title: t('dialog.duplicate.title'),
				message: t('dialog.duplicate.message'),
			});
			if (choice === 'cancel') {
				return;
			}
			withContents = choice === 'with-contents';
		}
		// The view may have closed while the dialog was open — never copy
		// when nothing can re-render the outcome (the delete flow's guard).
		if (this.file === null) {
			return;
		}
		await this.duplicateTree(kind, path, withContents);
	}

	/**
	 * The duplicate core (T024). Plans fresh E-10 titles for the source
	 * and (with contents) its descendants against the board folder's note
	 * titles, creates the copies with remapped relation slots, then inserts
	 * the copy group as one contiguous block after the source's board
	 * position — the add flows' insertion points (story/epic/release: after
	 * the source line; task/activity: after the source's whole block).
	 * Notes are created BEFORE the board lines: a refused creation aborts
	 * before any link is added, so no dangling link can appear. Writes
	 * touch only the copies and the board file (FR-042 shape).
	 */
	private async duplicateTree(
		kind: BoardObjectKind,
		sourcePath: string,
		withContents: boolean,
	): Promise<void> {
		const boardFile = this.file;
		if (boardFile === null) {
			return;
		}
		const sourceFile = this.app.vault.getAbstractFileByPath(
			sourcePath,
		) as TFile | null;
		if (sourceFile === null) {
			// R-06: the note is gone externally — nothing to copy.
			return;
		}

		// The source's board position anchors the copy group. A wikilink may
		// occur more than once — the first occurrence wins.
		let sourceBodyLine: number | undefined;
		if (kind === 'story') {
			const lines = this.cachedStories()
				.filter((story) => story.targetPath === sourcePath)
				.map((story) => story.bodyLineIndex);
			sourceBodyLine = lines.length > 0 ? Math.min(...lines) : undefined;
		} else {
			sourceBodyLine = this.hierarchy.find(
				(node) => node.kind === kind && node.targetPath === sourcePath,
			)?.bodyLineIndex;
		}
		if (sourceBodyLine === undefined) {
			// Not on the board (anymore) — nowhere to anchor the copy.
			return;
		}
		const sourceEntry =
			kind === 'story'
				? undefined
				: this.hierarchy.find(
						(node) => node.kind === kind && node.targetPath === sourcePath,
					);

		// Plan pass: fresh E-10 titles for the source and every descendant,
		// computed against the folder's sibling titles plus the titles taken
		// during this run. The remap (old basename → copy's file name)
		// rewrites relation slots that point at a copied note; slots pointing
		// elsewhere (the source's own parent, say) survive untouched.
		// A child may be linked several times on the board (the delete flow
		// supports that state) — plan ONE copy per note, first occurrence
		// winning, mirroring the source anchor rule above.
		const seen = new Set<string>([sourcePath]);
		const nodes: DeletionChild[] = [
			{ path: sourcePath, kind, bodyLineIndex: sourceBodyLine },
		];
		if (withContents) {
			for (const node of this.collectDescendants(
				kind,
				sourcePath,
				new Set([sourcePath]),
			)) {
				if (seen.has(node.path)) {
					continue;
				}
				seen.add(node.path);
				nodes.push(node);
			}
		}
		const taken = new Set(this.folderNoteNames(boardFile));
		const remap = new Map<string, string>();
		const planned: Array<{
			path: string;
			kind: BoardObjectKind;
			title: string;
			name: string;
		}> = [];
		for (const node of nodes) {
			const title = computeDuplicateTitle(
				this.noteTitleOf(node.path, node.kind),
				[...taken],
			);
			taken.add(title);
			const name = sanitizeFileName(title);
			// Block the file name too: sanitizeFileName strips path-illegal
			// characters, so two distinct titles can map onto one name, and
			// createNote refuses a name already taken in this run.
			taken.add(name);
			remap.set(this.basenameOf(node.path), name);
			planned.push({ path: node.path, kind: node.kind, title, name });
		}

		// Create pass: notes first (see the doc comment). A name taken
		// between plan and create (a concurrent edit, or a title whose
		// sanitized form hits an existing file) refuses the whole duplicate —
		// the copies made so far are trashed so the refusal leaves no orphans.
		const created: TFile[] = [];
		try {
			for (const item of planned) {
				const sourceNote = this.app.vault.getAbstractFileByPath(
					item.path,
				) as TFile | null;
				if (sourceNote === null) {
					// R-06: vanished mid-flow — skip this note, the walk continues.
					continue;
				}
				const content = buildDuplicateContent(
					await this.app.vault.read(sourceNote),
					item.title,
					remap,
				);
				const newFile = await createNote(
					this.app,
					boardFile,
					item.name,
					content,
				);
				if (newFile === null) {
					throw new Error(`USM: duplicate name taken: ${item.name}`);
				}
				created.push(newFile);
			}
		} catch (err) {
			// Best-effort: drop the copies this run already made so a refusal
			// does not litter the folder with unlinked notes.
			for (const file of created) {
				await deleteNote(this.app, file).catch(() => {});
			}
			throw err;
		}

		// Board pass: the copy group lands as one contiguous block after the
		// source's position, in walk order.
		const body = await this.readBoardBody(boardFile);
		let insertion: number;
		if (kind === 'task' || kind === 'activity') {
			insertion =
				sourceEntry === undefined
					? sourceBodyLine + 1
					: this.hierarchyBlockEnd(
							kind,
							sourceEntry,
							parseBoardLinks(body),
							boardFile,
						) + 1;
		} else {
			insertion = sourceBodyLine + 1;
		}
		for (const newFile of created) {
			await addLinkToBoard(
				this.app,
				boardFile,
				insertion,
				`- [[${this.basenameOf(newFile.path)}]]`,
			);
			insertion += 1;
		}
		await this.renderAfterWrite(boardFile);
	}

	/**
	 * The note's current title — the E-10 input. The kind's title slot:
	 * `title` for hierarchy notes, `story` falling back to `title` for
	 * stories (the `renameTitle` cascade); a missing value falls through
	 * to the file name (the parser's last cascade step).
	 */
	private noteTitleOf(path: string, kind: BoardObjectKind): string {
		const file = this.app.vault.getAbstractFileByPath(path) as TFile | null;
		if (file === null) {
			return this.basenameOf(path);
		}
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		if (frontmatter !== null && frontmatter !== undefined) {
			const keys = kind === 'story' ? ['story', 'title'] : ['title'];
			for (const key of keys) {
				const raw = getFrontmatterValue(frontmatter, key);
				if (typeof raw === 'string' && raw.trim().length > 0) {
					return raw.trim();
				}
			}
		}
		return this.basenameOf(path);
	}

	/**
	 * Names a duplicate must avoid in the board's folder — the E-10
	 * uniqueness scope. Reads the vault listing, not the parsed board, so
	 * an off-board sibling still blocks its name. Every sibling note
	 * contributes BOTH its file name AND its `title`/`story` frontmatter
	 * slot (when present), plus the board file's own name: `createNote`
	 * enforces FILE-NAME uniqueness while a note's title can differ from
	 * its file name (the add and rename flows create such notes), so the
	 * plan must dodge both. This set mirrors `createNote`'s path domain —
	 * a change to how the writer builds note paths needs a matching update
	 * here.
	 */
	private folderNoteNames(boardFile: TFile): string[] {
		const folderOf = (path: string): string => {
			const index = path.lastIndexOf('/');
			return index === -1 ? '' : path.slice(0, index);
		};
		const boardFolder = folderOf(boardFile.path);
		const names: string[] = [this.basenameOf(boardFile.path)];
		for (const file of this.app.vault.getFiles()) {
			if (
				file.path === boardFile.path ||
				folderOf(file.path) !== boardFolder
			) {
				continue;
			}
			names.push(this.basenameOf(file.path));
			const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
			const raw =
				frontmatter === null || frontmatter === undefined
					? undefined
					: (getFrontmatterValue(frontmatter, 'title') ??
							getFrontmatterValue(frontmatter, 'story'));
			if (typeof raw === 'string' && raw.trim().length > 0) {
				names.push(raw.trim());
			}
		}
		return names;
	}

	/** All story entries from the cached grid model (all occurrences). */
	private cachedStories(): StoryEntry[] {
		const stories: StoryEntry[] = [];
		if (this.model !== null) {
			for (const bucket of this.model.cells.values()) {
				stories.push(...bucket);
			}
		}
		return stories;
	}

	/**
	 * Direct children of `target` from the cached parse (T022): stories
	 * whose `<parent-kind>:` slot resolves to `path`, plus the hierarchy
	 * notes whose `parentPath` is `path` (task→epic, activity→task).
	 * Identity is the resolved note path (T021a); broken entries (no path)
	 * are never children.
	 */
	private collectChildren(
		kind: BoardObjectKind,
		path: string,
	): DeletionChild[] {
		const children: DeletionChild[] = [];
		if (kind === 'story') {
			return children;
		}
		for (const story of this.cachedStories()) {
			if (
				story.targetPath !== null &&
				story.attributes[kind]?.linkPath === path
			) {
				children.push({
					path: story.targetPath,
					kind: 'story',
					bodyLineIndex: story.bodyLineIndex,
				});
			}
		}
		// Only task and activity have hierarchy children (epic→task,
		// task→activity); epic and release children are always stories.
		const childKind: BoardObjectKind | null =
			kind === 'task' ? 'epic' : kind === 'activity' ? 'task' : null;
		if (childKind !== null) {
			for (const entry of this.hierarchy) {
				if (entry.kind === childKind && entry.parentPath === path) {
					children.push({
						path: entry.targetPath,
						kind: entry.kind,
						bodyLineIndex: entry.bodyLineIndex,
					});
				}
			}
		}
		return children;
	}

	/**
	 * Every descendant under "delete with contents" (T022, FR-039, R-06):
	 * direct children plus, recursively, the children of each hierarchy
	 * child (task→epics→stories, activity→tasks→…). Stories are leaves.
	 * `seen` guards the recursion against duplicate links and cyclic
	 * relations — a path is recursed into at most once, but every board
	 * occurrence is still collected (its link must go too).
	 */
	private collectDescendants(
		kind: BoardObjectKind,
		path: string,
		seen: Set<string>,
	): DeletionChild[] {
		const descendants: DeletionChild[] = [];
		for (const child of this.collectChildren(kind, path)) {
			descendants.push(child);
			if (child.kind !== 'story' && !seen.has(child.path)) {
				seen.add(child.path);
				descendants.push(
					...this.collectDescendants(child.kind, child.path, seen),
				);
			}
		}
		return descendants;
	}

	/**
	 * The object's own board links (a wikilink may occur more than once) as
	 * (line, expected target) pairs for the verified batch removal. Taken
	 * from the cached parse so an externally deleted note (R-06) still
	 * yields its line — a fresh parse would mark the link broken and lose
	 * the path.
	 */
	private boardLinesOf(
		kind: BoardObjectKind,
		path: string,
	): BoardLineRemoval[] {
		const lines: BoardLineRemoval[] = [];
		if (kind === 'story') {
			for (const story of this.cachedStories()) {
				if (story.targetPath === path) {
					lines.push({ lineIndex: story.bodyLineIndex, targetPath: path });
				}
			}
		} else {
			for (const entry of this.hierarchy) {
				if (entry.targetPath === path) {
					lines.push({ lineIndex: entry.bodyLineIndex, targetPath: path });
				}
			}
		}
		return lines;
	}

	/**
	 * Sync the debug metrics panel with the current state (T022, FR-020).
	 * The panel is shown only while debug mode is enabled AND the map is
	 * rendered; otherwise it is stopped and removed so there is no
	 * overhead when disabled (research R-07, quickstart Q7).
	 */
	private syncDebugPanel(): void {
		const shouldShow = this.mapContainerEl !== null && this.getDebugMode();
		if (shouldShow) {
			if (this.debugPanel === null) {
				this.debugPanel = new DebugPanel(this.containerEl, () =>
					this.contentEl.querySelectorAll('.usm-story-card').length,
				);
			}
			this.debugPanel.start();
			this.debugPanel.setRenderMs(this.lastRenderMs);
		} else if (this.debugPanel !== null) {
			this.debugPanel.stop();
			this.debugPanel = null;
		}
	}

	// --- Live updates (T019, FR-013, SC-005) ---

	/**
	 * Register the change events that drive live map updates (T019).
	 *
	 * `metadataCache.on('changed')` fires when a note's metadata is
	 * re-indexed (the primary signal); `vault.on('modify')` is a fallback
	 * for content changes. Both are filtered to the board file and its
	 * linked story files, then debounced so a burst of edits triggers a
	 * single model rebuild + re-render (research R-03, FR-013).
	 */
	private registerLiveUpdateEvents(): void {
		this.registerEvent(
			this.app.metadataCache.on('changed', (file) => {
				this.handleFileChange(file);
			}),
		);
		this.registerEvent(
			this.app.vault.on('modify', (file) => {
				this.handleFileChange(file);
			}),
		);
	}

	/**
	 * Handle a file change: if the changed note affects this map and the
	 * map is visible, schedule a debounced refresh (T019).
	 *
	 * `vault.on('modify')` passes a `TAbstractFile` (which may be a folder),
	 * so the parameter is widened to `TAbstractFile`; only the `path` is read.
	 */
	private handleFileChange(file: TAbstractFile): void {
		if (this.mapContainerEl === null) {
			return;
		}
		if (this.file === null) {
			return;
		}
		if (!this.relevantPaths.has(file.path)) {
			return;
		}
		this.refreshDebounced();
	}

	/**
	 * Rebuild the grid model from the metadata cache and re-render the map
	 * (T019). The model is rebuilt from scratch — cheap, in-memory only —
	 * and the DOM is re-rendered (research R-03).
	 */
	private refreshMap(): void {
		if (this.file === null) {
			return;
		}
		if (!this.isBoardFile(this.file)) {
			return;
		}
		this.renderMap();
	}

	/**
	 * Re-render once the metadata cache catches up with a move's writes.
	 *
	 * `vault.process()` resolves before `metadataCache` re-indexes the
	 * written file — an immediate `refreshMap()` re-renders the pre-move
	 * (stale) state, and the board visibly flip-flops onto the correct
	 * state when the debounced live-update fires 250 ms later. The
	 * `changed` event for the board file fires (with the cache already
	 * fresh) ~15–40 ms after the write, so render on that event; the
	 * bounded timeout is a safety net for a missed event. Every move
	 * rewrites the board file, so its event is the one trigger.
	 *
	 * The returned promise resolves once the re-render has landed (or the
	 * safety net fired) — the drag engine holds the source's 30% dim
	 * (FR-007) until then. Fire-and-forget callers may ignore it.
	 */
	private renderAfterWrite(file: TFile, afterRender?: () => void): Promise<void> {
		return new Promise<void>((resolve) => {
			const mc = this.app.metadataCache as unknown as {
				on?: (name: string, cb: (file: TAbstractFile) => void) => unknown;
				offref?: (ref: unknown) => void;
			};
			let done = false;
			let ref: unknown = null;
			let timer: number | null = null;
			const cleanup = (): void => {
				if (timer !== null) {
					window.clearTimeout(timer);
					timer = null;
				}
				if (ref !== null && typeof mc.offref === 'function') {
					try {
						mc.offref(ref);
					} catch {
						// Mock metadata caches may lack .offref — ignore.
					}
				}
				ref = null;
			};
			const finish = (): void => {
				if (done) {
					return;
				}
				done = true;
				cleanup();
				// Skip the re-render when the view is closed or torn down.
				if (this.mapContainerEl === null || this.file === null) {
					resolve();
					return;
				}
				// The live-update debounce was scheduled by the same write event;
				// cancel it so the re-render below (and any inline edit started by
				// the caller) are not destroyed by a redundant second render.
				this.refreshDebounced.cancel();
				this.refreshMap();
				afterRender?.();
				resolve();
			};
			ref = mc.on?.('changed', (file2) => {
				if (file2 !== null && file2.path === file.path) {
					finish();
				}
			}) ?? null;
			timer = window.setTimeout(finish, 200);
		});
	}

	/** The last built grid model (for the renderer / debug panel). */
	getModel(): GridModel | null {
		return this.model;
	}

	/**
	 * Re-sync the debug panel with the current `debugMode` setting (T022).
	 * Called when the setting changes so the panel appears/disappears
	 * immediately without waiting for the next render (quickstart Q7).
	 */
	refreshDebugPanel(): void {
		this.syncDebugPanel();
	}
}

/**
 * Re-sync the debug panel on every open board view (T022). Called by the
 * settings tab when `debugMode` changes so the metrics overlay appears or
 * disappears immediately (quickstart Q7).
 */
export function refreshBoardDebugPanels(app: App): void {
	for (const leaf of app.workspace.getLeavesOfType(BOARD_VIEW_TYPE)) {
		if (leaf.view instanceof BoardView) {
			leaf.view.refreshDebugPanel();
		}
	}
}

/**
 * Write the `usm-view` value to the board file frontmatter (T046, FR-026).
 *
 * Uses `vault.process()` for an atomic read-modify-write. Skips the write
 * when the new value equals the current frontmatter value (no-op writes
 * avoided, R-15). The write is the only frontmatter mutation the plugin
 * performs (FR-028).
 *
 * @param app - The Obsidian app.
 * @param file - The board file.
 * @param view - The view value to write.
 */
export async function writeUsmView(
	app: App,
	file: TFile,
	view: UsmView,
): Promise<void> {
	const config = readBoardConfig(app, file);
	if (config.usmView === view) {
		return; // No-op: the value is already correct.
	}
	await app.vault.process(file, (data) =>
		updateUsmViewInContent(data, view),
	);
}

/**
 * Update the `usm-view` value in the raw file content (T046).
 *
 * If the file has frontmatter, the `usm-view` line is updated (or added).
 * If the file has no frontmatter, a new frontmatter block is prepended.
 *
 * @param data - The raw file content.
 * @param view - The view value to write.
 * @returns The updated file content.
 */
function updateUsmViewInContent(data: string, view: UsmView): string {
	const viewLine = `usm-view: ${view}`;
	const fmMatch = data.match(/^---\r?\n([\s\S]*?)\r?\n---/);
	if (fmMatch === null) {
		// No frontmatter: prepend a new block.
		return `---\n${viewLine}\n---\n${data}`;
	}
	const lines = (fmMatch[1] ?? '').split(/\r?\n/);
	let replaced = false;
	for (let i = 0; i < lines.length; i += 1) {
		if (/^\s*usm-view\s*:/i.test(lines[i] ?? '')) {
			lines[i] = viewLine;
			replaced = true;
			break;
		}
	}
	if (!replaced) {
		lines.unshift(viewLine);
	}
	const newFm = `---\n${lines.join('\n')}\n---`;
	return data.replace(fmMatch[0], newFm);
}

/**
 * Register the file-open handler that restores and persists the
 * `usm-view` for board notes (T047, FR-026, FR-027).
 *
 * On each activation of a board note:
 * (a) read `usm-view` from the frontmatter;
 * (b) if the value is `map` (or missing/unrecognized) and the active leaf
 *     is not already the custom view, switch the leaf to the
 *     `usm-board-view`; if the value is `edit`/`preview`, ensure the native
 *     `MarkdownView` is in the corresponding mode (source/preview);
 * (c) detect the currently-active view and, when it differs from the
 *     frontmatter value, call the `usm-view` write (T046).
 *
 * Called from the plugin lifecycle (T048).
 */
export function registerBoardViewRouting(plugin: Plugin): void {
	const app = plugin.app;
	plugin.registerEvent(
		app.workspace.on('file-open', (file) => {
			if (file === null) {
				return;
			}
			// Ensure the dedicated view-switch button is present in the
			// active view (FR-027, amended): the plugin's own board view
			// adds it in onload; the native Markdown view needs it added
			// here (the plugin cannot extend its pane menu).
			ensureViewSwitchActionForLeaf(app, file);
			void handleBoardFileOpen(app, file);
		}),
	);
	// Iteration 3: `file-open` fires only when the active file changes.
	// A view-type switch (board → Markdown) for the same file does NOT
	// fire `file-open`, so the button is never added to the new
	// MarkdownView. `active-leaf-change` fires on every active-leaf
	// change, including view-type switches (confirmed by bundle analysis
	// of Obsidian 1.14.5: `setViewState` → `requestActiveLeafEvents()` →
	// `trigger("active-leaf-change", leaf)`), so we use it to ensure the
	// button is present after a switch. The handler does NOT call
	// `handleBoardFileOpen` (the routing logic is already handled by the
	// `file-open` listener; calling it here would cause unwanted view
	// switches on tab re-activation).
	plugin.registerEvent(
		app.workspace.on('active-leaf-change', (leaf) => {
			if (leaf === null) {
				return;
			}
			const view = leaf.view;
			if (view instanceof FileView) {
				const file = view.file;
				if (file !== null) {
					ensureViewSwitchActionForLeaf(app, file);
					// Defect 4: sync the native source/preview toggle
					// visibility (hidden for board notes, restored for
					// non-board notes). Defect 5: also removes the plugin's
					// view-switch button when the current file is non-board.
					if (view instanceof MarkdownView) {
						void syncNativeModeToggle(app, view, file);
					}
				}
			}
		}),
	);
}

/**
 * Route a board file on open (T047). Reads the board config from the
 * metadata cache; when the cache has not indexed the frontmatter yet
 * (first-open race), falls back to a direct vault read so a board note is
 * routed to the map view even before the cache is warm (Bug 1). Then
 * restores the last-selected view or persists the current one, per the
 * restore-vs-persist logic.
 *
 * The routing is tolerant of the leaf not being ready (defect 1): on every
 * fresh open Obsidian fires `file-open` while the new leaf's view is still
 * initializing, so a single `setViewState` can be dropped. The routing
 * therefore retries a bounded number of times (see
 * {@link scheduleRouteRetry}) until the view settles.
 *
 * @param app - The Obsidian app.
 * @param file - The board file.
 */
export async function handleBoardFileOpen(
	app: App,
	file: TFile,
): Promise<void> {
	await routeBoardFileOpen(app, file, 1);
}

/**
 * One routing attempt for a board file (defect 1). Returns `true` when the
 * routing is complete (the view matches the frontmatter, or the file is not
 * a board note) and `false` when the leaf is not ready yet and a retry
 * should be scheduled.
 */
async function routeBoardFileOpen(
	app: App,
	file: TFile,
	attempt: number,
): Promise<boolean> {
	let config = readBoardConfig(app, file);
	if (!config.isBoard) {
		// The metadata cache may not have indexed the frontmatter yet on
		// the first open. Fall back to a direct vault read so a board note
		// is routed correctly even before the cache is warm.
		const data = await app.vault.read(file);
		config = parseBoardConfigFromContent(data);
		if (!config.isBoard) {
			return true; // Not a board note — nothing to route.
		}
	}
	const desiredView = config.usmView;
	const leaf = findLeafWithFile(app, file);
	if (leaf === null) {
		// The leaf is not registered yet (fresh open). Retry until the
		// bounded budget is exhausted.
		return scheduleRouteRetry(app, file, desiredView, attempt);
	}
	const currentView = detectCurrentView(leaf.view);

	// If the current view matches the frontmatter, the routing is complete.
	if (currentView === desiredView) {
		return true;
	}

	// A fresh open always lands in the default Markdown source view
	// ('edit'). When the frontmatter records a different view (or the
	// current view is unknown), this is the "open" case: restore the
	// last-selected view (step b). A user switch to the default 'edit'
	// view is indistinguishable from a fresh open and is treated as a
	// fresh open — a documented limitation of the event-based
	// detection (research R-16).
	if (currentView === 'edit' || currentView === null) {
		restoreView(leaf, file, desiredView);
		// The `setViewState` may be dropped if the leaf is still
		// initializing (defect 1). Retry until the view actually settles.
		return scheduleRouteRetry(app, file, desiredView, attempt);
	}

	// Otherwise, the user switched to a non-default view (map/preview)
	// (step c). Persist the current view.
	void writeUsmView(app, file, currentView);
	return true;
}

/**
 * Schedule a bounded retry of the routing (defect 1). Returns `true` when
 * the retry budget is exhausted (no more retries) and `false` when a retry
 * has been scheduled. The retry stops early when the view already matches
 * the desired view or the file is no longer a board note, so a mere tab
 * re-activation (view already correct) never triggers a switch or a
 * spurious write (expected behavior #1).
 */
function scheduleRouteRetry(
	app: App,
	file: TFile,
	desiredView: UsmView,
	attempt: number,
): boolean {
	if (attempt >= ROUTE_MAX_ATTEMPTS) {
		return true; // Budget exhausted — stop retrying.
	}
	window.setTimeout(() => {
		void (async (): Promise<void> => {
			// Stop early if the view already matches the desired view.
			const leaf = findLeafWithFile(app, file);
			if (leaf !== null && detectCurrentView(leaf.view) === desiredView) {
				return;
			}
			// Stop early if the file is no longer a board note (e.g. the
			// user removed the flag while the retry was pending).
			if (!(await isBoardFileContent(app, file))) {
				return;
			}
			await routeBoardFileOpen(app, file, attempt + 1);
		})();
	}, ROUTE_RETRY_DELAY_MS);
	return false;
}

/**
 * Whether the file's content marks it as a board note (`usm-board: true`),
 * reading the metadata cache first and falling back to a direct vault read
 * (defect 1 retry guard).
 */
async function isBoardFileContent(app: App, file: TFile): Promise<boolean> {
	if (readBoardConfig(app, file).isBoard) {
		return true;
	}
	const data = await app.vault.read(file);
	return parseBoardConfigFromContent(data).isBoard;
}

/**
 * Remove the plugin's view-switch button from a `MarkdownView` (Defect 5).
 * Obsidian has no public `removeAction`, so the element returned by
 * `addAction` is removed directly from the DOM and dropped from the
 * tracking structures. Clearing the set lets a later navigation back to a
 * board note re-add the button (the guard re-enters the add path).
 *
 * @param view - The MarkdownView whose plugin button to remove.
 */
function removeViewSwitchAction(view: MarkdownView): void {
	const el = markdownViewSwitchActionEls.get(view);
	if (el !== undefined) {
		el.remove();
	}
	markdownViewSwitchActionEls.delete(view);
	markdownViewsWithSwitchAction.delete(view);
}

/**
 * Hide or show the native MarkdownView source/preview toggle
 * (`modeButtonEl`). The property is internal to Obsidian (not in
 * `obsidian.d.ts`), so access is defensive: a structural cast with an
 * optional check, and a silent no-op when the element is absent (e.g. a
 * future Obsidian version renames the property).
 *
 * @param view - The MarkdownView whose native toggle to toggle.
 * @param visible - Whether the native toggle should be visible.
 */
function setNativeModeToggleVisible(
	view: MarkdownView,
	visible: boolean,
): void {
	const el = (view as unknown as { modeButtonEl?: HTMLElement }).modeButtonEl;
	if (el === undefined || el === null) {
		return;
	}
	if (visible) {
		el.show();
	} else {
		el.hide();
	}
}

/**
 * Synchronize the native MarkdownView source/preview toggle visibility
 * with the current file's board status. The native toggle is hidden when
 * the view has the plugin's view-switch button AND the current file is a
 * board note (to avoid two overlapping view-switch buttons, Defect 4);
 * it is restored (shown) otherwise.
 *
 * @param app - The Obsidian app.
 * @param view - The MarkdownView to synchronize.
 * @param file - The file currently shown in the view.
 */
async function syncNativeModeToggle(
	app: App,
	view: MarkdownView,
	file: TFile,
): Promise<void> {
	const isBoard = await isBoardFileContent(app, file);
	const hasPluginButton = markdownViewsWithSwitchAction.has(view);
	// Defect 5: when the view no longer shows a board note, remove the
	// plugin's view-switch button (it would be inert) so only the native
	// toggle remains. The delete also clears the tracking structures so a
	// later navigation back to a board note re-adds the button.
	if (!isBoard && hasPluginButton) {
		removeViewSwitchAction(view);
	}
	setNativeModeToggleVisible(view, !(hasPluginButton && isBoard));
}

/**
 * Detect the current view type for a leaf (T047).
 *
 * @param view - The view in the leaf.
 * @returns The view type ('map', 'edit', or 'preview'), or null if unknown.
 */
function detectCurrentView(view: unknown): UsmView | null {
	if (view instanceof BoardView) {
		return 'map';
	}
	if (view instanceof MarkdownView) {
		return view.getMode() === 'source' ? 'edit' : 'preview';
	}
	return null;
}

/**
 * Restore the view for a board note (T047, step b).
 *
 * Sets the leaf's view state to the desired view. For `map`, the leaf is
 * switched to the custom board view; for `edit`/`preview`, the leaf is
 * switched to the native Markdown view in the corresponding mode
 * (source/preview). Using `setViewState` (rather than a command) keeps the
 * code fully typed and works regardless of the leaf's current view.
 *
 * @param leaf - The workspace leaf.
 * @param file - The board file.
 * @param view - The view to restore.
 */
function restoreView(leaf: WorkspaceLeaf, file: TFile, view: UsmView): void {
	if (view === 'map') {
		void leaf.setViewState({
			type: BOARD_VIEW_TYPE,
			state: { file: file.path },
		});
	} else {
		const mode = view === 'edit' ? 'source' : 'preview';
		void leaf.setViewState({
			type: 'markdown',
			state: { file: file.path, mode },
		});
	}
}

/**
 * Find the leaf that currently has `file` open in a file-backed view
 * (Markdown or board). Returns `null` when no such leaf is found.
 */
export function findLeafWithFile(
	app: App,
	file: TFile,
): WorkspaceLeaf | null {
	const leaves = [
		...app.workspace.getLeavesOfType('markdown'),
		...app.workspace.getLeavesOfType(BOARD_VIEW_TYPE),
	];
	for (const leaf of leaves) {
		const view = leaf.view;
		if (view instanceof FileView && view.file === file) {
			return leaf;
		}
	}
	return null;
}

/**
 * Show the view-switch menu for a board note (FR-027, amended). The menu
 * lists the three view options with the current one checked. Selecting an
 * option invokes `onSelect` with the chosen view.
 *
 * @param evt - The mouse event that triggered the menu (used to position
 *     it).
 * @param current - The current view (used to mark the active option).
 * @param onSelect - Callback invoked with the chosen view.
 */
function showViewSwitchMenu(
	evt: MouseEvent,
	current: UsmView,
	onSelect: (view: UsmView) => void,
): void {
	// Build the menu, add the items, then load and show it (Defect 2a).
	// `Menu.forEvent` (the one-liner) requires Obsidian 1.6.0, so we use
	// `new Menu()` + `showAtMouseEvent` (available since 0.12.6, below the
	// 1.1.0 minAppVersion). Two things matter for the menu to actually
	// appear: the items must be added BEFORE the menu is shown (`addItem`
	// only works while the menu is not shown yet), and `load()` must be
	// called so the menu builds its DOM — without it, `showAtMouseEvent`
	// positions an empty menu and nothing is displayed.
	const menu = new Menu();
	const options: Array<{ view: UsmView; label: string; icon: IconName }> = [
		{ view: 'map', label: t('view.board'), icon: 'layout-dashboard' },
		{ view: 'edit', label: t('view.edit'), icon: 'pencil' },
		{ view: 'preview', label: t('view.preview'), icon: 'eye' },
	];
	for (const option of options) {
		menu.addItem((item) => {
			item
				.setTitle(option.label)
				.setIcon(option.icon)
				.setChecked(option.view === current)
				.onClick(() => onSelect(option.view));
		});
	}
	menu.load();
	menu.showAtMouseEvent(evt);
}

/**
 * Ensure the dedicated view-switch button is present in the active view
 * for a board file (FR-027, amended). The plugin's own board view adds the
 * button in `onload`; the native `MarkdownView` (used for "Edit MD" /
 * "View MD") needs it added here because the plugin cannot extend its pane
 * menu. The button is added once per view instance (tracked in
 * {@link markdownViewsWithSwitchAction}) so repeated `file-open` events do
 * not duplicate it.
 *
 * The action's callback reads the view's current file at click time and
 * only offers the switch when that file is a board note (a defensive
 * fallback). When the view later shows a non-board note, the button is
 * removed entirely (see {@link syncNativeModeToggle}, Defect 5), so the
 * inert-click path is rarely reached.
 *
 * @param app - The Obsidian app.
 * @param file - The board file.
 */
export function ensureViewSwitchActionForLeaf(
	app: App,
	file: TFile,
): void {
	const leaf = findLeafWithFile(app, file);
	if (leaf === null) {
		return;
	}
	const view = leaf.view;
	if (view instanceof BoardView) {
		// The board view manages its own button (added in onload).
		return;
	}
	if (
		view instanceof MarkdownView &&
		!markdownViewsWithSwitchAction.has(view)
	) {
		// Mark the view synchronously so concurrent `file-open` events do not
		// schedule duplicate adds (Defect 2b). The actual `addAction` is
		// deferred behind an async board check (the metadata cache may not
		// have indexed the frontmatter yet on the first open).
		markdownViewsWithSwitchAction.add(view);
		void (async (): Promise<void> => {
			// Only add the button for board notes (Defect 2b): non-board notes
			// keep only Obsidian's native source/preview toggle.
			if (!(await isBoardFileContent(app, file))) {
				return;
			}
			const actionEl = view.addAction(
				VIEW_SWITCH_ICON,
				t('view.switch'),
				async (evt) => {
					const currentFile = view.file;
					if (currentFile === null) {
						return;
					}
					// Defensive re-check at click time (guards against a race
					// where the file changes between the event and the click;
					// normally the button is already removed for non-board
					// files, Defect 5).
					if (!(await isBoardFileContent(app, currentFile))) {
						return;
					}
					const current = detectCurrentView(view) ?? 'edit';
					showViewSwitchMenu(evt, current, (chosen) => {
						restoreView(leaf, currentFile, chosen);
						void writeUsmView(app, currentFile, chosen);
					});
				},
			);
			// Store the element so it can be removed when the view later
			// shows a non-board note (Defect 5).
			markdownViewSwitchActionEls.set(view, actionEl);
			// Defect 4: hide the native source/preview toggle — the
			// plugin's button replaces it for board notes.
			setNativeModeToggleVisible(view, false);
		})();
	}
}
