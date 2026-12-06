/**
 * Functional vault mock for view-level integration tests.
 *
 * `tests/helpers/fixture-app.ts` is read-only (no write primitives); the
 * board-editing flows (add / rename / delete) need a vault whose `read`,
 * `process`, `create` and `getAbstractFileByPath` actually mutate an
 * in-memory store, plus a metadata cache rebuilt from the current bytes on
 * every read (mirrors the real cache closely enough for the board model —
 * the pattern originates in tests/integration/live-update.test.ts).
 *
 * `mountBoardView` opens a real {@link BoardView} on the mock (the same
 * lifecycle the live-update tests drive: `onload()` + `onLoadFile()`), and
 * `captureMenu` records the native-menu items so tests can click actions
 * the way a user would.
 */
import type { App, TFile } from 'obsidian';
import { Menu } from 'obsidian';
import { vi } from 'vitest';
import { BoardView } from '../../src/obsidian/board-view';

const WIKILINK_RE = /\[\[([^[\]]+)\]\]/g;

/** Build a metadata-cache entry from raw Markdown (mirrors the real cache). */
function buildCache(content: string): Record<string, unknown> {
	const lines = content.split('\n');
	let frontmatter: Record<string, unknown> | null = null;
	let endLine = -1;
	if (lines[0]?.trim() === '---') {
		for (let i = 1; i < lines.length; i++) {
			if (lines[i]?.trim() !== '---') {
				continue;
			}
			frontmatter = {};
			for (let j = 1; j < i; j++) {
				const line = lines[j] ?? '';
				const colon = line.indexOf(':');
				if (colon <= 0) {
					continue;
				}
				const key = line.slice(0, colon).trim();
				let value: unknown = line.slice(colon + 1).trim();
				if (typeof value === 'string') {
					const lower = value.toLowerCase();
					if (lower === 'true') {
						value = true;
					} else if (lower === 'false') {
						value = false;
					} else if (
						value.length >= 2 &&
						((value.startsWith('"') && value.endsWith('"')) ||
							(value.startsWith("'") && value.endsWith("'")))
					) {
						value = value.slice(1, -1);
					}
				}
				if (key.length > 0) {
					frontmatter[key] = value;
				}
			}
			endLine = i;
			break;
		}
	}
	const bodyStartLine = endLine >= 0 ? endLine + 1 : 0;
	const links: unknown[] = [];
	for (let i = bodyStartLine; i < lines.length; i++) {
		const line = lines[i] ?? '';
		for (const match of line.matchAll(WIKILINK_RE)) {
			const original = match[0] ?? '';
			const inner = match[1] ?? '';
			const pipeIndex = inner.indexOf('|');
			const target = pipeIndex >= 0 ? inner.slice(0, pipeIndex) : inner;
			const col = match.index ?? 0;
			links.push({
				original,
				link: target,
				position: {
					start: { line: i, col },
					end: { line: i, col: col + original.length },
				},
			});
		}
	}
	const cache: Record<string, unknown> = { links };
	if (frontmatter !== null) {
		cache.frontmatter = frontmatter;
		cache.frontmatterPosition = {
			start: { line: 0, col: 0 },
			end: { line: endLine, col: (lines[endLine] ?? '').length },
		};
	}
	return cache;
}

/** A workspace leaf stub recording the file opened in it (T025). */
interface SplitLeaf {
	type: string;
	file: TFile | null;
	openFile: (file: TFile) => Promise<void>;
}

/** A functional vault mock: reads, atomic process writes, note creation. */
export interface BoardVaultMock {
	app: App;
	file: (path: string) => TFile;
	content: (path: string) => string;
	/** Paths passed to `fileManager.trashFile`, in call order (T022). */
	trashed: string[];
	/**
	 * Files open in the split view's right pane(s), in leaf order
	 * (T025 wiring assertions, FR-049–FR-050).
	 */
	splitOpenedFiles: () => string[];
	/**
	 * Drop a file from the vault outside any flow — simulates a note
	 * deleted externally while the view still shows it (FR-041/R-06).
	 */
	remove: (path: string) => void;
	/** Deliver a `metadataCache`/`vault` event to the view's listeners. */
	fire: (event: string, file: TFile) => void;
}

