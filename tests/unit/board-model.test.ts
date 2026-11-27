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

const ACTIVITY = [
	makeHierarchy('activity', 'Onboarding', pathFor('Onboarding')),
] as const;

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
		expect(model.activities.map((a) => a.activity)).toEqual(['Onboarding']);
		expect(model.activities[0]?.tasks.map((t) => t.task)).toEqual(['Sign up', 'Billing']);
		expect(model.activities[0]?.tasks[0]?.epics).toEqual(['Registration', 'Login']);
		expect(model.activities[0]?.tasks[1]?.epics).toEqual(['Invoicing']);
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
		expect(model.activities[0]?.tasks.map((t) => t.task)).toEqual(['T1', 'T2', 'T1']);
		expect(model.activities[0]?.tasks[0]?.epics).toEqual(['E1']);
		expect(model.activities[0]?.tasks[1]?.epics).toEqual(['E2']);
		expect(model.activities[0]?.tasks[2]?.epics).toEqual(['E3']);
	});

	it('deduplicates the same epic note listed twice', () => {
		const tree = [
			makeHierarchy('activity', 'A', pathFor('A')),
			makeHierarchy('task', 'T', pathFor('T'), pathFor('A')),
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('T')),
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('T')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities[0]?.tasks[0]?.epics).toEqual(['E']);
	});

	it('resolves a broken parent to the Unassigned chain', () => {
		const tree = [
			makeHierarchy('epic', 'E', pathFor('E'), pathFor('MissingTask')),
		];
		const model = buildGridModel([], tree);
		expect(model.activities[0]?.activity).toBe(UNASSIGNED);
		expect(model.activities[0]?.tasks[0]?.task).toBe(UNASSIGNED);
		expect(model.activities[0]?.tasks[0]?.epics).toEqual(['E']);
	});
});

describe('buildGridModel — release rows', () => {
	it('renders release notes in body order', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.releases).toContain('v1.0');
		expect(model.releases).toContain('v2.0');
		expect(model.releases.indexOf('v1.0')).toBeLessThan(model.releases.indexOf('v2.0'));
	});

	it('puts the Unassigned row first when a story lacks a release', () => {
		const stories = [
			story('S1', { epic: 'Registration', release: 'v1.0' }),
			story('S2', { epic: 'Registration' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.releases[0]).toBe(UNASSIGNED);
		expect(model.unassigned.release).toBe(true);
	});

	it('omits the Unassigned row when every story has a release', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.releases).not.toContain(UNASSIGNED);
		expect(model.unassigned.release).toBe(false);
	});

	it('deduplicates release notes listed twice', () => {
		const tree = [
			makeHierarchy('release', 'v1.0', pathFor('v1.0')),
			makeHierarchy('release', 'v1.0', pathFor('v1.0')),
		];
		const model = buildGridModel([], tree);
		expect(model.releases).toEqual(['v1.0']);
	});
});

describe('buildGridModel — story placement', () => {
	it('places a story in the cell of its epic chain and release', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey('onboarding', 'sign up', 'registration', 'v1.0');
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('renders duplicates of a story as separate cards in cell order', () => {
		const stories = [
			story('S1a', { epic: 'Registration', release: 'v1.0' }),
			story('S1b', { epic: 'Registration', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey('onboarding', 'sign up', 'registration', 'v1.0');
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
		const key = cellKey('onboarding', 'sign up', 'registration', UNASSIGNED);
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
		expect(model.unassigned.release).toBe(true);
	});

	it('a story with a broken epic lands in the unassigned column', () => {
		const stories = [story('S1', { epic: 'Ghost Epic', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0');
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('a stored activity that mismatches the derived chain renders in the unassigned column', () => {
		const stories = [
			story('S1', { epic: 'Registration', activity: 'Billing', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0');
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
		expect(model.unassigned.activity).toBe(true);
	});

	it('a stored task that mismatches the derived chain renders in the unassigned column', () => {
		const stories = [
			story('S1', { epic: 'Registration', task: 'Billing', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey(UNASSIGNED, UNASSIGNED, UNASSIGNED, 'v1.0');
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});

	it('a stored activity matching the derived chain renders in the column', () => {
		const stories = [
			story('S1', { epic: 'Registration', activity: 'Onboarding', release: 'v1.0' }),
		];
		const model = buildGridModel(stories, fixtureTree());
		const key = cellKey('onboarding', 'sign up', 'registration', 'v1.0');
		expect(model.cells.get(key)?.map((s) => s.id)).toEqual(['S1']);
	});
});

describe('buildGridModel — header links and flags', () => {
	it('records header link paths for activity/task/epic/release notes', () => {
		const stories = [story('S1', { epic: 'Registration', release: 'v1.0' })];
		const model = buildGridModel(stories, fixtureTree());
		expect(model.headerLinks.get('activity:onboarding')).toBe(pathFor('Onboarding'));
		expect(model.headerLinks.get('task:sign up')).toBe(pathFor('Sign up'));
		expect(model.headerLinks.get('epic:registration')).toBe(pathFor('Registration'));
		expect(model.headerLinks.get('release:v1.0')).toBe(pathFor('v1.0'));
	});

	it('the unassigned column group appears only when a story lacks hierarchy', () => {
		const withAssigned = buildGridModel(
			[story('S1', { epic: 'Registration', release: 'v1.0' })],
			fixtureTree(),
		);
		expect(withAssigned.activities.map((a) => a.activity)).not.toContain(UNASSIGNED);

		const withUnassigned = buildGridModel(
			[story('S1', { epic: 'Ghost Epic', release: 'v1.0' })],
			fixtureTree(),
		);
		const last = withUnassigned.activities[withUnassigned.activities.length - 1];
		expect(last?.activity).toBe(UNASSIGNED);
		expect(last?.tasks[0]?.task).toBe(UNASSIGNED);
		expect(last?.tasks[0]?.epics).toEqual([UNASSIGNED]);
	});
});
