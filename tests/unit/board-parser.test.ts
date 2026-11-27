/**
 * Unit tests for board file parsing (T005, US1).
 *
 * Covers `readBoardConfig` / `parseBoardConfigFromContent` and
 * `parseBoardEntries` from `src/obsidian/board-parser.ts` against the
 * versioned fixtures (T028) and in-memory notes:
 * - flag detection (`usm-board: true`, case-insensitive) — FR-001
 * - view detection (`usm-view: map|edit|preview`) — FR-026
 * - interleaved link-list parsing (hierarchy + stories, order kept) — FR-003
 * - hierarchy classification by `usm-object` flag (FR-002, E-07)
 * - hierarchy title cascade + parent resolution — FR-004/FR-005
 * - story relations + title cascade — FR-004/FR-009
 * - duplicate links preserved as separate entries — FR-018
 * - broken links marked `isBroken: true` — FR-018
 * - unknown config values fall back to defaults — spec edge case
 */
import { describe, it, expect } from 'vitest';
import {
	readBoardConfig,
	parseBoardConfigFromContent,
	parseBoardEntries,
} from '../../src/obsidian/board-parser';
import { loadFixtureApp, buildAppFromContents } from '../helpers/fixture-app';

describe('readBoardConfig (T005)', () => {
	it('detects usm-board: true in the fixture board (FR-001)', () => {
		const { app, file } = loadFixtureApp();
		expect(readBoardConfig(app, file('board.md')).isBoard).toBe(true);
	});

	it('detects the flag case-insensitively (FR-001)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nUSM-Board: TRUE\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).isBoard).toBe(true);
	});

	it('treats a missing flag as a non-board (FR-001)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\ntitle: notes\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).isBoard).toBe(false);
	});

	it('treats usm-board: false as a non-board (FR-001)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: false\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).isBoard).toBe(false);
	});

	it('ignores unknown frontmatter attributes without error (spec edge case)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\nsome-other-attr: hello\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md'))).toEqual({
			isBoard: true,
			usmView: 'map',
		});
	});

	it('returns defaults for a file with no frontmatter (FR-021)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md'))).toEqual({
			isBoard: false,
			usmView: 'map',
		});
	});

	it('reads usm-view: edit (FR-026)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\nusm-view: edit\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).usmView).toBe('edit');
	});

	it('defaults usm-view to map when missing (FR-026)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).usmView).toBe('map');
	});

	it('falls back to map for unrecognized usm-view values (FR-026, spec edge case)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\nusm-view: bogus\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).usmView).toBe('map');
	});

	it('matches usm-view case-insensitively (FR-026)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\nUSM-View: EDIT\n---\n\n- [[S1]]\n',
			'S1.md': 'story\n',
		});
		expect(readBoardConfig(app, file('b.md')).usmView).toBe('edit');
	});
});

describe('parseBoardConfigFromContent (T005)', () => {
	it('parses isBoard and usm-view from raw frontmatter content', () => {
		expect(
			parseBoardConfigFromContent(
				'---\nusm-board: true\nusm-view: preview\n---\n\n# Board\n',
			),
		).toEqual({ isBoard: true, usmView: 'preview' });
	});

	it('returns defaults with no frontmatter block', () => {
		expect(parseBoardConfigFromContent('# Board\n')).toEqual({
			isBoard: false,
			usmView: 'map',
		});
	});
});

