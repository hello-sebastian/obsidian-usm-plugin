/**
 * Unit tests for the board-file writer (T006, E-01).
 *
 * Covers `createNote`, `renameTitle`, `deleteNote` and the board-body link
 * operations (`addLinkToBoard`, `moveLinkInBoard`, `removeBoardLinks`)
 * through a minimal in-memory vault mock (no Obsidian runtime required):
 * - notes are created in the board note's folder and never overwritten (FR-027)
 * - rename touches the frontmatter only — the md body is never modified (FR-033)
 * - deletion moves the file through the FileManager trash (FR-041)
 * - body link operations preserve non-link lines (FR-029)
 */
import { describe, it, expect, vi } from 'vitest';
import type { App, TFile } from 'obsidian';
import {
	createNote,
	renameTitle,
	deleteNote,
	addLinkToBoard,
	moveLinkInBoard,
} from '../../src/obsidian/board-file-writer';

interface MockApp {
	app: App;
	contents: Map<string, string>;
	trashed: string[];
}

function createMockApp(initial: Record<string, string>): MockApp {
	const contents = new Map(Object.entries(initial));
	const trashed: string[] = [];
	const app = {
		vault: {
			process: async (file: TFile, fn: (data: string) => string) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					throw new Error(`Unknown file: ${file.path}`);
				}
				const next = fn(data);
				contents.set(file.path, next);
				return next;
			},
			create: async (path: string, data: string) => {
				if (contents.has(path)) {
					throw new Error(`File exists: ${path}`);
				}
				contents.set(path, data);
				return { path, basename: path.replace(/\.md$/, '') } as TFile;
			},
			getAbstractFileByPath: (path: string) =>
				contents.has(path)
					? ({ path, basename: path.replace(/\.md$/, '') } as TFile)
					: null,
			delete: async (file: TFile) => {
				contents.delete(file.path);
			},
		},
		fileManager: {
			trashFile: async (file: TFile) => {
				trashed.push(file.path);
				contents.delete(file.path);
			},
		},
	} as unknown as App;
	return { app, contents, trashed };
}

const boardFile = (path = 'Board.md'): TFile =>
	({ path, basename: path.replace(/\.md$/, '') } as TFile);

describe('createNote (T006)', () => {
	it('creates a note in the board note folder (FR-027)', async () => {
		const { app, contents } = createMockApp({
			'boards/Board.md': '---\nusm-board: true\n---\n- [[S1]]\n',
		});
		const file = await createNote(
			app,
			boardFile('boards/Board.md'),
			'New story',
			'---\nstory: \"New story\"\n---\n',
		);
		expect(file).not.toBeNull();
		expect(file?.path).toBe('boards/New story.md');
		expect(contents.get('boards/New story.md')).toBe(
			'---\nstory: \"New story\"\n---\n',
		);
	});

	it('creates a note at the vault root when the board note is at the root', async () => {
		const { app, contents } = createMockApp({
			'Board.md': '---\nusm-board: true\n---\n',
		});
		const file = await createNote(
			app,
			boardFile(),
			'New story',
			'---\nstory: \"New story\"\n---\n',
		);
		expect(file?.path).toBe('New story.md');
		expect(contents.has('New story.md')).toBe(true);
	});

	it('refuses to overwrite an existing file and returns null (FR-027)', async () => {
		const { app, contents } = createMockApp({
			'Board.md': '---\nusm-board: true\n---\n',
			'Story.md': '---\nstory: \"Original\"\n---\n',
		});
		const result = await createNote(
			app,
			boardFile(),
			'Story',
			'---\nstory: \"Replacement\"\n---\n',
		);
		expect(result).toBeNull();
		expect(contents.get('Story.md')).toBe('---\nstory: \"Original\"\n---\n');
	});
});

