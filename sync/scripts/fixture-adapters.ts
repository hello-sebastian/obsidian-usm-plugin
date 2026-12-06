#!/usr/bin/env node
/**
 * `sync/scripts/fixture-adapters.ts` — fixture adapter registry (RC1/RC6).
 *
 * One adapter per fixture `kind` declared in `catalog-preview-map.json`.
 * The adapter owns every piece of per-project knowledge: which module renders
 * the fixture, how the constructor is called, and which callbacks are passed.
 * `catalog-runner.ts` stays project-agnostic — it knows only "render a fixture
 * by kind, extract the sub-tree, sanitize" — and never constructs a project
 * component directly.
 *
 * Inert handlers (`() => {}`) render the buttons/toggles exactly as the real
 * renderer wires them, but never fire — the preview shows what a user sees
 * (e.g. the "+ Add story" button) without any event side effects. Every
 * handler the renderer is given renders in the preview; handlers it is not
 * given are not rendered (the real renderer has the same behavior — a missing
 * callback means the control does not exist).
 */
import { createStoryCard } from '../../src/ui/story-card.ts';
import { BoardRenderer } from '../../src/ui/board-renderer.ts';
import { cellKey, normalizeKey, UNASSIGNED } from '../../src/domain/types';
import type { ColumnGroup, GridModel, LabelledNote, StoryEntry } from '../../src/domain/types';

/** The serialized fixture shape (checked-in JSON — plain objects, no Maps). */
interface SerializedStoryEntry {
	id: string;
	targetPath: string | null;
	displayText: string;
	title: string;
	isBroken: boolean;
	bodyLineIndex: number;
	attributes: {
		activity: { text: string; linkPath?: string } | null;
		task: { text: string; linkPath?: string } | null;
		epic: { text: string; linkPath?: string } | null;
		release: { text: string; linkPath?: string } | null;
	};
}

function serializedToEntry(raw: unknown): StoryEntry {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		throw new Error('story-entry fixture: entry must be an object');
	}
	const r = raw as SerializedStoryEntry;
	if (typeof r.id !== 'string' || typeof r.displayText !== 'string' || typeof r.title !== 'string' || typeof r.isBroken !== 'boolean') {
		throw new Error('story-entry fixture: entry is missing id/displayText/title/isBroken');
	}
	return r;
}

/** Serialized fixture's nested activity group (string labels, no keys). */
interface SerializedActivityGroup {
	activity: string;
	tasks: { task: string; epics: string[] }[];
}

function serializedToModel(fixture: Record<string, unknown>): GridModel {
	// The live model carries note identity inside LabelledNote.key; the
	// checked-in fixtures predate that and declare labels plus a separate
	// headerLinks map. This adapter is the single bridge: it resolves every
	// label through headerLinks (the only label→path source a fixture has)
	// and rebuilds the path-keyed shape the renderer consumes.
	const headerLinks = new Map<string, string>();
	const rawHeaderLinks = (fixture.headerLinks as Record<string, unknown> | undefined) ?? {};
	for (const [key, path] of Object.entries(rawHeaderLinks)) {
		if (typeof path === 'string') {
			headerLinks.set(key, path);
		}
	}
	// Label → LabelledNote. A label without a headerLinks entry gets the
	// UNASSIGNED key: the renderer draws it as an inert plain-text label
	// (no link, no drag) — the same behavior the headerLinks-lookup
	// renderer had before note identity moved into the model.
	const toNote = (level: 'activity' | 'task' | 'epic' | 'release', label: string): LabelledNote => ({
		label,
		key: headerLinks.get(`${level}:${normalizeKey(label)}`) ?? UNASSIGNED,
	});

	// Cells: fixtures key them by normalized labels, the live model by note
	// paths (cellKey). Re-key every component through the same resolution.
	// split() only yields strings and the length guard fixes the count, so
	// the ?? '' fallbacks never fire — they satisfy the strict index type.
	const rawCells = (fixture.cells as Record<string, unknown> | undefined) ?? {};
	const cells = new Map<string, StoryEntry[]>();
	for (const [key, entries] of Object.entries(rawCells)) {
		const parts = key.split('::');
		const resolvedKey = parts.length === 4
			? cellKey(
				toNote('activity', parts[0] ?? '').key,
				toNote('task', parts[1] ?? '').key,
				toNote('epic', parts[2] ?? '').key,
				toNote('release', parts[3] ?? '').key,
			)
			: key;
		cells.set(resolvedKey, Array.isArray(entries) ? entries.map(serializedToEntry) : []);
	}

	// Hierarchy: the fixture stores nested groups with string labels.
	const rawActivities = (Array.isArray(fixture.activities) ? fixture.activities : []) as SerializedActivityGroup[];
	const activities: ColumnGroup[] = rawActivities.map((group) => ({
		activity: toNote('activity', group.activity),
		tasks: (Array.isArray(group.tasks) ? group.tasks : []).map((t) => ({
			task: toNote('task', t.task),
			epics: (Array.isArray(t.epics) ? t.epics : []).map((e) => toNote('epic', e)),
		})),
	}));
	const releases = ((Array.isArray(fixture.releases) ? fixture.releases : []) as string[]).map(
		(r) => toNote('release', r),
	);

	const rawUnassigned = (fixture.unassigned as Record<string, unknown> | undefined) ?? {};
	// Level presence mirrors the live builder (resolved note per level);
	// in a fixture, resolution is expressed through headerLinks. Catalog
	// extractors slice sub-elements (header cells, release sections), so
	// the empty-state button this flag gates never reaches preview markup.
	const levels = {
		activity: activities.some((g) => g.activity.key !== UNASSIGNED),
		task: activities.some((g) => g.tasks.some((t) => t.task.key !== UNASSIGNED)),
		epic: activities.some((g) => g.tasks.some((t) => t.epics.some((e) => e.key !== UNASSIGNED))),
	};

	return {
		activities,
		releases,
		cells,
		unassigned: {
			activity: rawUnassigned.activity === true,
			task: rawUnassigned.task === true,
			epic: rawUnassigned.epic === true,
			release: rawUnassigned.release === true,
		},
		levels,
	};
}

export interface FixtureAdapter {
	render(container: HTMLElement, fixture: Record<string, unknown>): void;
}

export const fixtureAdapters: Record<string, FixtureAdapter> = {
	'story-entry': {
		render(container, fixture) {
			// The recorded fixture is trusted; a malformed entry throws and
			// is contained as preview-error by the caller.
			createStoryCard(
				container,
				serializedToEntry(fixture.entry),
				() => {},
			);
		},
	},
	board: {
		render(container, fixture) {
			const renderer = new BoardRenderer(
				container,
				undefined, // openLink
				undefined, // onStoryDrop
				undefined, // onEpicDrop
				undefined, // onTaskDrop
				undefined, // onActivityDrop
				undefined, // onReleaseDrop
				() => {},  // onAddStory — inert (button renders, never fires)
				() => {},  // onAddHierarchy — inert
				() => {},  // onAddRelease — inert
			);
			renderer.render(serializedToModel(fixture));
		},
	},
};
