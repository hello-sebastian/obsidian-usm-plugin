/**
 * Unit tests for the 003 grid model (T004).
 *
 * Columns are epic notes in body order (Activity→Task→Epic derived by
 * consecutive grouping along the epic→task→activity chain); rows are
 * release notes in body order, Unassigned first when a story lacks a
 * release; stories render in the cell of their epic chain + release row.
 * Stories with no/broken hierarchy render in the trailing Unassigned
 * epic column; stories with a broken release render in the Unassigned
 * release row (first).
 */
import { describe, it, expect } from 'vitest';
import { buildGridModel } from '../../src/domain/board-model';
import { UNASSIGNED, cellKey } from '../../src/domain/types';
import type {
	HierarchyNoteEntry,
	StoryEntry,
} from '../../src/domain/types';

function makeHierarchy(
	kind: HierarchyNoteEntry['kind'],
	title: string,
	path: string,
	parentPath: string | null = null,
): HierarchyNoteEntry {
	return { kind, targetPath: path, title, key: title.trim().toLowerCase(), parentPath, bodyLineIndex: 0 };
}

function story(id: string, options: {
	title?: string;
	epic?: string;
	task?: string;
	activity?: string;
	release?: string;
	broken?: boolean;
}): StoryEntry {
	const title = options.title ?? id;
	return {
		id,
		targetPath: options.broken ? null : pathFor(id),
		displayText: title,
		title,
		isBroken: options.broken === true,
		bodyLineIndex: 0,
		attributes: {
			epic: options.epic !== undefined ? { text: options.epic, linkPath: pathFor(options.epic) } : null,
			task: options.task !== undefined ? { text: options.task, linkPath: pathFor(options.task) } : null,
			activity: options.activity !== undefined ? { text: options.activity, linkPath: pathFor(options.activity) } : null,
			release: options.release !== undefined ? { text: options.release, linkPath: pathFor(options.release) } : null,
		},
	};
}

// Every fixture lives in the same folder; paths are deterministic.
function pathFor(name: string): string {
	return `notes/${name}.md`;
}

function fixtureTree(): HierarchyNoteEntry[] {
	return [
		makeHierarchy('release', 'v1.0', pathFor('v1.0')),
		makeHierarchy('release', 'v2.0', pathFor('v2.0')),
		makeHierarchy('activity', 'Onboarding', pathFor('Onboarding')),
		makeHierarchy('task', 'Sign up', pathFor('Sign up'), pathFor('Onboarding')),
		makeHierarchy('epic', 'Registration', pathFor('Registration'), pathFor('Sign up')),
		makeHierarchy('epic', 'Login', pathFor('Login'), pathFor('Sign up')),
		makeHierarchy('task', 'Billing', pathFor('Billing'), pathFor('Onboarding')),
		makeHierarchy('epic', 'Invoicing', pathFor('Invoicing'), pathFor('Billing')),
	];
}

describe('buildGridModel — column derivation', () => {
	it('derives columns from epic notes in body order, consecutive-grouped by chain', () => {
		const model = buildGridModel([], fixtureTree());
		expect(model.activities.map((a) => a.activity.label)).toEqual(['Onboarding']);
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual(['Sign up', 'Billing']);
		expect(model.activities[0]?.tasks[0]?.epics.map((e) => e.label)).toEqual(['Registration', 'Login']);
		expect(model.activities[0]?.tasks[1]?.epics.map((e) => e.label)).toEqual(['Invoicing']);
	});

	it('splits a task group when the chain changes', () => {
		const tree = [
			makeHierarchy('activity', 'A', pathFor('A')),
			makeHierarchy('task', 'T1', pathFor('T1'), pathFor('A')),
			makeHierarchy('task', 'T2', pathFor('T2'), pathFor('A')),
			makeHierarchy('epic', 'E1', pathFor('E1'), pathFor('T1')),
			makeHierarchy('epic', 'E2', pathFor('E2'), pathFor('T2')),
			makeHierarchy('epic', 'E3', pathFor('E3'), pathFor('T1')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual(['T1', 'T2', 'T1']);
		expect(model.activities[0]?.tasks[0]?.epics.map((e) => e.label)).toEqual(['E1']);
		expect(model.activities[0]?.tasks[1]?.epics.map((e) => e.label)).toEqual(['E2']);
		expect(model.activities[0]?.tasks[2]?.epics.map((e) => e.label)).toEqual(['E3']);
	});

	it('deduplicates the same epic note listed twice', () => {
		const tree = [
			makeHierarchy('activity', 'A', pathFor('A')),
			makeHierarchy('task', 'T', pathFor('T'), pathFor('A')),
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('T')),
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('T')),
		];
		const model = buildGridModel([], tree);
		// Identity is the targetPath: the same note listed twice stays once.
		expect(model.activities[0]?.tasks[0]?.epics.map((e) => e.key)).toEqual([
			pathFor('E'),
		]);
	});

	it('resolves a broken parent to the Unassigned chain', () => {
		const tree = [
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('MissingTask')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities[0]?.activity.key).toBe(UNASSIGNED);
		expect(model.activities[0]?.tasks[0]?.task.key).toBe(UNASSIGNED);
		expect(model.activities[0]?.tasks[0]?.epics.map((e) => e.label)).toEqual(['E']);
	});
});