describe('renameTitle (T006)', () => {
	it('renames a hierarchy note title in the frontmatter only (FR-033)', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\ntitle: Old name\ntask: "[[Task]]"\n---\n\nBody text to preserve.\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		const next = contents.get('Epic.md') ?? '';
		expect(next).toContain('title: "New name"');
		expect(next).not.toContain('Old name');
		// Title-only frontmatter change: the rest of the frontmatter and the
		// md body are byte-for-byte.
		expect(next).toContain('usm-object: epic');
		expect(next).toContain('task: "[[Task]]"');
		expect(next).toContain('Body text to preserve.');
	});

	it('renames a story story-slot (FR-031)', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\nstory: \"Old title\"\nepic: "[[Epic]]"\n---\n\nBody.\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('story: "New title"');
		expect(next).not.toContain('Old title');
		expect(next).toContain('epic: "[[Epic]]"');
	});

	it('updates the title slot of a story that lacks a story slot', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\ntitle: \"Old title\"\nepic: "[[Epic]]"\n---\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('title: "New title"');
		expect(next).not.toContain('story:');
	});

	it('adds a story slot when the note has no frontmatter', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '# Just a note\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toBe('---\nstory: \"New title\"\n---\n# Just a note\n');
	});

	it('adds a title slot when a hierarchy note has no title', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\ntask: "[[Task]]"\n---\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		const next = contents.get('Epic.md') ?? '';
		expect(next).toContain('title: "New name"');
		expect(next).toContain('usm-object: epic');
	});

	it('treats an unknown usm-object value as a story (spec edge case)', async () => {
		const { app, contents } = createMockApp({
			'Note.md': '---\nusm-object: bolog\ntitle: \"Old title\"\n---\n',
		});
		await renameTitle(app, boardFile('Note.md'), 'New title');
		const next = contents.get('Note.md') ?? '';
		// The flag is ignored for structure; the note is treated as a story
		// and its displayed title (from `title`) is what the rename rewrites.
		expect(next).toContain('title: "New title"');
		expect(next).toContain('usm-object: bolog');
	});

	it('matches the title key case-insensitively', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\nTITLE: Old name\n---\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		expect(contents.get('Epic.md') ?? '').toContain('title: "New name"');
	});

	it('quotes values that are not safe plain scalars', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\nstory: \"Old title\"\n---\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'A: tricky title #1');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('story: "A: tricky title #1"');
	});

	it('quotes titles that YAML would re-interpret as a number or boolean', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\nstory: \"Old title\"\n---\n',
		});
		await renameTitle(app, boardFile('Story.md'), '2.0');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('story: "2.0"');
	});
});

describe('deleteNote (T006)', () => {
	it('moves the file to the system trash via the FileManager (FR-041)', async () => {
		const { app, contents, trashed } = createMockApp({
			'Story.md': '---\nstory: \"Old title\"\n---\n',
		});
		await deleteNote(app, boardFile('Story.md'));
		expect(contents.has('Story.md')).toBe(false);
		expect(trashed).toEqual(['Story.md']);
	});

	it('falls back to vault.delete when the FileManager is unavailable', async () => {
		const { app, contents, trashed } = createMockApp({
			'Story.md': '---\nstory: \"Old title\"\n---\n',
		});
		(app as unknown as { fileManager: unknown }).fileManager = {};
		await deleteNote(app, boardFile('Story.md'));
		expect(contents.has('Story.md')).toBe(false);
		expect(trashed).toEqual([]);
	});
});

describe('board-body link operations (T006)', () => {
	const BODY = [
		'---',
		'usm-board: true',
		'---',
		'',
		'# Board',
		'',
		'- [[S1]]',
		'- [[S2]]',
		'',
	];

	it('inserts a link line into the body at the given index (FR-029)', async () => {
		const { app, contents } = createMockApp({ 'Board.md': BODY.join('\n') });
		await addLinkToBoard(app, boardFile(), 3, '- [[New story]]');
		const next = contents.get('Board.md') ?? '';
		const lines = next.split('\n');
		expect(lines[6]).toBe('- [[New story]]');
		expect(lines[7]).toBe('- [[S1]]');
		expect(lines[8]).toBe('- [[S2]]');
		// Frontmatter and non-link lines untouched.
		expect(lines[0]).toBe('---');
		expect(lines[4]).toBe('# Board');
	});

	it('moves a link line within the body', async () => {
		const { app, contents } = createMockApp({ 'Board.md': BODY.join('\n') });
		await moveLinkInBoard(app, boardFile(), 3, 4);
		const lines = (contents.get('Board.md') ?? '').split('\n');
		// S1 moved below S2 (post-removal index accounting).
		expect(lines[6]).toBe('- [[S2]]');
		expect(lines[7]).toBe('- [[S1]]');
	});
});

// --- moveStoryInBoard (T012) --------------------------------------------------

import { moveStoryInBoard, type StoryMovePlan } from '../../src/obsidian/board-file-writer';
import type { StoryEntry } from '../../src/domain/types';

interface MockAppWithCache {
	app: App;
	contents: Map<string, string>;
}

function createMockAppWithCache(initial: Record<string, string>): MockAppWithCache {
	const contents = new Map(Object.entries(initial));
	const app = {
		vault: {
			process: async (file: TFile, fn: (data: string) => string) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					throw new Error(`Unknown file: ${file.path}`);
				}
				const next = fn(data);
				contents.set(file.path, next);
				return next;
			},
			read: async (file: TFile) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					throw new Error(`Unknown file: ${file.path}`);
				}
				return data;
			},
			create: async (path: string, data: string) => {
				contents.set(path, data);
				return { path } as TFile;
			},
			getAbstractFileByPath: (path: string) =>
				contents.has(path) ? ({ path } as TFile) : null,
		},
		metadataCache: {
			getFirstLinkpathDest: (link: string) => {
				const hashIndex = link.indexOf('#');
				const target = (hashIndex >= 0 ? link.slice(0, hashIndex) : link).trim();
				for (const path of contents.keys()) {
					const basename = path.replace(/\.md$/, '');
					if (basename === target || path === target) {
						return { path } as TFile;
					}
				}
				return null;
			},
		},
	} as unknown as App;
	return { app, contents };
}

