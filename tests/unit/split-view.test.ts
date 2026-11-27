/**
 * Unit tests for the split view module (T009, research R-01).
 *
 * Covers the FR-049–FR-050 contract:
 * - the right pane opens next to the board leaf (`createLeafBySplit`);
 * - the file opens in the native Markdown editor (`leaf.openFile`);
 * - when the split is already active, the file opens as a new tab in the
 *   existing right pane (no new leaf is created);
 * - when the tracked right pane is no longer in the workspace (closed or
 *   replaced), a fresh split is created.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { App, TFile, WorkspaceLeaf } from 'obsidian';
import { openInSplitView, resetSplitViewState } from '../../src/ui/split-view';

interface MockLeaf {
	type: string;
	openFile: ReturnType<typeof vi.fn>;
}

interface MockApp {
	app: App;
	leaves: MockLeaf[];
	boardLeaf: MockLeaf;
}

function createMockApp(): MockApp {
	const leaves: MockLeaf[] = [];
	const boardLeaf: MockLeaf = { type: 'usm-board-view', openFile: vi.fn() };
	leaves.push(boardLeaf);
	const app = {
		workspace: {
			getLeavesOfType: (type: string) => leaves.filter((leaf) => leaf.type === type),
			createLeafBySplit: (_leaf: WorkspaceLeaf, _direction?: string, _before?: boolean) => {
				const right: MockLeaf = { type: 'markdown', openFile: vi.fn() };
				leaves.push(right);
				return right as unknown as WorkspaceLeaf;
			},
			getLeaf: () => {
				const right: MockLeaf = { type: 'markdown', openFile: vi.fn() };
				leaves.push(right);
				return right as unknown as WorkspaceLeaf;
			},
		},
	} as unknown as App;
	return { app, leaves, boardLeaf };
}

const file = { path: 'Story.md' } as TFile;

beforeEach(() => {
	resetSplitViewState();
});

describe('openInSplitView (T009)', () => {
	it('creates a fresh right pane next to the board leaf (FR-049)', async () => {
		const { app, leaves, boardLeaf } = createMockApp();

		const leaf = await openInSplitView(app, file);

		// The right pane is a new leaf adjacent to the board leaf — the board
		// leaf itself is left untouched.
		expect(leaf).not.toBe(boardLeaf);
		expect(leaves).toContain(leaf);
		expect(boardLeaf.openFile).not.toHaveBeenCalled();
		// The file opens in the native Markdown editor (FR-051).
		expect(leaf.openFile).toHaveBeenCalledWith(file);
	});

	it('reuses the existing right pane when the split is already active (FR-050)', async () => {
		const { app, leaves, boardLeaf } = createMockApp();

		const first = (await openInSplitView(app, file)) as unknown as MockLeaf;
		const second = (await openInSplitView(app, file)) as unknown as MockLeaf;

		expect(second).toBe(first);
		// No second leaf was created — the file opened as a new tab in the pane.
		expect(leaves.filter((leaf) => leaf.type === 'markdown')).toHaveLength(1);
		expect(first.openFile).toHaveBeenCalledTimes(2);
		expect(boardLeaf.openFile).not.toHaveBeenCalled();
	});

	it('creates a fresh right pane when the tracked pane was closed by the user', async () => {
		const { app, leaves } = createMockApp();

		const first = (await openInSplitView(app, file)) as unknown as MockLeaf;
		// Simulate the user closing the right pane (it leaves the workspace).
		const remaining = leaves.filter((leaf) => leaf !== first);
		(app as unknown as { workspace: { getLeavesOfType: (type: string) => unknown[] } })
			.workspace.getLeavesOfType = (type: string) =>
				remaining.filter((leaf) => leaf.type === type);

		const second = await openInSplitView(app, file);

		expect(second).not.toBe(first);
		expect(second.openFile).toHaveBeenCalledWith(file);
	});

	it('falls back to the active-leaf split when no board leaf exists', async () => {
		const { app, leaves } = createMockApp();
		// Remove the board leaf from the workspace.
		const board = leaves[0];
		(app as unknown as { workspace: { getLeavesOfType: (type: string) => unknown[] } })
			.workspace.getLeavesOfType = (type: string) =>
				leaves.filter((leaf) => leaf.type === type && leaf !== board);

		const leaf = await openInSplitView(app, file);

		expect(leaf.openFile).toHaveBeenCalledWith(file);
	});
});
