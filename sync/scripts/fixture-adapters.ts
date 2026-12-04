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

export interface FixtureAdapter {
	render(container: HTMLElement, fixture: Record<string, unknown>): void;
}

/** Convert a plain-object board fixture into the GridModel shape. */
function buildBoardModel(fixture: Record<string, unknown>): {
	activities: unknown[];
	releases: string[];
	cells: Map<string, unknown[]>;
	headerLinks: Map<string, string>;
	unassigned: { activity: boolean; task: boolean; epic: boolean; release: boolean };
} {
	const cells = new Map<string, unknown[]>();
	const rawCells = (fixture.cells as Record<string, unknown> | undefined) ?? {};
	for (const [key, entries] of Object.entries(rawCells)) {
		cells.set(key, Array.isArray(entries) ? entries : []);
	}
	const headerLinks = new Map<string, string>();
	const rawHeaderLinks = (fixture.headerLinks as Record<string, unknown> | undefined) ?? {};
	for (const [key, path] of Object.entries(rawHeaderLinks)) {
		if (typeof path === 'string') {
			headerLinks.set(key, path);
		}
	}
	const rawUnassigned =
		(fixture.unassigned as Record<string, unknown> | undefined) ?? {};
	return {
		activities: Array.isArray(fixture.activities) ? fixture.activities : [],
		releases: Array.isArray(fixture.releases) ? (fixture.releases as string[]) : [],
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

export const fixtureAdapters: Record<string, FixtureAdapter> = {
	'story-entry': {
		render(container, fixture) {
			// The recorded fixture is trusted; a malformed entry throws and
			// is contained as preview-error by the caller.
			createStoryCard(
				container,
				fixture.entry as any,
				() => {},
			);
		},
	},
	board: {
		render(container, fixture) {
			const model = buildBoardModel(fixture) as any;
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
			renderer.render(model);
		},
	},
};