const storyEntry = (overrides: Partial<StoryEntry> = {}): StoryEntry => ({
	id: 'Board.md::0',
	targetPath: 'S1.md',
	displayText: 'S1',
	title: 'Story 1',
	isBroken: false,
	bodyLineIndex: 2,
	attributes: {
		activity: null,
		task: null,
		epic: { text: 'Epic', linkPath: 'Epic.md' },
		release: { text: 'R1', linkPath: 'R1.md' },
	},
	...overrides,
});

const boardWithTwoStories = (): string =>
	[
		'---',
		'usm-board: true',
		'---',
		'- [[Epic]]',
		'- [[R1]]',
		'- [[S1]]',
		'- [[S2]]',
		'',
	].join('\n');

describe('moveStoryInBoard (T012)', () => {
	it('reorders the story within the same cell (body order) and leaves frontmatter untouched', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': boardWithTwoStories(),
			'S1.md': '---\nstory: Story 1\nepic: "[[Epic]]"\nrelease: "[[R1]]"\n---\n',
			'S2.md': '---\nstory: Story 2\nepic: "[[Epic]]"\nrelease: "[[R1]]"\n---\n',
		});
		const plan = {
			remaining: [storyEntry({ id: 'Board.md::1', targetPath: 'S2.md', title: 'Story 2', bodyLineIndex: 5, displayText: 'S2', attributes: { activity: null, task: null, epic: { text: 'Epic', linkPath: 'Epic.md' }, release: { text: 'R1', linkPath: 'R1.md' } } })],
			insertAt: 1,
			epicLink: '[[Epic]]',
			releaseLink: '[[R1]]',
			taskLink: null,
			activityLink: null,
		} satisfies StoryMovePlan;
		const entry = storyEntry();
		await moveStoryInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, entry, plan);
		// S1 was at body line 4 ("- [[S1]]") and moved after S2.
		const after = contents.get('Board.md')!;
		const s1Index = after.indexOf('- [[S1]]');
		const s2Index = after.indexOf('- [[S2]]');
		expect(s2Index).toBeLessThan(s1Index);
		// Story frontmatter is unchanged.
		expect(contents.get('S1.md')).toContain('story: Story 1');
		expect(contents.get('S1.md')).toContain('epic: "[[Epic]]"');
	});

	it('rewrites epic/release slots when the story moves across cells', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': boardWithTwoStories(),
			'S1.md': '---\nstory: Story 1\nepic: "[[Epic]]"\nrelease: "[[R1]]"\n---\n',
			'S2.md': '---\nstory: Story 2\nepic: "[[Epic2]]"\nrelease: "[[R1]]"\n---\n',
			'Epic2.md': '---\nusm-object: epic\ntitle: \"Epic2\"\n---\n',
		});
		const plan = {
			remaining: [],
			insertAt: 0,
			epicLink: '[[Epic2]]',
			releaseLink: '[[R1]]',
			taskLink: null,
			activityLink: null,
		} satisfies StoryMovePlan;
		const entry = storyEntry();
		await moveStoryInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, entry, plan);
		const after = contents.get('S1.md')!;
		expect(after).toContain('epic: "[[Epic2]]"');
		expect(after).toContain('release: "[[R1]]"');
		expect(after).toContain('story: Story 1');
	});

	it('removes epic/release slots when the story lands in the unassigned column/row', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': boardWithTwoStories(),
			'S1.md': '---\nstory: Story 1\nepic: "[[Epic]]"\nrelease: "[[R1]]"\n---\n',
		});
		const plan = {
			remaining: [],
			insertAt: 0,
			epicLink: null,
			releaseLink: null,
			taskLink: null,
			activityLink: null,
		} satisfies StoryMovePlan;
		const entry = storyEntry();
		await moveStoryInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, entry, plan);
		const after = contents.get('S1.md')!;
		expect(after).not.toContain('epic:');
		expect(after).not.toContain('release:');
		expect(after).toContain('story: Story 1');
	});

	it('rewrites stored task/activity only when present (absent stays absent)', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': boardWithTwoStories(),
			'S1.md': '---\nstory: Story 1\nepic: "[[Epic]]"\nrelease: "[[R1]]"\ntask: "[[OldTask]]"\n---\n',
		});
		const plan = {
			remaining: [],
			insertAt: 0,
			epicLink: '[[Epic]]',
			releaseLink: '[[R1]]',
			taskLink: '[[NewTask]]',
			activityLink: null,
		} satisfies StoryMovePlan;
		const entry = storyEntry({
			attributes: {
				activity: null,
				task: { text: 'OldTask', linkPath: 'OldTask.md' },
				epic: { text: 'Epic', linkPath: 'Epic.md' },
				release: { text: 'R1', linkPath: 'R1.md' },
			},
		});
		await moveStoryInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, entry, plan);
		const after = contents.get('S1.md')!;
		expect(after).toContain('task: "[[NewTask]]"');
		expect(after).not.toContain('activity:');
	});

	it('refuses to write when the line no longer matches the entry (defensive guard)', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': boardWithTwoStories(),
		});
		const plan: StoryMovePlan = {
			remaining: [],
			insertAt: 0,
			epicLink: '[[Epic]]',
			releaseLink: '[[R1]]',
			taskLink: null,
			activityLink: null,
		};
		// bodyLineIndex points at the "# Tail"/empty line instead of the story line.
		const entry = storyEntry({ bodyLineIndex: 7 });
		await expect(
			moveStoryInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, entry, plan),
		).rejects.toThrow(/story line/i);
		expect(contents.get('Board.md')).toBe(boardWithTwoStories());
	});
});

