/**
 * Integration tests for the full data pipeline (T032, US5).
 *
 * Exercises the complete pipeline end to end — board file →
 * `parseBoardEntries` (which resolves hierarchy notes, their chains and
 * per-story attributes/titles) → `buildGridModel` — against the versioned
 * fixtures (T028) and in-memory notes:
 * - stories with missing attributes land in the correct cells — FR-011
 * - broken links produce `isBroken` entries with the correct grid position
 *   — FR-018 edge case
 * - stories with no frontmatter are fully unassigned — FR-011
 * - hierarchy notes drive the structure (columns from epic chains, rows
 *   from release notes — body order, Unassigned first when needed) —
 *   FR-004/FR-005/FR-006
 * - the resulting `GridModel` matches the expected structure (cell keys,
 *   order, unassigned flags) — SC-002, SC-003
 *
 * No Obsidian runtime is required: the fixture harness builds a mock
 * `metadataCache` from plain-Markdown notes (research R-02, R-13).
 */
import { describe, it, expect } from 'vitest';
import { parseBoardEntries } from '../../src/obsidian/board-parser';
import { buildGridModel } from '../../src/domain/board-model';
import {
	loadFixtureApp,
	buildAppFromContents,
	type FixtureApp,
} from '../helpers/fixture-app';
import { UNASSIGNED, cellKey } from '../../src/domain/types';
import type { GridModel, StoryEntry } from '../../src/domain/types';

/**
 * Run the complete data pipeline for a board file:
 * entries (with per-story attributes + titles) → grid model.
 */
function runPipeline(fixture: FixtureApp, boardPath: string): {
	entries: StoryEntry[];
	model: GridModel;
} {
	const boardFile = fixture.file(boardPath);
	const parsed = parseBoardEntries(fixture.app, boardFile);
	const model = buildGridModel(parsed.stories, parsed.hierarchy);
	return { entries: parsed.stories, model };
}

