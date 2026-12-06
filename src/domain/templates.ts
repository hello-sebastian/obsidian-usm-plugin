/**
 * Note templates (T003, data-model.md E-02..E-06).
 *
 * Pure functions that build the plain-Markdown content of a new note —
 * a story, or a hierarchy object (release / activity / task / epic).
 * Content is plain frontmatter + empty body, readable without the plugin.
 *
 * Title cascades (FR-009):
 * - stories: `story` → `title` → first alias → file name;
 * - hierarchy notes: `title` → first alias → file name.
 *
 * The file name is derived from the title (sanitized); the writer never
 * rewrites it once created (contracts/hierarchy-note-format.md).
 */

export type HierarchyObjectType = 'release' | 'activity' | 'task' | 'epic';

/** Fallback file name when the title sanitizes to nothing. */
export const UNTITLED = 'Untitled';

/**
 * Render a frontmatter scalar: always double-quoted (backslashes and
 * quotes escaped) so titles and relations stay a plain string even when
 * they look like numbers, booleans or wikilinks.
 */
export function yamlScalar(value: string): string {
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Sanitize a title into a safe file name: remove characters invalid in
 * file names, collapse surrounding whitespace, strip leading dots.
 * Returns {@link UNTITLED} when nothing usable remains.
 */
export function sanitizeFileName(title: string): string {
	const cleaned = title
		.trim()
		.replace(/[\\/:*?"<>|]/g, '')
		.replace(/^\.+/, '')
		.replace(/\s+/g, ' ')
		.trim();
	return cleaned.length > 0 ? cleaned : UNTITLED;
}

/**
 * Story card title cascade (FR-009): `story` → `title` → first alias →
 * file name. All inputs are trimmed; empty/missing values fall through.
 */
export function resolveStoryCascade(opts: {
	story?: string | null;
	title?: string | null;
	aliases?: readonly string[];
	fileName: string;
}): string {
	const story = opts.story?.trim();
	if (story !== undefined && story.length > 0) {
		return story;
	}
	const title = opts.title?.trim();
	if (title !== undefined && title.length > 0) {
		return title;
	}
	for (const alias of opts.aliases ?? []) {
		const trimmed = alias.trim();
		if (trimmed.length > 0) {
			return trimmed;
		}
	}
	return opts.fileName;
}

/** Hierarchy card title cascade (FR-009): `title` → first alias → file name. */
export function resolveHierarchyCascade(opts: {
	title?: string | null;
	aliases?: readonly string[];
	fileName: string;
}): string {
	const title = opts.title?.trim();
	if (title !== undefined && title.length > 0) {
		return title;
	}
	for (const alias of opts.aliases ?? []) {
		const trimmed = alias.trim();
		if (trimmed.length > 0) {
			return trimmed;
		}
	}
	return opts.fileName;
}

export interface StoryNoteSpec {
	/** Card title — written into the `story` frontmatter slot. */
	title: string;
	/**
	 * Parent context relations — the target notes' link targets (file
	 * basenames), never their display titles: wikilink resolution is
	 * filename/alias-based. Omitted when empty.
	 */
	activity?: string | null;
	task?: string | null;
	epic?: string | null;
	release?: string | null;
}

/**
 * Build the content of a new story note. Only the `story` cascade slot
 * and the relations present in the spec are written; everything else is
 * left empty for the user to fill in.
 */
export function buildStoryNoteContent(spec: StoryNoteSpec): string {
	const lines = ['---', `story: ${yamlScalar(spec.title)}`];
	for (const [key, value] of [
		['activity', spec.activity],
		['task', spec.task],
		['epic', spec.epic],
		['release', spec.release],
	] as const) {
		const trimmed = value?.trim();
		if (trimmed !== undefined && trimmed.length > 0) {
			lines.push(`${key}: ${yamlScalar(`[[${trimmed}]]`)}`);
		}
	}
	lines.push('---', '');
	return lines.join('\n');
}

export interface HierarchyNoteSpec {
	object: HierarchyObjectType;
	/** Card title — written into the `title` frontmatter slot. */
	title: string;
	/**
	 * Parent link target (file basename) — written as the `activity`
	 * relation for a task, the `task` relation for an epic. Never a display
	 * title: wikilink resolution is filename/alias-based. Ignored for
	 * top-level types (release/activity).
	 */
	parent?: string | null;
}

/**
 * Build the content of a new hierarchy note (release/activity/task/epic).
 * The parent relation is written only for task (→ activity) and epic
 * (→ task); releases and activities carry no relations.
 */
export function buildHierarchyNoteContent(spec: HierarchyNoteSpec): string {
	const lines = ['---', `usm-object: ${spec.object}`, `title: ${yamlScalar(spec.title)}`];
	const parent = spec.parent?.trim();
	if (parent !== undefined && parent.length > 0) {
		if (spec.object === 'task') {
			lines.push(`activity: ${yamlScalar(`[[${parent}]]`)}`);
		} else if (spec.object === 'epic') {
			lines.push(`task: ${yamlScalar(`[[${parent}]]`)}`);
		}
	}
	lines.push('---', '');
	return lines.join('\n');
}
