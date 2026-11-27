/**
 * Grid model building for the 003 hierarchy-note model (T004, data-model.md
 * E-03..E-07).
 *
 * Columns are the **epic notes** in body order (Activity→Task→Epic derived
 * from each epic's chain via epic→task→activity consecutive grouping).
 * Rows are the **release notes** in body order, with the Unassigned row
 * first when any story lacks a release. Stories render in the cell of
 * their epic chain + release row; stories with no/broken hierarchy render
 * in the trailing Unassigned epic column.
 *
 * The model stores labels (note titles, or the UNASSIGNED sentinel) and
 * resolves cells through the hierarchy note store by path — never by
 * display text — so duplicate titles and link aliases cannot misplace a
 * story.
 */
import type {
	ColumnGroup,
	GridModel,
	HierarchyNoteEntry,
	StoryEntry,
	TaskGroup,
} from './types';
import { UNASSIGNED, cellKey, normalizeKey } from './types';

function labelOf(note: HierarchyNoteEntry | null): string {
	return note === null ? UNASSIGNED : note.title;
}

function keyOf(note: HierarchyNoteEntry | null): string {
	return note === null ? UNASSIGNED : note.key;
}

/** Build the chain of one epic note: activity → task → epic (by path). */
function chainOf(
	epic: HierarchyNoteEntry,
	byPath: Map<string, HierarchyNoteEntry>,
): {
	epic: HierarchyNoteEntry;
	task: HierarchyNoteEntry | null;
	activity: HierarchyNoteEntry | null;
} {
	const task =
		epic.parentPath !== null ? (byPath.get(epic.parentPath) ?? null) : null;
	const activity =
		task !== null && task.parentPath !== null
			? (byPath.get(task.parentPath) ?? null)
			: null;
	return { epic, task, activity };
}

/** True when the epic's full chain resolves to a healthy activity. */
function chainHealthy(chain: ReturnType<typeof chainOf>): boolean {
	return chain.task !== null && chain.activity !== null;
}

/**
 * Build the {@link GridModel} from the parsed board.
 *
 * @param stories   Story entries in body order (all occurrences).
 * @param hierarchy Resolved hierarchy notes in body order (with `parentPath`
 *                  resolved by the parser).
 */