// --- removeBoardLinks (T022 round 2) ----------------------------------------

import { removeBoardLinks } from '../../src/obsidian/board-file-writer';

describe('removeBoardLinks (T022 round 2)', () => {
	const board = [
		'---',
		'usm-board: true',
		'---',
		'- [[S1]]',
		'- [[S2]]',
		'- [[S3]]',
		'',
	].join('\n');
	const files = (): Record<string, string> => ({
		'Board.md': board,
		'S1.md': '---\nstory: S1\n---\n',
		'S2.md': '---\nstory: S2\n---\n',
		'S3.md': '---\nstory: S3\n---\n',
	});

	it('removes every matched line in ONE verified pass (single write)', async () => {
		const { app, contents } = createMockAppWithCache(files());
		const processSpy = vi.spyOn(app.vault, 'process');
		// Body lines: 0='- [[S1]]', 1='- [[S2]]', 2='- [[S3]]'.
		await removeBoardLinks(app, boardFile(), [
			{ lineIndex: 0, targetPath: 'S1.md' },
			{ lineIndex: 2, targetPath: 'S3.md' },
		]);
		const next = contents.get('Board.md') ?? '';
		expect(next).not.toContain('- [[S1]]');
		expect(next).toContain('- [[S2]]');
		expect(next).not.toContain('- [[S3]]');
		// The whole batch is one vault.process call — not one per line.
		expect(processSpy).toHaveBeenCalledTimes(1);
	});

	it('refuses when a line resolves to a DIFFERENT note — and writes nothing', async () => {
		const { app, contents } = createMockAppWithCache(files());
		// Concurrent edit inside the render→delete window: the cached index
		// 0 expected S1, but the body now holds S2's link there.
		const shifted = board.replace('- [[S1]]', '- [[S2]]');
		contents.set('Board.md', shifted);
		await expect(
			removeBoardLinks(app, boardFile(), [
				{ lineIndex: 0, targetPath: 'S1.md' },
			]),
		).rejects.toThrow(/mismatch/i);
		// The refusal wrote nothing — the board is byte-identical.
		expect(contents.get('Board.md')).toBe(shifted);
	});

	it('refuses when the line is no longer a link — and writes nothing', async () => {
		const { app, contents } = createMockAppWithCache(files());
		const edited = board.replace('- [[S1]]', 'S1 (gone)');
		contents.set('Board.md', edited);
		await expect(
			removeBoardLinks(app, boardFile(), [
				{ lineIndex: 0, targetPath: 'S1.md' },
			]),
		).rejects.toThrow(/not found/i);
		expect(contents.get('Board.md')).toBe(edited);
	});

	it('accepts a line whose target no longer resolves (R-06) and removes it', async () => {
		const { app, contents } = createMockAppWithCache({
			'Board.md': '---\nusm-board: true\n---\n- [[S1]]\n',
			// S1.md deliberately absent: the note was deleted externally.
		});
		await removeBoardLinks(app, boardFile(), [
			{ lineIndex: 0, targetPath: 'S1.md' },
		]);
		expect(contents.get('Board.md')).toBe('---\nusm-board: true\n---\n');
	});
});

// --- moveEpicInBoard (T013) ─────────────────────────────────────────────

import { moveEpicInBoard, type EpicMovePlan } from '../../src/obsidian/board-file-writer';
import type { HierarchyNoteEntry } from '../../src/domain/types';

interface MockAppWithHierarchy {
	app: App;
	contents: Map<string, string>;
}

function createMockAppWithHierarchy(initial: Record<string, string>): MockAppWithHierarchy {
	const contents = new Map(Object.entries(initial));
	const app = {
		vault: {
			process: async (file: TFile, fn: (data: string) => string) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					throw new Error(`Unknown file: ${file.path}`);
				}
				const next = fn(data);
				contents.set(file.path, next);
				return next;
			},
			read: async (file: TFile) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					throw new Error(`Unknown file: ${file.path}`);
				}
				return data;
			},
			getAbstractFileByPath: (path: string) =>
				contents.has(path) ? ({ path } as TFile) : null,
		},
		metadataCache: {
			getFirstLinkpathDest: (link: string) => {
				const hashIndex = link.indexOf('#');
				const target = (hashIndex >= 0 ? link.slice(0, hashIndex) : link).trim();
				for (const path of contents.keys()) {
					const basename = path.replace(/\.md$/, '');
					if (basename === target || path === target) {
						return { path } as TFile;
					}
				}
				return null;
			},
			getFileCache: (file: TFile) => {
				const data = contents.get(file.path);
				if (data === undefined) {
					return null;
				}
				const frontmatterMatch = data.match(/^---\n([\s\S]*?)\n---/);
				if (frontmatterMatch === null) {
					return null;
				}
				const frontmatter: Record<string, unknown> = {};
				for (const line of (frontmatterMatch[1] ?? '').split('\n')) {
					const colon = line.indexOf(':');
					if (colon === -1) continue;
					const key = line.slice(0, colon).trim();
					const value = line.slice(colon + 1).trim().replace(/^"|"$/g, '');
					frontmatter[key] = value;
				}
				return { frontmatter };
			},
		},
	} as unknown as App;
	return { app, contents };
}

