/**
 * Split view (T009, research R-01).
 *
 * Clicks on an object and the context-menu Edit action open the file in a
 * side-by-side horizontal split: the board stays as the left pane and an
 * Obsidian-native Markdown editor opens in the right pane (FR-049–FR-051).
 * The right pane is a native Obsidian leaf — no plugin-implemented editor.
 *
 * Reuse when the split is already active (FR-050): a plugin-created right
 * pane is tracked; if it is still alive (still present in the workspace
 * as a Markdown leaf), the file opens as a new tab in it. If the user has
 * closed or replaced the right pane, a fresh split is created instead of
 * reusing a dead leaf. The board leaf is never moved or switched.
 */
import { App, TFile, WorkspaceLeaf } from 'obsidian';

/** Mirrors `BOARD_VIEW_TYPE` from src/obsidian/board-view.ts (stable string). */
const BOARD_VIEW_TYPE = 'usm-board-view';

/** The last right-pane leaf the plugin created (tracked for reuse/liveness). */
let trackedRightLeaf: WorkspaceLeaf | null = null;

/**
 * Open `file` in the split view's right pane (FR-049–FR-050). Reuses the
 * existing right pane when it is still active; otherwise creates a new
 * right pane next to the board leaf.
 *
 * @param app - The Obsidian app.
 * @param file - The note to open in the native Markdown editor.
 * @returns The right pane leaf (reused or newly created).
 */
export async function openInSplitView(app: App, file: TFile): Promise<WorkspaceLeaf> {
	const existing = trackedRightLeaf;
	if (existing !== null && isTrackedLeafAlive(app, existing)) {
		// Split already active: the file opens as a new tab in the right pane.
		await existing.openFile(file);
		return existing;
	}
	const right = createRightLeaf(app);
	await right.openFile(file);
	trackedRightLeaf = right;
	return right;
}

/** Create the right-pane leaf adjacent to the board leaf (or the active leaf). */
function createRightLeaf(app: App): WorkspaceLeaf {
	const boardLeaf = app.workspace.getLeavesOfType(BOARD_VIEW_TYPE)[0] ?? null;
	if (boardLeaf !== null) {
		// Splitting the board leaf keeps it as the left pane (FR-049).
		return app.workspace.createLeafBySplit(boardLeaf, 'vertical', false);
	}
	return app.workspace.getLeaf('split', 'vertical');
}

/** True when the tracked leaf is still present in the workspace as a Markdown leaf. */
function isTrackedLeafAlive(app: App, leaf: WorkspaceLeaf): boolean {
	return app.workspace.getLeavesOfType('markdown').includes(leaf);
}

/**
 * Reset the tracked right-pane leaf. Used by tests; in production the leaf
 * is only replaced or cleared by the reuse logic above.
 */
export function resetSplitViewState(): void {
	trackedRightLeaf = null;
}