describe('buildGridModel — release rows', () => {
	it('renders release notes in body order', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		const releaseKeys = model.releases.map((r) => r.key);
		expect(releaseKeys).toContain(pathFor('v1.0'));
		expect(releaseKeys).toContain(pathFor('v2.0'));
		expect(releaseKeys.indexOf(pathFor('v1.0'))).toBeLessThan(
			releaseKeys.indexOf(pathFor('v2.0')),
		);
	});

	it('puts the Unassigned row first when a story lacks a release', () => {
		const stories = [
			story('S1', { epic: 'Registration', release: 'v1.0' }),
			story('S2', { epic: 'Registration' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.releases[0]?.key).toBe(UNASSIGNED);
		expect(model.unassigned.release).toBe(true);
	});

	it('omits the Unassigned row when every story has a release', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.releases.map((r) => r.key)).not.toContain(UNASSIGNED);
		expect(model.unassigned.release).toBe(false);
	});

	it('deduplicates release notes listed twice', () => {
		const tree = [
			makeHierarchy('release', 'v1.0', pathFor('v1.0')),
			makeHierarchy('release', 'v1.0', pathFor('v1.0')),
		];
		const model = buildGridModel([], tree);
		expect(model.releases.map((r) => r.key)).toEqual([pathFor('v1.0')]);
	});
});