export function buildGridModel(
	stories: readonly StoryEntry[],
	hierarchy: readonly HierarchyNoteEntry[],
): GridModel {
	const byPath = new Map<string, HierarchyNoteEntry>();
	for (const note of hierarchy) {
		byPath.set(note.targetPath, note);
	}

	const headerLinks = new Map<string, string>();
	const seen = new Set<string>();
	const epicNotes: HierarchyNoteEntry[] = [];
	const releaseNotes: HierarchyNoteEntry[] = [];
	for (const note of hierarchy) {
		if (seen.has(note.targetPath)) {
			continue;
		}
		seen.add(note.targetPath);
		headerLinks.set(`${note.kind}:${note.key}`, note.targetPath);
		if (note.kind === 'epic') {
			epicNotes.push(note);
		} else if (note.kind === 'release') {
			releaseNotes.push(note);
		}
	}

	// --- Release rows ---
	const releaseByPath = new Map<string, HierarchyNoteEntry>();
	for (const note of releaseNotes) {
		releaseByPath.set(note.targetPath, note);
	}
	const releaseRowLabel = (story: StoryEntry): string | null => {
		const linkPath = story.attributes.release?.linkPath;
		if (linkPath === null || linkPath === undefined) {
			return null;
		}
		const note = releaseByPath.get(linkPath);
		return note === undefined ? null : note.title;
	};
	const anyUnassignedRelease = stories.some((s) => releaseRowLabel(s) === null);
	const releases: string[] = [];
	if (anyUnassignedRelease) {
		releases.push(UNASSIGNED);
	}
	for (const note of releaseNotes) {
		if (!releases.includes(note.title)) {
			releases.push(note.title);
		}
	}

	// --- Column groups: epic notes in body order, consecutive-grouped ---
	// A broken-chain epic (missing task/activity parent) is not placed in its
	// own column — it joins the trailing Unassigned epic column.
	const activities: ColumnGroup[] = [];
	const unassignedEpicLabels: string[] = [];
	let currentActivityKey: string | null = null;
	let currentTaskKey: string | null = null;

	for (const epic of epicNotes) {
		const chain = chainOf(epic, byPath);
		if (!chainHealthy(chain)) {
			if (!unassignedEpicLabels.includes(epic.title)) {
				unassignedEpicLabels.push(epic.title);
			}
			continue;
		}

		const activityKey = keyOf(chain.activity);
		const taskKey = keyOf(chain.task);

		const lastActivity = activities[activities.length - 1];
		const lastTask = lastActivity?.tasks[lastActivity.tasks.length - 1];

		if (
			lastActivity !== undefined &&
			currentActivityKey === activityKey &&
			currentTaskKey === taskKey &&
			lastTask !== undefined
		) {
			lastTask.epics.push(chain.epic.title);
		} else {
			const newTask: TaskGroup = { task: labelOf(chain.task), epics: [chain.epic.title] };
			if (lastActivity !== undefined && currentActivityKey === activityKey) {
				lastActivity.tasks.push(newTask);
			} else {
				activities.push({ activity: labelOf(chain.activity), tasks: [newTask] });
			}
		}
		currentActivityKey = activityKey;
		currentTaskKey = taskKey;
	}

	// --- Cells ---
	const cells = new Map<string, StoryEntry[]>();
	const unassigned = {
		activity: false,
		task: false,
		epic: false,
		release: false,
	};
	let hasGhostEpicCell = false;

	for (const story of stories) {
		const epicLinkPath = story.attributes.epic?.linkPath;
		const epic =
			epicLinkPath !== null && epicLinkPath !== undefined
				? (byPath.get(epicLinkPath) ?? null)
				: null;

		const chain = epic !== null ? chainOf(epic, byPath) : null;
		const chainBroken = chain === null || !chainHealthy(chain);

		// Stored activity/task wikilinks must match the derived chain.
		let mismatch = false;
		if (!chainBroken) {
			const storedActivity = story.attributes.activity?.linkPath;
			if (
				storedActivity !== null &&
				storedActivity !== undefined &&
				storedActivity !== chain.activity?.targetPath
			) {
				mismatch = true;
			}
			const storedTask = story.attributes.task?.linkPath;
			if (
				storedTask !== null &&
				storedTask !== undefined &&
				storedTask !== chain.task?.targetPath
			) {
				mismatch = true;
			}
		}

		let activityKey = UNASSIGNED;
		let taskKey = UNASSIGNED;
		let epicKey = UNASSIGNED;

		if (!chainBroken && !mismatch) {
			activityKey = keyOf(chain.activity);
			taskKey = keyOf(chain.task);
			epicKey = chain.epic.key;
		} else if (!chainBroken) {
			// Chain healthy but stored relations mismatch: the story renders in the
			// fully-Unassigned epic column.
			epicKey = UNASSIGNED;
		} else if (epic !== null) {
			// The epic note resolves but its own chain is broken: the epic renders
			// in the trailing Unassigned epic column, keyed by its own key so the
			// column exists.
			epicKey = epic.key;
		}

		const releaseLabel = releaseRowLabel(story);
		const releaseKey = releaseLabel === null ? UNASSIGNED : normalizeKey(releaseLabel);

		const key = cellKey(activityKey, taskKey, epicKey, releaseKey);
		const bucket = cells.get(key);
		if (bucket === undefined) {
			cells.set(key, [story]);
		} else {
			bucket.push(story);
		}

		if (activityKey === UNASSIGNED) {
			unassigned.activity = true;
		}
		if (taskKey === UNASSIGNED) {
			unassigned.task = true;
		}
		if (epicKey === UNASSIGNED) {
			unassigned.epic = true;
			hasGhostEpicCell = true;
		}
		if (releaseKey === UNASSIGNED) {
			unassigned.release = true;
		}
	}

	// --- Trailing Unassigned epic column ---
	if (unassignedEpicLabels.length > 0 || hasGhostEpicCell) {
		const unassignedEpics = [...unassignedEpicLabels];
		if (hasGhostEpicCell && !unassignedEpics.includes(UNASSIGNED)) {
			unassignedEpics.push(UNASSIGNED);
		}
		activities.push({
			activity: UNASSIGNED,
			tasks: [{ task: UNASSIGNED, epics: unassignedEpics }],
		});
	}

	return {
		activities,
		releases,
		cells,
		headerLinks,
		unassigned,
	};
}