const epicEntry = (overrides: Partial<HierarchyNoteEntry> = {}): HierarchyNoteEntry => ({
	kind: 'epic',
	targetPath: 'E1.md',
	title: 'E1',
	key: 'e1',
	parentPath: 'Task1.md',
	bodyLineIndex: 1,
	...overrides,
});

const childStoryEntry = (overrides: Partial<StoryEntry> = {}): StoryEntry => ({
	id: 'Board.md::4',
	targetPath: 'S1.md',
	displayText: 'S1',
	title: 'Story 1',
	isBroken: false,
	bodyLineIndex: 6,
	attributes: {
		activity: null,
		task: null,
		epic: { text: 'E1', linkPath: 'E1.md' },
		release: null,
	},
	...overrides,
});

const epicBody = (): string =>
	[
		'---',
		'usm-board: true',
		'---',
		'- [[Task1]]',
		'- [[E1]]',
		'- [[Task2]]',
		'- [[E2]]',
		'- [[S1]]',
		'',
	].join('\n');

describe('moveEpicInBoard (T013)', () => {
	it('moves the epic line within a task (no relation writes)', async () => {
		const { app, contents } = createMockAppWithHierarchy({
			'Board.md': [
				'---',
				'usm-board: true',
				'---',
				'- [[Task1]]',
				'- [[E1]]',
				'- [[E2]]',
				'- [[S1]]',
				'',
			].join('\n'),
			'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
			'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task1]]"\n---\n',
			'Task1.md': '---\nusm-object: task\ntitle: \"Task1\"\n---\n',
			'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\n---\n',
		});
		const plan: EpicMovePlan = {
			source: epicEntry(),
			targetTaskPath: 'Task1.md',
			insertAt: 1,
			newTaskLink: null,
			newChildTaskLink: null,
			newChildActivityLink: null,
			children: [],
		};
		await moveEpicInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		const e1Index = after.indexOf('- [[E1]]');
		const e2Index = after.indexOf('- [[E2]]');
		expect(e2Index).toBeLessThan(e1Index);
		// The epic note is untouched: no cross-parent write.
		expect(contents.get('E1.md')).toContain('task: "[[Task1]]"');
	});

	it('cross-parent move rewrites the epic task and child stories relations', async () => {
		const { app, contents } = createMockAppWithHierarchy({
			'Board.md': epicBody(),
			'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
			'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task2]]"\n---\n',
			'Task1.md': '---\nusm-object: task\ntitle: \"Task1\"\n---\n',
			'Task2.md': '---\nusm-object: task\ntitle: \"Task2\"\n---\n',
			'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\ntask: "[[Task1]]"\nactivity: "[[Activity1]]"\n---\n',
		});
		const plan: EpicMovePlan = {
			source: epicEntry(),
			targetTaskPath: 'Task2.md',
			insertAt: 0,
			newTaskLink: '[[Task2]]',
			newChildTaskLink: '[[Task2]]',
			newChildActivityLink: '[[Activity2]]',
			children: [childStoryEntry()],
		};
		await moveEpicInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		const e2Index = after.indexOf('- [[E2]]');
		const e1Index = after.indexOf('- [[E1]]');
		expect(e1Index).toBeLessThan(e2Index);
		// The epic's own task slot is updated.
		expect(contents.get('E1.md')).toContain('task: "[[Task2]]"');
		// The child story keeps its epic relation; stored task/activity rewritten.
		const child = contents.get('S1.md')!;
		expect(child).toContain('epic: "[[E1]]"');
		expect(child).toContain('task: "[[Task2]]"');
		expect(child).toContain('activity: "[[Activity2]]"');
	});

	it('leaves absent child storage slots absent (never fabricates them)', async () => {
		const { app, contents } = createMockAppWithHierarchy({
			'Board.md': epicBody(),
			'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
			'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task2]]"\n---\n',
			'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\n---\n',
		});
		const plan: EpicMovePlan = {
			source: epicEntry(),
			targetTaskPath: 'Task2.md',
			insertAt: 1,
			newTaskLink: '[[Task2]]',
			newChildTaskLink: '[[Task2]]',
			newChildActivityLink: '[[Activity2]]',
			children: [
				childStoryEntry({
					attributes: { activity: null, task: null, epic: { text: 'E1', linkPath: 'E1.md' }, release: null },
				}),
			],
		};
		await moveEpicInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const child = contents.get('S1.md')!;
		expect(child).not.toContain('task:');
		expect(child).not.toContain('activity:');
		expect(child).toContain('epic: "[[E1]]"');
	});

	it('refuses to write when the epic line no longer matches (defensive guard)', async () => {
		const { app, contents } = createMockAppWithHierarchy({
			'Board.md': epicBody(),
			'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
		});
		const plan: EpicMovePlan = {
			source: epicEntry({ bodyLineIndex: 9 }), // points at a nonexistent line
			targetTaskPath: 'Task1.md',
			insertAt: 0,
			newTaskLink: null,
			newChildTaskLink: null,
			newChildActivityLink: null,
			children: [],
		};
		await expect(
			moveEpicInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan),
		).rejects.toThrow(/epic line/i);
		expect(contents.get('Board.md')).toBe(epicBody());
	});
});