describe('buildGridModel — story placement', () => {
	it('places a story in the cell of its epic chain and release', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(
			pathFor('Onboarding'),
			pathFor('Sign up'),
			pathFor('Registration'),
			pathFor('v1.0'),
		);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('renders duplicates of a story as separate cards in cell order', () => {
		const stories = [
			story('S1a', { epic: 'Registration', release: 'v1.0' }),
			story('S1b', { epic: 'Registration', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(
			pathFor('Onboarding'),
			pathFor('Sign up'),
			pathFor('Registration'),
			pathFor('v1.0'),
		);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1a', 'S1b']);
	});

	it('a broken story lands in the unassigned cell', () => {
		const stories = [story('S1', { broken: true })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, UNASSIGNED);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
		expect(model.unassigned.epic).toBe(true);
		expect(model.unassigned.release).toBe(true);
	});

	it('a story with a missing release lands in the unassigned row', () => {
		const stories = [story('S1', { epic: 'Registration' })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(
			pathFor('Onboarding'),
			pathFor('Sign up'),
			pathFor('Registration'),
			UNASSIGNED,
		);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
		expect(model.unassigned.release).toBe(true);
	});

	it('a story with a broken epic lands in the unassigned column', () => {
		const stories = [story('S1', { epic: 'Ghost Epic', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, pathFor('v1.0'));
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('a stored activity that mismatches the derived chain renders in the unassigned column', () => {
		const stories = [
			story('S1', { epic: 'Registration', activity: 'Billing', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, pathFor('v1.0'));
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
		expect(model.unassigned.activity).toBe(true);
	});

	it('a stored task that mismatches the derived chain renders in the unassigned column', () => {
		const stories = [
			story('S1', { epic: 'Registration', task: 'Billing', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, pathFor('v1.0'));
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('a stored activity matching the derived chain renders in the column', () => {
		const stories = [
			story('S1', { epic: 'Registration', activity: 'Onboarding', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(
			pathFor('Onboarding'),
			pathFor('Sign up'),
			pathFor('Registration'),
			pathFor('v1.0'),
		);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});
});

describe('buildGridModel — entry identity and flags', () => {
	it('carries the note targetPath as the identity key of every level entry', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.activities[0]?.activity).toEqual({
			label: 'Onboarding',
			key: pathFor('Onboarding'),
		});
		expect(model.activities[0]?.tasks[0]?.task).toEqual({
			label: 'Sign up',
			key: pathFor('Sign up'),
		});
		expect(model.activities[0]?.tasks[0]?.epics[0]).toEqual({
			label: 'Registration',
			key: pathFor('Registration'),
		});
		expect(model.releases.map((r) => r.key)).toContain(pathFor('v1.0'));
	});

	it('the unassigned column group appears only when a story lacks hierarchy', () => {
		const withAssigned = buildGridModel(
			[story('S1', { epic: 'Registration', release: 'v1.0' })],
			fixtureTree(),
		);
		expect(withAssigned.activities.map((a) => a.activity.key)).not.toContain(
			UNASSIGNED,
		);

		const withUnassigned = buildGridModel(
			[story('S1', { epic: 'Ghost Epic', release: 'v1.0' })],
			fixtureTree(),
		);
		const last = withUnassigned.activities[withUnassigned.activities.length - 1];
		expect(last?.activity.key).toBe(UNASSIGNED);
		expect(last?.tasks[0]?.task.key).toBe(UNASSIGNED);
		expect(last?.tasks[0]?.epics.map((e) => e.key)).toEqual([UNASSIGNED]);
	});
});

/**
 * Per-note object identity (refinement T021a, data-model E-03/E-06):
 * identity is the note targetPath, display titles are labels only. Two
 * hierarchy notes that share a display title are DISTINCT objects —
 * distinct keys, distinct rows/columns, and every story lands only in
 * the cell of the note its relation points to.
 */
describe('buildGridModel — per-note identity (duplicate titles)', () => {
	it('keeps two epics titled "Untitled" distinct: each story lands ONLY in its own column (#9)', () => {
		const tree = [
			makeHierarchy('activity', 'Onboarding', pathFor('Onboarding')),
			makeHierarchy('task', 'Sign up', pathFor('Sign up'), pathFor('Onboarding')),
			makeHierarchy('epic', 'Untitled', pathFor('Untitled 1'), pathFor('Sign up')),
			makeHierarchy('epic', 'Untitled', pathFor('Untitled 2'), pathFor('Sign up')),
		];
		const stories = [
			story('S1', { epic: 'Untitled 1' }),
			story('S2', { epic: 'Untitled 2' }),
		];
		const model = buildGridModel(stories, tree);
		const epics = model.activities[0]?.tasks[0]?.epics ?? [];
		expect(epics.map((e) => e.key)).toEqual([
			pathFor('Untitled 1'),
			pathFor('Untitled 2'),
		]);
		const cell1 = model.cells.get(
			cellKey(pathFor('Onboarding'), pathFor('Sign up'), pathFor('Untitled 1'), UNASSIGNED),
		);
		const cell2 = model.cells.get(
			cellKey(pathFor('Onboarding'), pathFor('Sign up'), pathFor('Untitled 2'), UNASSIGNED),
		);
		expect(cell1?.map((s) => s.id)).toEqual(['S1']);
		expect(cell2?.map((s) => s.id)).toEqual(['S2']);
	});

	it('renders TWO release rows for two releases titled "Untitled" (#10)', () => {
		const tree = [
			makeHierarchy('release', 'Untitled', pathFor('Untitled 1')),
			makeHierarchy('release', 'Untitled', pathFor('Untitled 2')),
			makeHierarchy('activity', 'A', pathFor('A')),
			makeHierarchy('task', 'T', pathFor('T'), pathFor('A')),
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('T')),
		];
		const stories = [
			story('S1', { epic: 'E', release: 'Untitled 1' }),
			story('S2', { epic: 'E', release: 'Untitled 2' }),
		];
		const model = buildGridModel(stories, tree);
		expect(model.releases.map((r) => r.key)).toEqual([
			pathFor('Untitled 1'),
			pathFor('Untitled 2'),
		]);
		const cell1 = model.cells.get(
			cellKey(pathFor('A'), pathFor('T'), pathFor('E'), pathFor('Untitled 1')),
		);
		const cell2 = model.cells.get(
			cellKey(pathFor('A'), pathFor('T'), pathFor('E'), pathFor('Untitled 2')),
		);
		expect(cell1?.map((s) => s.id)).toEqual(['S1']);
		expect(cell2?.map((s) => s.id)).toEqual(['S2']);
	});

	it('treats titles differing only in case as distinct notes (E-06)', () => {
		const tree = [
			makeHierarchy('activity', 'A', pathFor('A')),
			makeHierarchy('task', 'T', pathFor('T'), pathFor('A')),
			makeHierarchy('epic', 'Login', pathFor('Login'), pathFor('T')),
			makeHierarchy('epic', 'login', pathFor('login'), pathFor('T')),
		];
		const stories = [story('S1', { epic: 'Login' })];
		const model = buildGridModel(stories, tree);
		const epics = model.activities[0]?.tasks[0]?.epics ?? [];
		expect(epics.map((e) => e.key)).toEqual([pathFor('Login'), pathFor('login')]);
		const loginCell = model.cells.get(
			cellKey(pathFor('A'), pathFor('T'), pathFor('Login'), UNASSIGNED),
		);
		const lowercaseCell = model.cells.get(
			cellKey(pathFor('A'), pathFor('T'), pathFor('login'), UNASSIGNED),
		);
		expect(loginCell?.map((s) => s.id)).toEqual(['S1']);
		expect(lowercaseCell ?? []).toHaveLength(0);
	});

	it('keeps tasks/activities with equal titles but different paths distinct', () => {
		const tree = [
			makeHierarchy('activity', 'Auth', pathFor('Auth 1')),
			makeHierarchy('activity', 'Auth', pathFor('Auth 2')),
			makeHierarchy('task', 'Login', pathFor('Login 1'), pathFor('Auth 1')),
			makeHierarchy('task', 'Login', pathFor('Login 2'), pathFor('Auth 2')),
			makeHierarchy('epic', 'E1', pathFor('E1'), pathFor('Login 1')),
			makeHierarchy('epic', 'E2', pathFor('E2'), pathFor('Login 2')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities.map((a) => a.activity.key)).toEqual([
			pathFor('Auth 1'),
			pathFor('Auth 2'),
		]);
		expect(model.activities.map((a) => a.tasks[0]?.task.key)).toEqual([
			pathFor('Login 1'),
			pathFor('Login 2'),
		]);
	});
});

describe('buildGridModel — level presence (T026, FR-055–FR-057)', () => {
	it('reports no level presence for an empty board', () => {
		const model = buildGridModel([], []);
		expect(model.levels).toEqual({ activity: false, task: false, epic: false });
	});

	it('reports presence per level from the resolved hierarchy notes', () => {
		const model = buildGridModel([], fixtureTree());
		expect(model.levels).toEqual({ activity: true, task: true, epic: true });
	});

	it('does not count release notes as level presence', () => {
		const tree = [makeHierarchy('release', 'v1.0', pathFor('v1.0'))];
		const model = buildGridModel([], tree);
		expect(model.levels).toEqual({ activity: false, task: false, epic: false });
	});
});

describe('buildGridModel — empty hierarchy groups (FR-068)', () => {
	it('materializes an activity without epics as an empty group after the epic-derived groups and before Unassigned', () => {
		const tree = [
			...fixtureTree(),
			makeHierarchy('activity', 'Empty Act', pathFor('Empty Act')),
		];
		// A broken story forces the trailing Unassigned group.
		const stories = [story('S1', { broken: true })];
		const model = buildGridModel(stories, tree);
		expect(model.activities.map((a) => a.activity.label)).toEqual([
			'Onboarding',
			'Empty Act',
			UNASSIGNED,
		]);
		expect(model.activities[1]?.tasks).toEqual([]);
	});

	it('nests an empty task under its rendered parent activity', () => {
		const tree = [
			...fixtureTree(),
			makeHierarchy('task', 'Empty Task', pathFor('Empty Task'), pathFor('Onboarding')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual([
			'Sign up',
			'Billing',
			'Empty Task',
		]);
		expect(model.activities[0]?.tasks[2]?.epics).toEqual([]);
	});

	it('nests an empty task under an empty activity', () => {
		const tree = [
			makeHierarchy('activity', 'Empty Act', pathFor('Empty Act')),
			makeHierarchy('task', 'Empty Task', pathFor('Empty Task'), pathFor('Empty Act')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities).toHaveLength(1);
		expect(model.activities[0]?.activity.label).toBe('Empty Act');
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual(['Empty Task']);
		expect(model.activities[0]?.tasks[0]?.epics).toEqual([]);
	});

	it('skips an empty task whose parent activity does not resolve', () => {
		const tree = [
			makeHierarchy('task', 'Orphan Task', pathFor('Orphan Task'), pathFor('MissingActivity')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities).toHaveLength(0);
	});

	it('materializes empty activities in body order', () => {
		const tree = [
			makeHierarchy('activity', 'Second', pathFor('Second')),
			makeHierarchy('activity', 'First', pathFor('First')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities.map((a) => a.activity.label)).toEqual(['Second', 'First']);
	});

	it('leaves a fully covered board unchanged', () => {
		const model = buildGridModel([], fixtureTree());
		expect(model.activities.map((a) => a.activity.label)).toEqual(['Onboarding']);
		expect(model.activities[0]?.tasks.map((t) => t.task.label)).toEqual([
			'Sign up',
			'Billing',
		]);
	});

	it('skips an empty task whose parent resolves to a non-activity note', () => {
		const tree = [
			...fixtureTree(),
			// The parent link points at an EPIC, not an activity: the task
			// has no valid parent group and stays off the board (FR-068).
			makeHierarchy(
				'task',
				'Bad Parent Task',
				pathFor('Bad Parent Task'),
				pathFor('Onboarding flow'),
			),
		];
		const model = buildGridModel([], tree);
		const taskLabels = model.activities.flatMap((a) =>
			a.tasks.map((t) => t.task.label),
		);
		expect(taskLabels).not.toContain('Bad Parent Task');
	});
});
