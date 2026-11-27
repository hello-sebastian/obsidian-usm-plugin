/**
 * Unit tests for the board-file writer (T006, E-01).
 *
 * Covers `createNote`, `renameTitle`, `deleteNote` and the board-body link
 * operations (`addLinkToBoard`, `removeLinkFromBoard`, `moveLinkInBoard`)
 * through a minimal in-memory vault mock (no Obsidian runtime required):
 * - notes are created in the board note's folder and never overwritten (FR-027)
 * - rename touches the frontmatter only — the md body is never modified (FR-033)
 * - deletion moves the file through the FileManager trash (FR-041)
 * - body link operations preserve non-link lines (FR-029)
 */
import { describe, it, expect } from 'vitest';
import type { App, TFile } from 'obsidian';
import {
	createNote,
	renameTitle,
	deleteNote,
	addLinkToBoard,
	removeLinkFromBoard,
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
			'---\nstory: New story\n---\n',
		);
		expect(file).not.toBeNull();
		expect(file?.path).toBe('boards/New story.md');
		expect(contents.get('boards/New story.md')).toBe(
			'---\nstory: New story\n---\n',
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
			'---\nstory: New story\n---\n',
		);
		expect(file?.path).toBe('New story.md');
		expect(contents.has('New story.md')).toBe(true);
	});

	it('refuses to overwrite an existing file and returns null (FR-027)', async () => {
		const { app, contents } = createMockApp({
			'Board.md': '---\nusm-board: true\n---\n',
			'Story.md': '---\nstory: Original\n---\n',
		});
		const result = await createNote(
			app,
			boardFile(),
			'Story',
			'---\nstory: Replacement\n---\n',
		);
		expect(result).toBeNull();
		expect(contents.get('Story.md')).toBe('---\nstory: Original\n---\n');
	});
});

describe('renameTitle (T006)', () => {
	it('renames a hierarchy note title in the frontmatter only (FR-033)', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\ntitle: Old name\ntask: "[[Task]]"\n---\n\nBody text to preserve.\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		const next = contents.get('Epic.md') ?? '';
		expect(next).toContain('title: New name');
		expect(next).not.toContain('Old name');
		// Title-only frontmatter change: the rest of the frontmatter and the
		// md body are byte-for-byte.
		expect(next).toContain('usm-object: epic');
		expect(next).toContain('task: "[[Task]]"');
		expect(next).toContain('Body text to preserve.');
	});

	it('renames a story story-slot (FR-031)', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\nstory: Old title\nepic: "[[Epic]]"\n---\n\nBody.\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('story: New title');
		expect(next).not.toContain('Old title');
		expect(next).toContain('epic: "[[Epic]]"');
	});

	it('updates the title slot of a story that lacks a story slot', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\ntitle: Old title\nepic: "[[Epic]]"\n---\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('title: New title');
		expect(next).not.toContain('story:');
	});

	it('adds a story slot when the note has no frontmatter', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '# Just a note\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'New title');
		const next = contents.get('Story.md') ?? '';
		expect(next).toBe('---\nstory: New title\n---\n# Just a note\n');
	});

	it('adds a title slot when a hierarchy note has no title', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\ntask: "[[Task]]"\n---\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		const next = contents.get('Epic.md') ?? '';
		expect(next).toContain('title: New name');
		expect(next).toContain('usm-object: epic');
	});

	it('treats an unknown usm-object value as a story (spec edge case)', async () => {
		const { app, contents } = createMockApp({
			'Note.md': '---\nusm-object: bolog\ntitle: Old title\n---\n',
		});
		await renameTitle(app, boardFile('Note.md'), 'New title');
		const next = contents.get('Note.md') ?? '';
		// The flag is ignored for structure; the note is treated as a story
		// and its displayed title (from `title`) is what the rename rewrites.
		expect(next).toContain('title: New title');
		expect(next).toContain('usm-object: bolog');
	});

	it('matches the title key case-insensitively', async () => {
		const { app, contents } = createMockApp({
			'Epic.md': '---\nusm-object: epic\nTITLE: Old name\n---\n',
		});
		await renameTitle(app, boardFile('Epic.md'), 'New name');
		expect(contents.get('Epic.md') ?? '').toContain('title: New name');
	});

	it('quotes values that are not safe plain scalars', async () => {
		const { app, contents } = createMockApp({
			'Story.md': '---\nstory: Old title\n---\n',
		});
		await renameTitle(app, boardFile('Story.md'), 'A: tricky title #1');
		const next = contents.get('Story.md') ?? '';
		expect(next).toContain('story: "A: tricky title #1"');
	});
});

describe('deleteNote (T006)', () => {
	it('moves the file to the system trash via the FileManager (FR-041)', async () => {
		const { app, contents, trashed } = createMockApp({
			'Story.md': '---\nstory: Old title\n---\n',
		});
		await deleteNote(app, boardFile('Story.md'));
		expect(contents.has('Story.md')).toBe(false);
		expect(trashed).toEqual(['Story.md']);
	});

	it('falls back to vault.delete when the FileManager is unavailable', async () => {
		const { app, contents, trashed } = createMockApp({
			'Story.md': '---\nstory: Old title\n---\n',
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

	it('removes a link line from the body', async () => {
		const { app, contents } = createMockApp({ 'Board.md': BODY.join('\n') });
		await removeLinkFromBoard(app, boardFile(), 3);
		const next = contents.get('Board.md') ?? '';
		expect(next.split('\n')).not.toContain('- [[S1]]');
		expect(next.split('\n')).toContain('- [[S2]]');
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