/** Create a vault mock over `initial` file contents. */
export function createBoardVault(
	initial: Record<string, string>,
): BoardVaultMock {
	const store = new Map<string, string>(Object.entries(initial));
	const files = new Map<string, TFile>();
	const refresh = (): void => {
		files.clear();
		for (const path of store.keys()) {
			files.set(path, {
				path,
				basename: path.replace(/\.md$/, ''),
			} as TFile);
		}
	};
	refresh();
	const trashed: string[] = [];
	const listeners: Array<{ name: string; cb: (file: TFile) => void }> = [];
	const on = (name: string, cb: (file: TFile) => void) => {
		listeners.push({ name, cb });
		return { name, cb };
	};
	// Split-view workspace stubs (T025, FR-049): the board leaf exists so
	// src/ui/split-view.ts can split a Markdown right pane beside it; the
	// created leaves record the file opened in them.
	const splitLeaves: SplitLeaf[] = [];
	const boardLeaf: SplitLeaf = {
		type: 'usm-board-view',
		file: null,
		openFile: async () => {},
	};
	splitLeaves.push(boardLeaf);
	const createMarkdownLeaf = (): SplitLeaf => {
		const leaf: SplitLeaf = {
			type: 'markdown',
			file: null,
			openFile: async (file: TFile) => {
				leaf.file = file;
			},
		};
		splitLeaves.push(leaf);
		return leaf;
	};
	const app = {
		metadataCache: {
			getFileCache: (f: TFile) => buildCache(store.get(f.path) ?? ''),
			getFirstLinkpathDest: (link: string): TFile | null => {
				const target = (link.split('#')[0] ?? '').trim();
				for (const file of files.values()) {
					if (file.path === target || file.basename === target) {
						return file;
					}
				}
				return null;
			},
			on,
		},
		vault: {
			on,
			read: async (f: TFile) => store.get(f.path) ?? '',
			process: async (f: TFile, fn: (data: string) => string) => {
				const next = fn(store.get(f.path) ?? '');
				store.set(f.path, next);
				return next;
			},
			create: async (path: string, content: string): Promise<TFile> => {
				store.set(path, content);
				refresh();
				return files.get(path) as TFile;
			},
			getAbstractFileByPath: (path: string) => files.get(path) ?? null,
			// T024: the duplicate flow scopes E-10 uniqueness to the board
			// folder's siblings — it reads the vault listing, not the board.
			getFiles: (): TFile[] => [...files.values()],
		},
		fileManager: {
			// Mirrors the real trash semantic: the note leaves the vault and
			// is recorded instead of permanently removed (FR-041).
			trashFile: async (f: TFile): Promise<void> => {
				trashed.push(f.path);
				store.delete(f.path);
				refresh();
			},
		},
		workspace: {
			openLinkText: () => {},
			getLeavesOfType: (type: string) =>
				splitLeaves.filter((leaf) => leaf.type === type),
			createLeafBySplit: () => createMarkdownLeaf(),
			getLeaf: () => createMarkdownLeaf(),
		},
	} as unknown as App;
	return {
		app,
		trashed,
		splitOpenedFiles: (): string[] =>
			splitLeaves
				.filter((leaf) => leaf.type === 'markdown' && leaf.file !== null)
				.map((leaf) => leaf.file?.path ?? ''),
		remove: (path: string): void => {
			store.delete(path);
			refresh();
		},
		file: (path: string): TFile => {
			const file = files.get(path);
			if (file === undefined) {
				throw new Error(`Unknown file: ${path}`);
			}
			return file;
		},
		content: (path: string) => store.get(path) ?? '',
		fire: (event: string, file: TFile): void => {
			for (const listener of listeners) {
				if (listener.name === event) {
					listener.cb(file);
				}
			}
		},
	};
}

/** Mount the board view on the mock vault and render the map. */
export async function mountBoardView(vault: BoardVaultMock): Promise<BoardView> {
	const view = new BoardView({ app: vault.app } as never, () => false);
	view.onload();
	const board = vault.file('Board.md');
	(view as unknown as { file: TFile }).file = board;
	await view.onLoadFile(board);
	return view;
}

/** One captured native-menu item. */
export interface CapturedMenuItem {
	title: string;
	click: (() => void) | undefined;
}

/** Record every `Menu.addItem` callback's title + onClick. */
export function captureMenu(): CapturedMenuItem[] {
	const items: CapturedMenuItem[] = [];
	vi.spyOn(Menu.prototype, 'addItem').mockImplementation(
		function (this: Menu, cb) {
			const rec: CapturedMenuItem = { title: '', click: undefined };
			items.push(rec);
			const item = {
				setTitle: (value: string) => {
					rec.title = value;
					return item;
				},
				setIcon: () => item,
				onClick: (fn: () => void) => {
					rec.click = fn;
					return item;
				},
			};
			cb(item as never);
			return this;
		},
	);
	return items;
}

/**
 * Let a write flow land: `renderAfterWrite` waits for the board file's
 * `changed` event or a bounded 250 ms timeout (real timers here — the mock
 * vault fires no events, so the timeout path renders).
 */
export async function settleBoardWrite(): Promise<void> {
	await new Promise((resolve) => {
		setTimeout(resolve, 350);
	});
}
