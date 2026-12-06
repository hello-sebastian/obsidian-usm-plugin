/**
 * Grid model building for the 003 hierarchy-note model (T004, data-model.md
 * E-03..E-07).
 *
 * Columns are the **epic notes** in body order (Activity→Task→Epic derived
 * from each epic's chain via epic→task→activity consecutive grouping).
 * Activity/task notes without epic descendants materialize as empty header
 * groups (FR-068) so every hierarchy note stays visible after its last
 * child leaves and right after it is added.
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
	LabelledNote,
	StoryEntry,
	TaskGroup,
} from './types';
import { UNASSIGNED, cellKey } from './types';

function labelOf(note: HierarchyNoteEntry | null): string {
	return note === null ? UNASSIGNED : note.title;
}

/** Note identity key: the resolved targetPath (null → UNASSIGNED). */
function keyOf(note: HierarchyNoteEntry | null): string {
	return note === null ? UNASSIGNED : note.targetPath;
}

/** Label + identity key of a note (null → the UNASSIGNED sentinel). */
function entryOf(note: HierarchyNoteEntry | null): LabelledNote {
	return { label: labelOf(note), key: keyOf(note) };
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

	const seen = new Set<string>();
	const epicNotes: HierarchyNoteEntry[] = [];
	const releaseNotes: HierarchyNoteEntry[] = [];
	const activityNotes: HierarchyNoteEntry[] = [];
	const taskNotes: HierarchyNoteEntry[] = [];
	// Level presence for the empty-state buttons (T026, FR-055–FR-057):
	// one resolved note per level is enough; releases are not a level.
	const levels = { activity: false, task: false, epic: false };
	for (const note of hierarchy) {
		if (seen.has(note.targetPath)) {
			continue;
		}
		seen.add(note.targetPath);
		if (note.kind === 'epic') {
			epicNotes.push(note);
			levels.epic = true;
		} else if (note.kind === 'release') {
			releaseNotes.push(note);
		} else if (note.kind === 'activity') {
			levels.activity = true;
			activityNotes.push(note);
		} else if (note.kind === 'task') {
			levels.task = true;
			taskNotes.push(note);
		}
	}

	// --- Release rows ---
	const releaseByPath = new Map<string, HierarchyNoteEntry>();
	for (const note of releaseNotes) {
		releaseByPath.set(note.targetPath, note);
	}
	/** The release row key of a story: the release note's targetPath, or
	 *  null when the story has no release / it does not resolve. */
	const releaseRowKey = (story: StoryEntry): string | null => {
		const linkPath = story.attributes.release?.linkPath;
		if (linkPath === null || linkPath === undefined) {
			return null;
		}
		const note = releaseByPath.get(linkPath);
		return note === undefined ? null : note.targetPath;
	};
	const anyUnassignedRelease = stories.some((s) => releaseRowKey(s) === null);
	const releases: LabelledNote[] = [];
	if (anyUnassignedRelease) {
		releases.push({ label: UNASSIGNED, key: UNASSIGNED });
	}
	// One row per release note in body order — no title dedup: two notes
	// sharing a display title are distinct rows (identity is the path).
	for (const note of releaseNotes) {
		releases.push({ label: note.title, key: note.targetPath });
	}

	// --- Column groups: epic notes in body order, consecutive-grouped ---
	// A broken-chain epic (missing task/activity parent) is not placed in its
	// own column — it joins the trailing Unassigned epic column.
	const activities: ColumnGroup[] = [];
	const unassignedEpicLabels: LabelledNote[] = [];
	// Activity/task paths covered by at least one healthy epic chain: those
	// notes render through a real column and never need an empty group
	// (FR-068).
	const coveredActivities = new Set<string>();
	const coveredTasks = new Set<string>();
	let currentActivityKey: string | null = null;
	let currentTaskKey: string | null = null;

	for (const epic of epicNotes) {
		const chain = chainOf(epic, byPath);
		if (!chainHealthy(chain)) {
			if (!unassignedEpicLabels.some((l) => l.key === epic.targetPath)) {
				unassignedEpicLabels.push({
					label: epic.title,
					key: epic.targetPath,
				});
			}
			continue;
		}

		const activityKey = keyOf(chain.activity);
		const taskKey = keyOf(chain.task);
		coveredActivities.add(activityKey);
		coveredTasks.add(taskKey);

		const lastActivity = activities[activities.length - 1];
		const lastTask = lastActivity?.tasks[lastActivity.tasks.length - 1];

		if (
			lastActivity !== undefined &&
			currentActivityKey === activityKey &&
			currentTaskKey === taskKey &&
			lastTask !== undefined
		) {
			lastTask.epics.push({
				label: chain.epic.title,
				key: chain.epic.targetPath,
			});
		} else {
			const newTask: TaskGroup = {
				task: entryOf(chain.task),
				epics: [{ label: chain.epic.title, key: chain.epic.targetPath }],
			};
			if (lastActivity !== undefined && currentActivityKey === activityKey) {
				lastActivity.tasks.push(newTask);
			} else {
				activities.push({
					activity: entryOf(chain.activity),
					tasks: [newTask],
				});
			}
		}
		currentActivityKey = activityKey;
		currentTaskKey = taskKey;
	}

	// --- Empty hierarchy groups (FR-068) ---
	// An activity/task note without epic descendants has no epic chain and
	// therefore no column of its own: materialize it as an empty group so it
	// stays visible right after it is added and after its last epic leaves.
	// Empty groups follow the epic-derived groups and precede the trailing
	// Unassigned group (pushed after the cells below). An empty task nests
	// under its parent activity's group (epic-derived or freshly added); a
	// task whose parent does not resolve has no position on the board — the
	// broken-chain rule applies.
	const groupByActivityPath = new Map<string, ColumnGroup>();
	for (const group of activities) {
		groupByActivityPath.set(group.activity.key, group);
	}
	for (const note of activityNotes) {
		if (coveredActivities.has(note.targetPath)) {
			continue;
		}
		const group: ColumnGroup = { activity: entryOf(note), tasks: [] };
		activities.push(group);
		groupByActivityPath.set(note.targetPath, group);
	}
	for (const note of taskNotes) {
		if (coveredTasks.has(note.targetPath)) {
			continue;
		}
		const parent =
			note.parentPath !== null ? (byPath.get(note.parentPath) ?? null) : null;
		if (parent === null || parent.kind !== 'activity') {
			continue;
		}
		const group = groupByActivityPath.get(parent.targetPath);
		if (group === undefined) {
			continue;
		}
		group.tasks.push({ task: entryOf(note), epics: [] });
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
			epicKey = chain.epic.targetPath;
		} else if (!chainBroken) {
			// Chain healthy but stored relations mismatch: the story renders in the
			// fully-Unassigned epic column.
			epicKey = UNASSIGNED;
		} else if (epic !== null) {
			// The epic note resolves but its own chain is broken: the epic renders
			// in the trailing Unassigned epic column, keyed by its own path so the
			// column exists.
			epicKey = epic.targetPath;
		}

		const releaseKey = releaseRowKey(story) ?? UNASSIGNED;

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
		if (hasGhostEpicCell && !unassignedEpics.some((l) => l.key === UNASSIGNED)) {
			unassignedEpics.push({ label: UNASSIGNED, key: UNASSIGNED });
		}
		activities.push({
			activity: { label: UNASSIGNED, key: UNASSIGNED },
			tasks: [{ task: { label: UNASSIGNED, key: UNASSIGNED }, epics: unassignedEpics }],
		});
	}

	return {
		activities,
		releases,
		cells,
		unassigned,
		levels,
	};
}
