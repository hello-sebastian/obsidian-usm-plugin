/**
 * T028 (US11) — the formatting module is the single owner of the board
 * file's formatting and ordering (contracts/board-file-format.md, E-01, E-07).
 *
 * Audit evidence (pillar 1 — single owner):
 * - A repo-wide grep of `src/` for vault write primitives
 *   (`vault.write/modify/create/rename/process/delete/copy`) and
 *   `fileManager.*` calls finds real invocations ONLY in
 *   src/obsidian/board-file-writer.ts (plus its `fileManager.trashFile`
 *   via a local alias). The one exception is `writeUsmView`
 *   (board-view.ts) — a frontmatter-only `usm-view` write (T046/FR-026)
 *   that never touches the body.
 * - The pure formatting/ordering primitives (parse, serialize, link-line
 *   insert/remove/move) live in src/domain/board-file.ts and the writer
 *   delegates to them.
 *
 * Pillar 3 (self-healing): the map is rebuilt from the board file on every
 * render — `renderMap` re-reads the body; no DOM-derived state feeds back
 * into the file. The event-driven mechanism is covered by
 * tests/integration/live-update.test.ts ("re-renders the map when the board
 * file itself changes"); the self-heal test below re-confirms it on a board
 * that carries free-form notes.
 *
 * These tests cover the Phase 13 Independent Test: add / move / rename /
 * delete / duplicate each leave the board file reflecting the final
 * structure while the free-form user notes above and below the link list
 * survive byte-for-byte (pillar 2). The move coverage spans every production
 * write path: story drag&drop (moveStoryInBoard) and the four hierarchy
 * drag&drop paths (moveEpicInBoard / moveTaskInBoard / moveActivityInBoard /
 * moveReleaseInBoard). The pillar-1 audit is also an executable regression
 * guard: the last describe re-runs the write-primitive scan over src/ and
 * fails if a new write site appears outside the writer.
 */
// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import {
	clearRelationSlot,
	createNote,
	renameTitle,
	deleteNote,
	addLinkToBoard,
	removeBoardLinks,
	moveLinkInBoard,
	moveStoryInBoard,
	moveEpicInBoard,
	moveTaskInBoard,
	moveActivityInBoard,
	moveReleaseInBoard,
	buildDuplicateContent,
	type StoryMovePlan,
} from '../../src/obsidian/board-file-writer';
import {
	parseBoardFile,
	parseBoardLinks,
	isLinkLine,
} from '../../src/domain/board-file';
import type { HierarchyNoteEntry, StoryEntry } from '../../src/domain/types';
import {
	createBoardVault,
	mountBoardView,
	type BoardVaultMock,
} from '../helpers/mock-board-vault';
import { patchHTMLElement } from '../helpers/dom-patch';

// --- Fixture -----------------------------------------------------------------

const BOARD = 'Board.md';
const FIRST = 'Story: First story';
const SECOND = 'Story: Second story';
const ALPHA = 'Release: Alpha';
const BETA = 'Release: Beta';

/**
 * A board whose body carries free-form notes above and below the link list
 * (a header, prose lines, an HTML comment, a footer) — E-01: non-link lines
 * are preserved byte-for-byte and ignored for structure.
 */
function seedFiles(): Record<string, string> {
	return {
		[BOARD]: [
			'---',
			'usm-board: true',
			'usm-view: map',
			'---',
			'# Board notes',
			'',
			'Free-form intro — must survive every operation.',
			'',
			`- [[${ALPHA}]]`,
			`- [[${FIRST}]]`,
			`- [[${SECOND}]]`,
			`- [[${BETA}]]`,
			'',
			'<!-- trailing comment -->',
			'Footer free-form line.',
			'',
		].join('\n'),
		[`${ALPHA}.md`]: '---\nusm-object: release\ntitle: Release: Alpha\n---\n',
		[`${BETA}.md`]: '---\nusm-object: release\ntitle: Release: Beta\n---\n',
		[`${FIRST}.md`]: [
			'---',
			`story: ${FIRST}`,
			'release: "[[Release: Alpha]]"',
			'---',
			'# Notes',
			'',
			'Story body prose.',
			'',
		].join('\n'),
		[`${SECOND}.md`]: [
			'---',
			`story: ${SECOND}`,
			'release: "[[Release: Alpha]]"',
			'---',
			'',
		].join('\n'),
		// Unlinked in the seed — the self-heal test links it externally.
		'Story: Third story.md': [
			'---',
			'story: Story: Third story',
			'release: "[[Release: Alpha]]"',
			'---',
			'',
		].join('\n'),
	};
}