describe('pipeline — fixture board end to end (SC-002, SC-003)', () => {
	it('produces one entry per story link occurrence, in order (FR-003, FR-018)', () => {
		const { entries } = runPipeline(loadFixtureApp(), 'board.md');
		// The fixture board body links 14 notes: 6 hierarchy + 8 story
		// occurrences (S1 appears twice).
		expect(entries).toHaveLength(8);
		expect(entries.map((e) => e.id)).toEqual([
			'board.md::6',
			'board.md::7',
			'board.md::8',
			'board.md::9',
			'board.md::10',
			'board.md::11',
			'board.md::12',
			'board.md::13',
		]);
	});

	it('resolves each story\'s attributes and title through the pipeline (FR-004, FR-009, FR-012)', () => {
		const { entries } = runPipeline(loadFixtureApp(), 'board.md');
		// S1 — complete story, English field names, wikilink relations.
		expect(entries[0]?.attributes).toEqual({
			activity: null,
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Registration', linkPath: 'Registration.md' },
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
		expect(entries[0]?.title).toBe('Create first board');
		// S4 — Polish field names normalize onto the same canonical axes.
		expect(entries[3]?.attributes).toEqual({
			activity: { text: 'Onboarding', linkPath: 'Onboarding.md' },
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Registration', linkPath: 'Registration.md' },
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
		expect(entries[3]?.title).toBe('Polish story');
		// S3 — no frontmatter → all attributes null, title falls back to
		// the file name (FR-009 cascade, step 4).
		expect(entries[2]?.attributes).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
		expect(entries[2]?.title).toBe('S3');
	});

	it('builds the expected GridModel structure (columns from epic chains, rows from release notes)', () => {
		const { model } = runPipeline(loadFixtureApp(), 'board.md');

		// Columns: epic notes in body order, consecutive-grouped by their
		// derived chain (Registration + Login share Sign up under Onboarding).
		expect(model.activities).toHaveLength(2);
		expect(model.activities[0]?.activity.label).toBe('Onboarding');
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual(['Sign up']);
		expect(model.activities[0]?.tasks[0]?.epics.map((e) => e.label)).toEqual([
			'Registration',
			'Login',
		]);
		// Trailing Unassigned epic column (broken-chain/ghost-story cells).
		expect(model.activities[1]?.activity.key).toBe(UNASSIGNED);
		expect(model.activities[1]?.tasks[0]?.epics.map((e) => e.key)).toEqual([
			UNASSIGNED,
		]);

		// Release rows: Unassigned first (S3/S5/Missing lack a release),
		// then body order — one row per release note, keyed by targetPath.
		expect(model.releases.map((r) => r.key)).toEqual([
			UNASSIGNED,
			'v1.0.md',
			'v2.0.md',
		]);

		// Every level has an "Unassigned" section (FR-011).
		expect(model.unassigned).toEqual({
			activity: true,
			task: true,
			epic: true,
			release: true,
		});

		// The expected cells, holding all 8 entries. Cell key components
		// are note targetPaths (object identity).
		expect([...model.cells.keys()].sort()).toEqual(
			[
				cellKey('Onboarding.md', 'Sign up.md', 'Registration.md', 'v1.0.md'),
				cellKey('Onboarding.md', 'Sign up.md', 'Login.md', UNASSIGNED),
				cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0.md'),
				cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED),
			].sort(),
		);
		let total = 0;
		for (const bucket of model.cells.values()) {
			total += bucket.length;
		}
		expect(total).toBe(8);

		// Entry identity is the note targetPath (FR-007: headers resolve to notes).
		expect(model.activities[0]?.activity.key).toBe('Onboarding.md');
		expect(model.activities[0]?.tasks[0]?.task.key).toBe('Sign up.md');
		expect(model.activities[0]?.tasks[0]?.epics[0]?.key).toBe('Registration.md');
		expect(model.releases.map((r) => r.key)).toContain('v1.0.md');
	});

	it('keeps the duplicate S1 link as a separate entry in the same cell (FR-018)', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const cell = model.cells.get(
			cellKey('Onboarding.md', 'Sign up.md', 'Registration.md', 'v1.0.md'),
		);
		// S1, S4 and the duplicate S1 all share the same cell.
		expect(cell).toHaveLength(3);
		expect(cell?.map((e) => e.id)).toEqual([
			entries[0]?.id,
			entries[3]?.id,
			entries[6]?.id,
		]);
		expect(cell?.map((e) => e.displayText)).toEqual([
			'S1',
			'S4',
			'Create first board (duplicate)',
		]);
	});

	it('completes without error on a board full of incomplete data (SC-003)', () => {
		// The fixture board contains every edge case at once: missing
		// attributes at each level, no frontmatter, duplicates, and a
		// broken link. The pipeline must complete and place every entry.
		const { entries, model } = runPipeline(loadFixtureApp(), 'board.md');
		let placed = 0;
		for (const bucket of model.cells.values()) {
			placed += bucket.length;
		}
		expect(placed).toBe(entries.length);
	});
});

describe('pipeline — missing attributes land in UNASSIGNED cells (FR-011)', () => {
	it('places S2 (missing epic) in the trailing unassigned epic cell of the v1.0 row', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const s2 = entries[1];
		const cell = model.cells.get(
			cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0.md'),
		);
		expect(cell?.some((e) => e.id === s2?.id)).toBe(true);
		expect(s2?.attributes).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
	});

	it('places S5 (missing release) in the UNASSIGNED release row', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const s5 = entries[4];
		const cell = model.cells.get(
			cellKey('Onboarding.md', 'Sign up.md', 'Login.md', UNASSIGNED),
		);
		expect(cell).toHaveLength(1);
		expect(cell?.[0]?.id).toBe(s5?.id);
		expect(s5?.attributes.release).toBeNull();
	});

	it('places S6 (broken epic link) in the trailing unassigned epic cell of the v1.0 row', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const s6 = entries[5];
		const cell = model.cells.get(
			cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0.md'),
		);
		expect(cell?.some((e) => e.id === s6?.id)).toBe(true);
		// The broken epic degrades to an inert label with no linkPath.
		expect(s6?.attributes.epic).toEqual({ text: 'Ghost epic' });
	});
});

describe('pipeline — broken links (FR-018 edge case)', () => {
	it('produces an isBroken entry with null target and no attributes', () => {
		const { entries } = runPipeline(loadFixtureApp(), 'board.md');
		const broken = entries[7];
		expect(broken?.isBroken).toBe(true);
		expect(broken?.targetPath).toBeNull();
		// The link text is kept as the placeholder card's title.
		expect(broken?.displayText).toBe('Missing story');
		expect(broken?.title).toBe('Missing story');
		expect(broken?.attributes).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
	});

	it('places the broken link in the fully unassigned cell (correct grid position)', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const broken = entries[7];
		const cell = model.cells.get(
			cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED),
		);
		expect(cell).toHaveLength(2);
		// S3 (no frontmatter) appears before the broken link in the board.
		expect(cell?.map((e) => e.id)).toEqual([entries[2]?.id, broken?.id]);
	});
});

