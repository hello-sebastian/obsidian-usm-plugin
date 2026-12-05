/**
 * FR-025 placement tests for the release-addition flow (T019 flow, exposed
 * through the T020 context menu):
 * - the "+ Add release" button appends the new release at the end of the
 *   list;
 * - the context-menu "Add release" inserts it directly below the source
 *   release whose menu was opened.
 *
 * Both paths must create the note per the release template, add the link to
 * the board file, and enter inline title editing (FR-028). The view is
 * mounted for real (live-update.test.ts pattern) against a functional vault
 * mock (read/process/create/getAbstractFileByPath), so the assertions run
 * on the actual board-file bytes.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { App, TFile } from 'obsidian';
import { Menu } from 'obsidian';
import { BoardView } from '../../src/obsidian/board-view';
import { patchHTMLElement } from '../helpers/dom-patch';

patchHTMLElement();

const BOARD_PATH = 'Board.md';

const CONTENTS: Record<string, string> = {
	[BOARD_PATH]: [
		'---',
		'usm-board: true',
		'---',
		'- [[R1]]',
		'- [[R2]]',
		'- [[Activity]]',
		'- [[Task]]',
		'- [[Epic]]',
		'- [[S1]]',
	].join('\n'),
	'R1.md': '---\nusm-object: release\ntitle: R1\n---\n',
	'R2.md': '---\nusm-object: release\ntitle: R2\n---\n',
	// Hierarchy + a story so the board renders epic columns and release
	// sections (an empty board only shows the add-release button).
	'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
	'Task.md': '---\nusm-object: task\ntitle: Task\nactivity: "[[Activity]]"\n---\n',
	'Epic.md': '---\nusm-object: epic\ntitle: Epic\ntask: "[[Task]]"\n---\n',
	'S1.md': ['---', 'epic: "[[Epic]]"', 'release: "[[R1]]"', '---', '# S1'].join(
		'\n',
	),
};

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

/** A functional vault mock: reads, atomic process writes, note creation. */
interface MockVault {
	app: App;
	file: (path: string) => TFile;
	content: (path: string) => string;
}

function createVault(initial: Record<string, string>): MockVault {
	const store = new Map<string, string>(Object.entries(initial));
	const files = new Map<string, TFile>();
	const refresh = (): void => {
		files.clear();
		for (const path of store.keys()) {
			files.set(path, { path, basename: path.replace(/\.md$/, '') } as TFile);
		}
	};
	refresh();
	const listeners: Array<{ name: string; cb: (file: TFile) => void }> = [];
	const on = (name: string, cb: (file: TFile) => void) => {
		listeners.push({ name, cb });
		return { name, cb };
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
		},
		workspace: { openLinkText: () => {} },
	} as unknown as App;
	return {
		app,
		file: (path: string): TFile => {
			const file = files.get(path);
			if (file === undefined) {
				throw new Error(`Unknown file: ${path}`);
			}
			return file;
		},
		content: (path: string) => store.get(path) ?? '',
	};
}

/** Mount the board view on the mock vault and render the map. */
async function renderView(vault: MockVault): Promise<BoardView> {
	const view = new BoardView({ app: vault.app } as never, () => false);
	view.onload();
	const board = vault.file(BOARD_PATH);
	(view as unknown as { file: TFile }).file = board;
	await view.onLoadFile(board);
	return view;
}

/** One captured native-menu item. */
interface CapturedItem {
	title: string;
	click: (() => void) | undefined;
}

/** Record every `Menu.addItem` callback's title + onClick. */
function captureMenu(): CapturedItem[] {
	const items: CapturedItem[] = [];
	vi.spyOn(Menu.prototype, 'addItem').mockImplementation(
		function (this: Menu, cb) {
			const rec: CapturedItem = { title: '', click: undefined };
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
 * Let the write flow land: `renderAfterWrite` waits for the board file's
 * `changed` event or a bounded 250 ms timeout (real timers here — the mock
 * vault fires no events, so the timeout path renders).
 */
async function settle(): Promise<void> {
	await new Promise((resolve) => {
		setTimeout(resolve, 350);
	});
}

const boardLines = (vault: MockVault): string[] =>
	vault.content(BOARD_PATH).split('\n');

beforeAll(() => {
	patchHTMLElement();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = '';
});

describe('FR-025 — release-addition placement', () => {
	it('context-menu Add release inserts directly below the source release', async () => {
		const vault = createVault(CONTENTS);
		const view = await renderView(vault);
		const items = captureMenu();

		const title = view.contentEl.querySelector<HTMLElement>(
			'.usm-release-title[data-usm-path="R1.md"]',
		);
		expect(title).not.toBeNull();
		title?.dispatchEvent(
			new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
		);

		const addRelease = items.find((item) => item.title === 'Add release');
		expect(addRelease).toBeDefined();
		addRelease?.click?.();
		await settle();

		const lines = boardLines(vault);
		const source = lines.indexOf('- [[R1]]');
		expect(source).toBeGreaterThanOrEqual(0);
		expect(lines[source + 1]).toBe('- [[Untitled]]');
		// The new note follows the release template and the inline edit
		// starts on it (FR-028).
		expect(vault.content('Untitled.md')).toContain('usm-object: release');
		const input = view.contentEl.querySelector<HTMLInputElement>(
			'.usm-inline-edit',
		);
		expect(input?.value).toBe('Untitled');
	});

	it('the "+ Add release" button appends at the end of the list', async () => {
		const vault = createVault(CONTENTS);
		const view = await renderView(vault);

		const button = view.contentEl.querySelector<HTMLElement>(
			'.usm-add-release-btn',
		);
		expect(button).not.toBeNull();
		button?.dispatchEvent(
			new MouseEvent('click', { bubbles: true, cancelable: true }),
		);
		await settle();

		const lines = boardLines(vault);
		// The button path appends at the end of the body: the new link
		// follows the last existing link line (FR-025).
		const last = lines.indexOf('- [[S1]]');
		expect(last).toBeGreaterThanOrEqual(0);
		expect(lines[last + 1]).toBe('- [[Untitled]]');
	});
});