const H_ONE = 'Activity: One';
const H_TWO = 'Activity: Two';
const H_ALPHA = 'Task: Alpha task';
const H_BETA = 'Task: Beta task';
const H_E1 = 'Epic: E1';
const H_E2 = 'Epic: E2';

/**
 * A hierarchy board (activity → task → epic chains, both tasks under the
 * first activity) carrying the same prose fences — the fixture for the four
 * production hierarchy drag & drop paths.
 */
function seedHierarchy(): Record<string, string> {
	return {
		[BOARD]: [
			'---',
			'usm-board: true',
			'---',
			'# Board notes',
			'',
			'Free-form intro — must survive every move.',
			'',
			`- [[${H_ONE}]]`,
			`- [[${H_ALPHA}]]`,
			`- [[${H_E1}]]`,
			`- [[${H_E2}]]`,
			`- [[${H_BETA}]]`,
			`- [[${H_TWO}]]`,
			'',
			'<!-- trailing comment -->',
			'Footer free-form line.',
			'',
		].join('\n'),
		[`${H_ONE}.md`]: '---\nusm-object: activity\ntitle: Activity: One\n---\n',
		[`${H_TWO}.md`]: '---\nusm-object: activity\ntitle: Activity: Two\n---\n',
		[`${H_ALPHA}.md`]:
			'---\nusm-object: task\ntitle: Task: Alpha task\nactivity: "[[Activity: One]]"\n---\n',
		[`${H_BETA}.md`]:
			'---\nusm-object: task\ntitle: Task: Beta task\nactivity: "[[Activity: One]]"\n---\n',
		[`${H_E1}.md`]:
			'---\nusm-object: epic\ntitle: Epic: E1\ntask: "[[Task: Alpha task]]"\n---\n',
		[`${H_E2}.md`]:
			'---\nusm-object: epic\ntitle: Epic: E2\ntask: "[[Task: Alpha task]]"\n---\n',
	};
}

/** The body lines that are NOT link lines — the user's free-form notes. */
function nonLinkLines(content: string): string[] {
	return parseBoardFile(content).body.filter((line) => !isLinkLine(line));
}

function bodyLinks(content: string) {
	return parseBoardLinks(parseBoardFile(content).body);
}

function linkOrder(content: string): string[] {
	return bodyLinks(content).map((link) => link.target);
}

function lineIndexOf(content: string, target: string): number {
	const link = bodyLinks(content).find((l) => l.target === target);
	if (link === undefined) {
		throw new Error(`No board link for: ${target}`);
	}
	return link.lineIndex;
}

/** A StoryEntry for `target`, as the cached parse would hand to the writer. */
function storyEntry(content: string, target: string): StoryEntry {
	const link = bodyLinks(content).find((l) => l.target === target);
	if (link === undefined) {
		throw new Error(`No board link for: ${target}`);
	}
	return {
		id: `${BOARD}:${link.lineIndex}`,
		targetPath: `${target}.md`,
		displayText: target,
		attributes: { activity: null, task: null, epic: null, release: null },
		title: target,
		isBroken: false,
		bodyLineIndex: link.lineIndex,
	};
}

/**
 * A HierarchyNoteEntry for `target`, as the cached parse would hand to
 * the writer (the writer only reads `targetPath` and `bodyLineIndex`).
 */