describe('pipeline — no frontmatter (FR-011)', () => {
	it('treats S3 as fully unassigned at every level', () => {
		const { model, entries } = runPipeline(loadFixtureApp(), 'board.md');
		const s3 = entries[2];
		expect(s3?.isBroken).toBe(false);
		expect(s3?.targetPath).toBe('S3.md');
		expect(s3?.attributes).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
		const cell = model.cells.get(
			cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED),
		);
		expect(cell?.some((e) => e.id === s3?.id)).toBe(true);
	});
});

describe('pipeline — release rows derive from the release notes in body order (FR-006)', () => {
	it('pins Unassigned first when any story lacks a release, then body order', () => {
		const fixture = buildAppFromContents({
			'b.md': [
				'---',
				'usm-board: true',
				'---',
				'',
				'- [[R2]]',
				'- [[R1]]',
				'- [[A]]',
				'- [[B]]',
				'- [[C]]',
			].join('\n'),
			'R2.md': '---\nusm-object: release\ntitle: R2\n---\n',
			'R1.md': '---\nusm-object: release\ntitle: R1\n---\n',
			'A.md': '---\nrelease: "[[R2]]"\n---\n',
			'B.md': '---\nrelease: "[[R1]]"\n---\n',
			'C.md': 'No frontmatter at all.\n',
		});
		const { model } = runPipeline(fixture, 'b.md');
		// Body order: R2, R1. C lacks a release → Unassigned first.
		// Keys are the release notes' targetPaths.
		expect(model.releases.map((r) => r.key)).toEqual([
			UNASSIGNED,
			'R2.md',
			'R1.md',
		]);
	});
});

describe('pipeline — hierarchy drives the structure (FR-004/FR-005)', () => {
	it('renders an epic with a broken chain in the trailing unassigned epic column', () => {
		const fixture = buildAppFromContents({
			'b.md': [
				'---',
				'usm-board: true',
				'---',
				'',
				'- [[Activity]]',
				'- [[Broken epic]]',
				'- [[Healthy task]]',
				'- [[Healthy epic]]',
				'- [[S1]]',
			].join('\n'),
			'Activity.md': '---\nusm-object: activity\ntitle: Activity\n---\n',
			// Missing its task parent ([[Missing task]] does not exist).
			'Broken epic.md': '---\nusm-object: epic\ntitle: Broken epic\ntask: "[[Missing task]]"\n---\n',
			'Healthy task.md': '---\nusm-object: task\ntitle: Healthy task\nactivity: "[[Activity]]"\n---\n',
			'Healthy epic.md': '---\nusm-object: epic\ntitle: Healthy epic\ntask: "[[Healthy task]]"\n---\n',
			'S1.md': '---\nepic: "[[Healthy epic]]"\n---\n',
		});
		const { model } = runPipeline(fixture, 'b.md');
		// The broken-chain epic contributes no own column and cannot host
		// its story; the healthy epic renders as a normal column.
		const allTaskEpicLabels = model.activities.flatMap((a) =>
			a.tasks.flatMap((t) => t.epics.map((e) => e.label)),
		);
		expect(allTaskEpicLabels).toContain('Healthy epic');
		expect(allTaskEpicLabels).toContain('Broken epic'); // trailing unassigned column
		// S1 is keyed by the healthy epic's chain.
		expect(model.activities[0]?.activity.label).toBe('Activity');
	});
});

describe('pipeline — board file is the single source of truth (FR-003)', () => {
	it('excludes stories not linked from the board', () => {
		const fixture = buildAppFromContents({
			'b.md': '---\nusm-board: true\n---\n\n- [[A]]\n',
			'A.md': '---\nrelease: "[[A]]"\n---\n',
			'B.md': '---\nrelease: "[[A]]"\n---\n',
		});
		const { entries, model } = runPipeline(fixture, 'b.md');
		expect(entries).toHaveLength(1);
		expect(entries[0]?.targetPath).toBe('A.md');
		let placed = 0;
		for (const bucket of model.cells.values()) {
			placed += bucket.length;
		}
		expect(placed).toBe(1);
	});
});