// --- moveTaskInBoard (T014) ─────────────────────────────────────────────

import { moveTaskInBoard, type TaskMovePlan } from '../../src/obsidian/board-file-writer';

const taskFixture = (): Record<string, string> => ({
	'Board.md': [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[E1]]',
		'- [[E2]]',
		'- [[Task2]]',
		'- [[E3]]',
		'- [[Activity2]]',
		'- [[Task3]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: \"Activity1\"\n---\n',
	'Activity2.md': '---\nusm-object: activity\ntitle: \"Activity2\"\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: \"Task1\"\nactivity: "[[Activity1]]"\n---\n',
	'Task2.md': '---\nusm-object: task\ntitle: \"Task2\"\nactivity: "[[Activity1]]"\n---\n',
	'Task3.md': '---\nusm-object: task\ntitle: Task3\nactivity: "[[Activity2]]"\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
	'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task1]]"\n---\n',
	'E3.md': '---\nusm-object: epic\ntitle: E3\ntask: "[[Task2]]"\n---\n',
	'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\nactivity: "[[Activity1]]"\n---\n',
});

const taskEntry = (overrides: Partial<HierarchyNoteEntry> = {}): HierarchyNoteEntry => ({
	kind: 'task',
	targetPath: 'Task1.md',
	title: 'Task1',
	key: 'task1',
	parentPath: 'Activity1.md',
	bodyLineIndex: 1,
	...overrides,
});

describe('moveTaskInBoard (T014)', () => {
	it('moves the task block within the same activity (no relation writes)', async () => {
		const { app, contents } = createMockAppWithHierarchy(taskFixture());
		const plan: TaskMovePlan = {
			source: taskEntry(),
			targetActivityPath: 'Activity1.md',
			insertAt: 1,
			newActivityLink: null,
			newChildActivityLink: null,
			children: [
				childStoryEntry({
					attributes: { activity: { text: 'Activity1', linkPath: 'Activity1.md' }, task: null, epic: { text: 'E1', linkPath: 'E1.md' }, release: null },
				}),
			],
		};
		await moveTaskInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		const e3Index = after.indexOf('- [[E3]]');
		const e1Index = after.indexOf('- [[E1]]');
		expect(e3Index).toBeGreaterThan(-1);
		expect(e1Index).toBeGreaterThan(e3Index);
		// The story line is left in place.
		expect(after.indexOf('- [[S1]]')).toBeGreaterThan(e1Index);
		// The task and the epic notes are untouched — no cross-parent write.
		expect(contents.get('Task1.md')).toContain('activity: "[[Activity1]]"');
		expect(contents.get('E1.md')).toContain('task: "[[Task1]]"');
		expect(contents.get('S1.md')).toContain('activity: "[[Activity1]]"');
	});

	it('cross-activity move rewrites the task and child stories stored activity slots', async () => {
		const { app, contents } = createMockAppWithHierarchy(taskFixture());
		const plan: TaskMovePlan = {
			source: taskEntry(),
			targetActivityPath: 'Activity2.md',
			insertAt: 1,
			newActivityLink: '[[Activity2]]',
			newChildActivityLink: '[[Activity2]]',
			children: [
				childStoryEntry({
					attributes: { activity: { text: 'Activity1', linkPath: 'Activity1.md' }, task: null, epic: { text: 'E1', linkPath: 'E1.md' }, release: null },
				}),
			],
		};
		await moveTaskInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		// The block lands inside Activity2, after Task3.
		expect(after.indexOf('- [[Activity2]]')).toBeLessThan(after.indexOf('- [[Task1]]'));
		expect(after.indexOf('- [[Task3]]')).toBeLessThan(after.indexOf('- [[Task1]]'));
		expect(after.indexOf('- [[Task1]]')).toBeLessThan(after.indexOf('- [[E1]]'));
		// The source task's stored activity is rewritten.
		expect(contents.get('Task1.md')).toContain('activity: "[[Activity2]]"');
		// The child story's stored activity is rewritten; epic/task slots untouched.
		const child = contents.get('S1.md')!;
		expect(child).toContain('activity: "[[Activity2]]"');
		expect(child).toContain('epic: "[[E1]]"');
		expect(child).not.toContain('task:');
		// The epic note is untouched (its task relation points at the same task).
		expect(contents.get('E1.md')).toContain('task: "[[Task1]]"');
	});

	it('leaves absent child storage slots absent (never fabricates them)', async () => {
		const { app, contents } = createMockAppWithHierarchy({
			...taskFixture(),
			'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\n---\n',
		});
		const plan: TaskMovePlan = {
			source: taskEntry(),
			targetActivityPath: 'Activity2.md',
			insertAt: 1,
			newActivityLink: '[[Activity2]]',
			newChildActivityLink: '[[Activity2]]',
			children: [
				childStoryEntry({
					attributes: { activity: null, task: null, epic: { text: 'E1', linkPath: 'E1.md' }, release: null },
				}),
			],
		};
		await moveTaskInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const child = contents.get('S1.md')!;
		expect(child).not.toContain('task:');
		expect(child).not.toContain('activity:');
		expect(child).toContain('epic: "[[E1]]"');
	});

	it('refuses to write when the task line no longer matches (defensive guard)', async () => {
		const { app, contents } = createMockAppWithHierarchy(taskFixture());
		const before = contents.get('Board.md')!;
		const plan: TaskMovePlan = {
			source: taskEntry({ bodyLineIndex: 99 }),
			targetActivityPath: 'Activity2.md',
			insertAt: 0,
			newActivityLink: null,
			newChildActivityLink: null,
			children: [],
		};
		await expect(
			moveTaskInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan),
		).rejects.toThrow(/task line/i);
		expect(contents.get('Board.md')).toBe(before);
	});
});