function hierarchyEntry(
	content: string,
	target: string,
	kind: HierarchyNoteEntry['kind'],
): HierarchyNoteEntry {
	const link = bodyLinks(content).find((l) => l.target === target);
	if (link === undefined) {
		throw new Error(`No board link for: ${target}`);
	}
	return {
		kind,
		targetPath: `${target}.md`,
		title: target,
		key: target,
		parentPath: null,
		bodyLineIndex: link.lineIndex,
	};
}

/**
 * The prose fences pin the link block's position: deep-equality of the
 * filtered lines alone would miss a prose line RELOCATED among the links
 * (the filtered order stays unchanged). The header must stay above every
 * link line and the footer below the last one.
 */
function proseFencesHold(content: string): void {
	const body = parseBoardFile(content).body;
	const headerIdx = body.indexOf('# Board notes');
	const footerIdx = body.indexOf('Footer free-form line.');
	const linkIdx = body.flatMap((line, i) => (isLinkLine(line) ? [i] : []));
	expect(headerIdx).toBeGreaterThanOrEqual(0);
	expect(footerIdx).toBeGreaterThanOrEqual(0);
	expect(linkIdx.length).toBeGreaterThan(0);
	expect(Math.min(...linkIdx)).toBeGreaterThan(headerIdx);
	expect(Math.max(...linkIdx)).toBeLessThan(footerIdx);
}

// --- Tests ------------------------------------------------------------------

beforeAll(() => {
	patchHTMLElement();
});

