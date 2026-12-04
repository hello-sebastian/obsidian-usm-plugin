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
import type { GridModel, StoryEntry } from '../../src/domain/types';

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

function serializedToModel(fixture: Record<string, unknown>): GridModel {
	const rawCells = (fixture.cells as Record<string, unknown> | undefined) ?? {};
	const cells = new Map<string, StoryEntry[]>();
	for (const [key, entries] of Object.entries(rawCells)) {
		cells.set(key, Array.isArray(entries) ? entries.map(serializedToEntry) : []);
	}
	const headerLinks = new Map<string, string>();
	const rawHeaderLinks = (fixture.headerLinks as Record<string, unknown> | undefined) ?? {};
	for (const [key, path] of Object.entries(rawHeaderLinks)) {
		if (typeof path === 'string') {
			headerLinks.set(key, path);
		}
	}
	const rawUnassigned = (fixture.unassigned as Record<string, unknown> | undefined) ?? {};
	return {
		activities: (Array.isArray(fixture.activities) ? fixture.activities : []) as GridModel['activities'],
		releases: (Array.isArray(fixture.releases) ? fixture.releases : []) as string[],
		cells,
		headerLinks,
		unassigned: {
			activity: rawUnassigned.activity === true,
			task: rawUnassigned.task === true,
			epic: rawUnassigned.epic === true,
			release: rawUnassigned.release === true,
		},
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