// --- moveActivityInBoard (T015) ─────────────────────────────────────────

import { moveActivityInBoard, type ActivityMovePlan } from '../../src/obsidian/board-file-writer';

const activityFixture = (): Record<string, string> => ({
	'Board.md': [
		'---',
		'usm-board: true',
		'---',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[E1]]',
		'- [[E2]]',
		'- [[Activity2]]',
		'- [[Task2]]',
		'- [[E3]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Activity1.md': '---\nusm-object: activity\ntitle: \"Activity1\"\n---\n',
	'Activity2.md': '---\nusm-object: activity\ntitle: \"Activity2\"\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: \"Task1\"\nactivity: "[[Activity1]]"\n---\n',
	'Task2.md': '---\nusm-object: task\ntitle: \"Task2\"\nactivity: "[[Activity2]]"\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
	'E2.md': '---\nusm-object: epic\ntitle: E2\ntask: "[[Task1]]"\n---\n',
	'E3.md': '---\nusm-object: epic\ntitle: E3\ntask: "[[Task2]]"\n---\n',
	'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\n---\n',
});

const activityEntry = (overrides: Partial<HierarchyNoteEntry> = {}): HierarchyNoteEntry => ({
	kind: 'activity',
	targetPath: 'Activity1.md',
	title: 'Activity1',
	key: 'activity1',
	parentPath: null,
	bodyLineIndex: 0,
	...overrides,
});

describe('moveActivityInBoard (T015)', () => {
	it('moves the activity block after another activity (no relation writes)', async () => {
		const { app, contents } = createMockAppWithHierarchy(activityFixture());
		const plan: ActivityMovePlan = {
			source: activityEntry(),
			insertAt: 1,
		};
		await moveActivityInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		expect(after.indexOf('- [[Activity2]]')).toBeLessThan(after.indexOf('- [[Activity1]]'));
		expect(after.indexOf('- [[Task2]]')).toBeLessThan(after.indexOf('- [[Task1]]'));
		expect(after.indexOf('- [[E3]]')).toBeLessThan(after.indexOf('- [[E1]]'));
		// The story line is left in place.
		expect(after.indexOf('- [[S1]]')).toBeGreaterThan(after.indexOf('- [[E2]]'));
		// No activities carry relations — every note is untouched.
		expect(contents.get('Task1.md')).toContain('activity: "[[Activity1]]"');
		expect(contents.get('S1.md')).toContain('epic: "[[E1]]"');
	});

	it('moves the activity block before an earlier activity', async () => {
		const { app, contents } = createMockAppWithHierarchy(activityFixture());
		const plan: ActivityMovePlan = {
			source: activityEntry({ targetPath: 'Activity2.md', title: 'Activity2', key: 'activity2', bodyLineIndex: 4 }),
			insertAt: 0,
		};
		await moveActivityInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		expect(after.indexOf('- [[Activity2]]')).toBeLessThan(after.indexOf('- [[Activity1]]'));
		expect(after.indexOf('- [[Task2]]')).toBeLessThan(after.indexOf('- [[Task1]]'));
		expect(after.indexOf('- [[E3]]')).toBeLessThan(after.indexOf('- [[E1]]'));
	});

	it('refuses to write when the activity line no longer matches (defensive guard)', async () => {
		const { app, contents } = createMockAppWithHierarchy(activityFixture());
		const before = contents.get('Board.md')!;
		const plan: ActivityMovePlan = {
			source: activityEntry({ bodyLineIndex: 99 }),
			insertAt: 1,
		};
		await expect(
			moveActivityInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan),
		).rejects.toThrow(/activity line/i);
		expect(contents.get('Board.md')).toBe(before);
	});
});