describe('T028 — the formatting module is the single owner (US11, E-01/E-07)', () => {
	let vault: BoardVaultMock;

	beforeEach(() => {
		vault = createBoardVault(seedFiles());
	});

	it('add: createNote + addLinkToBoard update the structure; free-form notes survive byte-for-byte', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const fmBefore = parseBoardFile(before).frontmatter;

		const created = await createNote(
			vault.app,
			board,
			'Story: Fourth story',
			'---\nstory: Fourth story\n---\n',
		);
		expect(created?.path).toBe('Story: Fourth story.md');
		await addLinkToBoard(
			vault.app,
			board,
			lineIndexOf(before, SECOND) + 1,
			'- [[Story: Fourth story]]',
		);

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(parseBoardFile(after).frontmatter).toEqual(fmBefore);
		expect(linkOrder(after)).toEqual([
			ALPHA,
			FIRST,
			SECOND,
			'Story: Fourth story',
			BETA,
		]);
	});

	it('move (story drag): moveStoryInBoard reorders the body; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const storyBefore = vault.content(`${FIRST}.md`);

		// Drag FIRST after SECOND within the same Alpha cell. A same-cell
		// drag re-states the landing cell's slots (board-view's
		// resolveStoryMoveSlots): releaseLink is the cell's release — a null
		// would REMOVE the slot (StoryMovePlan semantics).
		const plan: StoryMovePlan = {
			remaining: [storyEntry(before, SECOND)],
			insertAt: 1,
			epicLink: null,
			releaseLink: `[[${ALPHA}]]`,
			taskLink: null,
			activityLink: null,
		};
		await moveStoryInBoard(vault.app, board, storyEntry(before, FIRST), plan);

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([ALPHA, SECOND, FIRST, BETA]);
		// The re-stated slot equals the stored value — the story note is
		// untouched (release slot + body prose preserved).
		expect(vault.content(`${FIRST}.md`)).toBe(storyBefore);
		expect(storyBefore).toContain(`release: "[[${ALPHA}]]"`);
	});

	it('move (line primitive): moveLinkInBoard reorders the body; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);

		// The writer's generic line-move primitive — no production caller yet
		// (the production drag & drop paths are the story test above and the
		// four hierarchy tests below); kept so the primitive stays covered.
		// Move BETA's line before ALPHA's (indices in the post-removal
		// array — ALPHA is unaffected by removing BETA).
		await moveLinkInBoard(
			vault.app,
			board,
			lineIndexOf(before, BETA),
			lineIndexOf(before, ALPHA),
		);

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([BETA, ALPHA, FIRST, SECOND]);
	});

	it('move (release drag): moveReleaseInBoard reorders the body; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const releaseBefore = vault.content(`${ALPHA}.md`);

		// Drag ALPHA after BETA — the production release drag & drop path
		// (board-view's applyReleaseMove). insertAt indexes the remaining
		// release lines; 1 = one past the end → land after BETA.
		await moveReleaseInBoard(vault.app, board, {
			source: hierarchyEntry(before, ALPHA, 'release'),
			insertAt: 1,
		});

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([FIRST, SECOND, BETA, ALPHA]);
		// Releases carry no relations — the note is untouched.
		expect(vault.content(`${ALPHA}.md`)).toBe(releaseBefore);
	});

	it('rename: renameTitle touches the note only — the board file is byte-identical', async () => {
		const boardBefore = vault.content(BOARD);
		const story = vault.file(`${FIRST}.md`);

		await renameTitle(vault.app, story, 'First story renamed');

		const storyAfter = vault.content(`${FIRST}.md`);
		// yamlScalar quotes the value — the slot is rewritten, not appended.
		expect(storyAfter).toContain('story: "First story renamed"');
		// The note body is untouched (FR-033).
		expect(storyAfter).toContain('# Notes');
		expect(storyAfter).toContain('Story body prose.');
		// The board file is not part of a rename at all.
		expect(vault.content(BOARD)).toBe(boardBefore);
	});

	it('delete: removeBoardLinks + deleteNote remove the line and the note; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);

		await removeBoardLinks(vault.app, board, [
			{ lineIndex: lineIndexOf(before, SECOND), targetPath: `${SECOND}.md` },
		]);
		await deleteNote(vault.app, vault.file(`${SECOND}.md`));

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([ALPHA, FIRST, BETA]);
		expect(vault.trashed).toContain(`${SECOND}.md`);
		expect(vault.app.vault.getAbstractFileByPath(`${SECOND}.md`)).toBeNull();
	});

	it('clearRelationSlot: a PL-synonym slot line is removed, everything else survives byte-for-byte (FR-012, FR-042)', async () => {
		const vault = createBoardVault({
			[BOARD]: ['---', 'usm-board: true', '---', '- [[Epic1]]', '- [[S1]]'].join('\n'),
			'Epic1.md': '---\nusm-object: epic\ntitle: Epic 1\n---\n',
			'S1.md': [
				'---',
				'epik: "[[Epic1]]"',
				'release: "[[2.0]]"',
				'---',
				'# Notes',
				'',
				'Story body prose.',
				'',
			].join('\n'),
		});

		await clearRelationSlot(vault.app, vault.file('S1.md'), 'epic');

		const after = vault.content('S1.md');
		expect(after).not.toContain('epik:');
		expect(after).toContain('release: "[[2.0]]"');
		expect(after).toContain('# Notes');
		expect(after).toContain('Story body prose.');
	});

	it('move (story drag): a PL-keyed story keeps its slot spelling when the chain changes (FR-012)', async () => {
		const vault = createBoardVault({
			[BOARD]: ['---', 'usm-board: true', '---', '- [[PL story]]'].join('\n'),
			'PL story.md': [
				'---',
				'zadanie: "[[Stare zadanie]]"',
				'aktywność: "[[Stara aktywność]]"',
				'---',
				'# PL story',
				'',
			].join('\n'),
		});

		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const plan: StoryMovePlan = {
			remaining: [],
			insertAt: 0,
			epicLink: null,
			releaseLink: null,
			taskLink: '[[Nowe zadanie]]',
			activityLink: '[[Nowa aktywność]]',
		};
		await moveStoryInBoard(vault.app, board, storyEntry(before, 'PL story'), plan);

		const after = vault.content('PL story.md');
		// Synonym-aware gates (FR-012): `zadanie:`/`aktywność:` are
		// recognized slots — the move rewrites their values and keeps the
		// note's own key spelling. A canonical-only gate would leave the
		// stale chain slots behind.
		expect(after).toContain('zadanie: "[[Nowe zadanie]]"');
		expect(after).toContain('aktywność: "[[Nowa aktywność]]"');
		expect(after).toContain('# PL story');
	});

	it('duplicate: buildDuplicateContent + createNote + addLinkToBoard; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);

		// The duplicate flow (board-view): build the copy's content, create
		// the note, then link it after the source's line.
		const source = vault.file(`${FIRST}.md`);
		const content = buildDuplicateContent(
			await vault.app.vault.read(source),
			'First story copy',
			new Map<string, string>(),
		);
		const created = await createNote(vault.app, board, 'First story copy', content);
		expect(created?.path).toBe('First story copy.md');
		await addLinkToBoard(
			vault.app,
			board,
			lineIndexOf(before, FIRST) + 1,
			'- [[First story copy]]',
		);

		const copy = vault.content('First story copy.md');
		expect(copy).toContain('story: "First story copy"');
		// The copy carries the source's body prose.
		expect(copy).toContain('# Notes');
		expect(copy).toContain('Story body prose.');
		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([
			ALPHA,
			FIRST,
			'First story copy',
			SECOND,
			BETA,
		]);
		// The source note is untouched by the duplication.
		expect(vault.content(`${FIRST}.md`)).toContain(`story: ${FIRST}`);
	});

	it('self-heal: an external board edit re-renders the map from the file; free-form notes are ignored, never written', async () => {
		vi.useFakeTimers();
		try {
			const view = await mountBoardView(vault);
			const cards = (): number =>
				view.contentEl.querySelectorAll('.usm-story-card').length;
			// FIRST and SECOND render; THIRD exists but is unlinked.
			expect(cards()).toBe(2);

			// A visual error heals by re-rendering from the board file: an
			// external edit adds a story link; the map rebuilds from the file.
			const board = vault.file(BOARD);
			await vault.app.vault.process(board, (content) =>
				content.replace(
					`- [[${FIRST}]]`,
					`- [[${FIRST}]]\n- [[Story: Third story]]`,
				),
			);
			vault.fire('changed', board);

			// Not yet — the update is debounced.
			expect(cards()).toBe(2);
			vi.advanceTimersByTime(250);
			expect(cards()).toBe(3);

			// The render path never writes: the free-form notes and the
			// frontmatter are exactly as seeded.
			const seed = seedFiles()[BOARD] ?? '';
			expect(nonLinkLines(vault.content(BOARD))).toEqual(nonLinkLines(seed));
			expect(parseBoardFile(vault.content(BOARD)).frontmatter).toEqual(
				parseBoardFile(seed).frontmatter,
			);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('T028 pillar 2 — hierarchy drag & drop paths preserve the prose', () => {
	let vault: BoardVaultMock;

	beforeEach(() => {
		vault = createBoardVault(seedHierarchy());
	});

	it('move (epic drag): moveEpicInBoard reorders the group; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const epicBefore = vault.content(`${H_E1}.md`);

		// Drag E1 after E2 within the same task group (board-view's
		// applyEpicMove): targetTaskPath is the landing task, insertAt
		// indexes the group's remaining epic lines; null links leave the
		// stored relations untouched.
		await moveEpicInBoard(vault.app, board, {
			source: hierarchyEntry(before, H_E1, 'epic'),
			targetTaskPath: `${H_ALPHA}.md`,
			insertAt: 1,
			newTaskLink: null,
			newChildTaskLink: null,
			newChildActivityLink: null,
			children: [],
		});

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([
			H_ONE,
			H_ALPHA,
			H_E2,
			H_E1,
			H_BETA,
			H_TWO,
		]);
		// The epic note is untouched (newTaskLink null = leave untouched).
		expect(vault.content(`${H_E1}.md`)).toBe(epicBefore);
	});

	it('move (task drag): moveTaskInBoard moves the task + epic block; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const taskBefore = vault.content(`${H_ALPHA}.md`);

		// Drag Alpha after Beta within the same activity group (board-view's
		// applyTaskMove): the task line moves together with its child epic
		// lines (E1, E2) as one block.
		await moveTaskInBoard(vault.app, board, {
			source: hierarchyEntry(before, H_ALPHA, 'task'),
			targetActivityPath: `${H_ONE}.md`,
			insertAt: 1,
			newActivityLink: null,
			newChildActivityLink: null,
			children: [],
		});

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([
			H_ONE,
			H_BETA,
			H_ALPHA,
			H_E1,
			H_E2,
			H_TWO,
		]);
		// The task note is untouched (newActivityLink null = leave untouched).
		expect(vault.content(`${H_ALPHA}.md`)).toBe(taskBefore);
	});

	it('move (activity drag): moveActivityInBoard moves the activity + descendant block; free-form notes survive', async () => {
		const board = vault.file(BOARD);
		const before = vault.content(BOARD);
		const proseBefore = nonLinkLines(before);
		const activityBefore = vault.content(`${H_ONE}.md`);

		// Drag One after Two (board-view's applyActivityMove): the activity
		// line moves together with every line whose chain resolves to it
		// (the task and epic descendants); story lines are never touched.
		await moveActivityInBoard(vault.app, board, {
			source: hierarchyEntry(before, H_ONE, 'activity'),
			insertAt: 1,
		});

		const after = vault.content(BOARD);
		expect(nonLinkLines(after)).toEqual(proseBefore);
		proseFencesHold(after);
		expect(linkOrder(after)).toEqual([
			H_TWO,
			H_ONE,
			H_ALPHA,
			H_E1,
			H_E2,
			H_BETA,
		]);
		// Activities carry no relations — no note file is written at all.
		expect(vault.content(`${H_ONE}.md`)).toBe(activityBefore);
	});
});

describe('T028 pillar 1 — executable single-owner guard', () => {
	/**
	 * T028's first ask: every board-file mutation routes through the writer.
	 * The audit above is a comment; this is its regression gate — a new write
	 * site outside the allowlist fails here. Best-effort by design: comments
	 * are stripped and only these call shapes are matched, so a write hidden
	 * behind an exotic alias would slip through (the grep audit stays the
	 * source of truth; this catches the common regressions).
	 */
	const REPO_ROOT = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		'../..',
	);
	const SRC_ROOT = path.join(REPO_ROOT, 'src');
	/** Files sanctioned to touch vault write primitives (FR-028). */
	const ALLOWED = new Set([
		'src/obsidian/board-file-writer.ts',
		// writeUsmView — the contract-sanctioned frontmatter-only usm-view
		// write (T046/FR-026); it never touches the board body.
		'src/obsidian/board-view.ts',
	]);
	const WRITE_SITE =
		/\bvault\s*\.\s*(?:write|modify|create|rename|process|delete|copy|createBinary|createFolder)\s*\(|\bfileManager\s*\.\s*\w+\s*\(|\btrashFile\s*\(|\bprocessText\s*\(/;

	function walkTs(dir: string): string[] {
		const out: string[] = [];
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				out.push(...walkTs(full));
			} else if (/\.tsx?$/.test(entry.name)) {
				out.push(full);
			}
		}
		return out;
	}

	/** Strip block and line comments so doc mentions don't count as writes. */
	function stripComments(code: string): string {
		return code
			.replace(/\/\*[\s\S]*?\*\//g, ' ')
			.replace(/\/\/[^\n]*/g, '');
	}

	it('no write site exists outside the writer (+ the writeUsmView exception)', () => {
		const offenders = walkTs(SRC_ROOT)
			.filter((file) =>
				WRITE_SITE.test(stripComments(readFileSync(file, 'utf8'))),
			)
			.map((file) => path.relative(REPO_ROOT, file).split(path.sep).join('/'))
			.filter((rel) => !ALLOWED.has(rel));
		expect(offenders).toEqual([]);
	});
});