describe('parseBoardEntries (T005)', () => {
	it('extracts the interleaved link list in body order (FR-003)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		expect(parsed.links).toHaveLength(14);
		expect(parsed.links.map((l) => l.kind)).toEqual([
			'release',
			'release',
			'activity',
			'task',
			'epic',
			'epic',
			'story',
			'story',
			'story',
			'story',
			'story',
			'story',
			'story',
			'story',
		]);
		expect(parsed.links.map((l) => l.displayText)).toEqual([
			'v1.0',
			'v2.0',
			'Onboarding',
			'Sign up',
			'Registration',
			'Login',
			'S1',
			'S2',
			'S3',
			'S4',
			'S5',
			'S6',
			'Create first board (duplicate)',
			'Missing story',
		]);
	});

	it('classifies hierarchy notes by the usm-object flag (FR-002)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		const hierarchy = parsed.hierarchy;
		expect(hierarchy).toHaveLength(6);
		expect(hierarchy.map((h) => h.kind)).toEqual([
			'release',
			'release',
			'activity',
			'task',
			'epic',
			'epic',
		]);
	});

	it('resolves hierarchy titles via the cascade and resolves parents to paths (FR-004/FR-005)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		const byPath = new Map(parsed.hierarchy.map((h) => [h.targetPath, h]));

		const release = byPath.get('v1.0.md');
		expect(release).toMatchObject({ kind: 'release', title: 'v1.0', key: 'v1.0', parentPath: null });

		const activity = byPath.get('Onboarding.md');
		expect(activity).toMatchObject({ kind: 'activity', title: 'Onboarding', key: 'onboarding', parentPath: null });

		const task = byPath.get('Sign up.md');
		expect(task).toMatchObject({
			kind: 'task',
			title: 'Sign up',
			key: 'sign up',
			parentPath: 'Onboarding.md',
		});

		const epic = byPath.get('Registration.md');
		expect(epic).toMatchObject({
			kind: 'epic',
			title: 'Registration',
			key: 'registration',
			parentPath: 'Sign up.md',
		});
	});

	it('resolves story relations and title cascade (FR-004/FR-009)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		const stories = parsed.stories;
		const s1 = stories[0];
		expect(s1?.targetPath).toBe('S1.md');
		expect(s1?.attributes).toEqual({
			activity: null,
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Registration', linkPath: 'Registration.md' },
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
		// Title cascade: the `story` attribute wins.
		expect(s1?.title).toBe('Create first board');
	});

	it('preserves duplicate links as separate entries with distinct ids (FR-018)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		const first = parsed.stories[0];
		const duplicate = parsed.stories[6];
		expect(first?.targetPath).toBe('S1.md');
		expect(duplicate?.targetPath).toBe('S1.md');
		expect(duplicate?.id).not.toBe(first?.id);
		expect(duplicate?.displayText).toBe('Create first board (duplicate)');
		expect(first?.displayText).toBe('S1');
	});

	it('marks broken links with isBroken: true and null target (FR-018)', () => {
		const { app, file } = loadFixtureApp();
		const parsed = parseBoardEntries(app, file('board.md'));
		const broken = parsed.links[13];
		expect(broken).toMatchObject({
			kind: 'story',
			targetPath: null,
			isBroken: true,
			displayText: 'Missing story',
		});
		const brokenStory = parsed.stories[7];
		expect(brokenStory?.isBroken).toBe(true);
		expect(brokenStory?.targetPath).toBeNull();
		expect(brokenStory?.displayText).toBe('Missing story');
	});

	it('returns empty lists for a board with no links (FR-003)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\n---\n\n# Empty board\n\nNo links here.\n',
		});
		expect(parseBoardEntries(app, file('b.md'))).toEqual({
			links: [],
			stories: [],
			hierarchy: [],
		});
	});

	it('returns empty lists when the file has no cache entry', () => {
		const { app } = buildAppFromContents({
			'b.md': '---\nusm-board: true\n---\n',
		});
		const unknown = { path: 'unknown.md', basename: 'unknown' } as never;
		expect(parseBoardEntries(app, unknown)).toEqual({
			links: [],
			stories: [],
			hierarchy: [],
		});
	});

	it('ignores non-wikilink lines (headers, text, empty lines) (FR-003)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': [
				'---',
				'usm-board: true',
				'---',
				'',
				'# A header line',
				'',
				'Just a paragraph of text.',
				'- [[S1]]',
				'plain line with no link',
				'- [[S2]]',
				'',
			].join('\n'),
			'S1.md': 'story one\n',
			'S2.md': 'story two\n',
		});
		const parsed = parseBoardEntries(app, file('b.md'));
		expect(parsed.stories).toHaveLength(2);
		expect(parsed.stories.map((e) => e.targetPath)).toEqual(['S1.md', 'S2.md']);
	});

	it('keeps heading references out of the resolved target (FR-003)', () => {
		const { app, file } = buildAppFromContents({
			'b.md': '---\nusm-board: true\n---\n\n- [[S1#Details]]\n',
			'S1.md': 'story\n\n## Details\n',
		});
		const parsed = parseBoardEntries(app, file('b.md'));
		expect(parsed.links).toHaveLength(1);
		expect(parsed.links[0]?.targetPath).toBe('S1.md');
		expect(parsed.links[0]?.isBroken).toBe(false);
	});
});