// --- moveReleaseInBoard (T016) ──────────────────────────────────────────

import { moveReleaseInBoard, type ReleaseMovePlan } from '../../src/obsidian/board-file-writer';

const releaseFixture = (): Record<string, string> => ({
	'Board.md': [
		'---',
		'usm-board: true',
		'---',
		'- [[Release1]]',
		'- [[Activity1]]',
		'- [[Task1]]',
		'- [[E1]]',
		'- [[Release2]]',
		'- [[Release3]]',
		'- [[S1]]',
		'',
	].join('\n'),
	'Release1.md': '---\nusm-object: release\ntitle: "Release1"\n---\n',
	'Release2.md': '---\nusm-object: release\ntitle: "Release2"\n---\n',
	'Release3.md': '---\nusm-object: release\ntitle: "Release3"\n---\n',
	'Activity1.md': '---\nusm-object: activity\ntitle: "Activity1"\n---\n',
	'Task1.md': '---\nusm-object: task\ntitle: "Task1"\nactivity: "[[Activity1]]"\n---\n',
	'E1.md': '---\nusm-object: epic\ntitle: E1\ntask: "[[Task1]]"\n---\n',
	'S1.md': '---\nstory: Story 1\nepic: "[[E1]]"\n---\n',
});

const releaseEntry = (overrides: Partial<HierarchyNoteEntry> = {}): HierarchyNoteEntry => ({
	kind: 'release',
	targetPath: 'Release1.md',
	title: 'Release1',
	key: 'release1',
	parentPath: null,
	bodyLineIndex: 0,
	...overrides,
});

describe('moveReleaseInBoard (T016)', () => {
	it('moves the release line after another release (stories untouched)', async () => {
		const { app, contents } = createMockAppWithHierarchy(releaseFixture());
		const plan: ReleaseMovePlan = {
			source: releaseEntry(),
			insertAt: 2,
		};
		await moveReleaseInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		expect(after.indexOf('- [[Release2]]')).toBeLessThan(after.indexOf('- [[Release3]]'));
		expect(after.indexOf('- [[Release3]]')).toBeLessThan(after.indexOf('- [[Release1]]'));
		// The story line is left in place, after all releases.
		expect(after.indexOf('- [[S1]]')).toBeGreaterThan(after.indexOf('- [[Release1]]'));
		expect(after.indexOf('- [[S1]]')).toBeGreaterThan(after.indexOf('- [[Release2]]'));
		// Releases carry no relations — the note contents are untouched.
		expect(contents.get('Release1.md')).toContain('usm-object: release');
		expect(contents.get('Release1.md')).toContain('title: "Release1"');
		expect(contents.get('S1.md')).toContain('epic: "[[E1]]"');
	});

	it('moves the release line before an earlier release', async () => {
		const { app, contents } = createMockAppWithHierarchy(releaseFixture());
		const plan: ReleaseMovePlan = {
			source: releaseEntry({
				targetPath: 'Release3.md',
				title: 'Release3',
				key: 'release3',
				bodyLineIndex: 5,
			}),
			insertAt: 0,
		};
		await moveReleaseInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		expect(after.indexOf('- [[Release3]]')).toBeLessThan(after.indexOf('- [[Release1]]'));
		expect(after.indexOf('- [[Release1]]')).toBeLessThan(after.indexOf('- [[Release2]]'));
	});

	it('clamps an oversized insertAt to the end of the release group', async () => {
		const { app, contents } = createMockAppWithHierarchy(releaseFixture());
		const plan: ReleaseMovePlan = {
			source: releaseEntry(),
			insertAt: 99,
		};
		await moveReleaseInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan);
		const after = contents.get('Board.md')!;
		expect(after.indexOf('- [[Release2]]')).toBeLessThan(after.indexOf('- [[Release3]]'));
		expect(after.indexOf('- [[Release3]]')).toBeLessThan(after.indexOf('- [[Release1]]'));
	});

	it('refuses to write when the release line no longer matches (defensive guard)', async () => {
		const { app, contents } = createMockAppWithHierarchy(releaseFixture());
		const before = contents.get('Board.md')!;
		const plan: ReleaseMovePlan = {
			source: releaseEntry({ bodyLineIndex: 99 }),
			insertAt: 1,
		};
		await expect(
			moveReleaseInBoard(app, { path: 'Board.md', basename: 'Board' } as TFile, plan),
		).rejects.toThrow(/release line/i);
		expect(contents.get('Board.md')).toBe(before);
	});
});
