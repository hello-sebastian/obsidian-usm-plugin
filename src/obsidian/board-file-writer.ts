/**
 * Board-file writer (T006, data-model.md E-01).
 *
 * The single owner of vault mutations for the 003 board-editing feature:
 * - note creation (in the board note's folder, conflict-guarded);
 * - title rename (frontmatter only — the md body is never modified);
 * - note deletion (via the FileManager trash, per Obsidian conventions);
 * - board-body link insert / remove / move (atomic via `vault.process()`).
 *
 * Everything here goes through `vault.process()` / `vault.create()` — no
 * direct disk access, no direct file writes. Board-body mutations stay
 * byte-for-byte preserving non-link lines (the domain board-file module
 * owns the math); frontmatter mutations rewrite only the frontmatter
 * block.
 */
import { App, TFile } from 'obsidian';
import type { HierarchyNoteEntry, StoryEntry } from '../domain/types';
import {
	canonicalRelationField,
	getFrontmatterValue,
	parseWikilink,
} from './story-attributes';
import { yamlScalar } from '../domain/templates';
import {
	insertLinkLine,
	moveLinkLine,
	parseBoardFile,
	parseBoardLinks,
	removeLinkLines,
	serializeBoardFile,
} from '../domain/board-file';

/** Folder path of a vault file (`''` when the file is at the vault root). */
function folderOf(file: TFile): string {
	const index = file.path.lastIndexOf('/');
	return index === -1 ? '' : file.path.slice(0, index);
}

/** Full vault path of `<name>.md` in `folder`. */
function notePath(folder: string, name: string): string {
	return folder.length === 0 ? `${name}.md` : `${folder}/${name}.md`;
}

/** Lined index of the first frontmatter line whose key matches (ci), or -1. */
function findKeyLine(lines: string[], key: string): number {
	const prefix = `${key}:`.toLowerCase();
	for (let i = 0; i < lines.length; i++) {
		const trimmed = (lines[i] ?? '').trim().toLowerCase();
		if (trimmed.startsWith(prefix)) {
			return i;
		}
	}
	return -1;
}

/** True when a line names a valid hierarchy `usm-object` kind (ci). */
function isHierarchyNote(lines: string[]): boolean {
	const idx = findKeyLine(lines, 'usm-object');
	if (idx === -1) {
		return false;
	}
	const value = (lines[idx] ?? '').replace(/^[^:]*:/, '').trim().toLowerCase();
	return (
		value === 'release' || value === 'activity' || value === 'task' || value === 'epic'
	);
}

/**
 * Create a note in the board note's folder (FR-027). Never overwrites an
 * existing file: when a note already exists at the target path, the
 * creation is refused and `null` is returned (callers decide how to
 * report it).
 */
export async function createNote(
	app: App,
	boardFile: TFile,
	name: string,
	content: string,
): Promise<TFile | null> {
	const path = notePath(folderOf(boardFile), name);
	if (app.vault.getAbstractFileByPath(path) !== null) {
		return null;
	}
	return app.vault.create(path, content);
}

/**
 * Rename a note's title in the frontmatter — the md body is never touched
 * (FR-033). Hierarchy notes update the `title` slot; stories update the
 * `story` slot (falling back to `title` when the story carries no
 * `story` line). A missing key is added in the frontmatter; a missing
 * frontmatter block is created with the correct key.
 */
export async function renameTitle(
	app: App,
	file: TFile,
	newTitle: string,
): Promise<void> {
	await app.vault.process(file, (content) => {
		const parts = parseBoardFile(content);
		if (parts.frontmatter === null) {
			const key = 'story';
			const block = `---\n${key}: ${yamlScalar(newTitle)}\n---\n`;
			return `${block}${content}`;
		}
		const frontmatter = parts.frontmatter;
		const isHierarchy = isHierarchyNote(frontmatter);
		let key: string;
		if (isHierarchy) {
			key = 'title';
		} else if (findKeyLine(frontmatter, 'story') !== -1) {
			key = 'story';
		} else if (findKeyLine(frontmatter, 'title') !== -1) {
			key = 'title';
		} else {
			key = 'story';
		}
		const lines = [...frontmatter];
		const replacement = `${key}: ${yamlScalar(newTitle)}`;
		const idx = findKeyLine(lines, key);
		if (idx !== -1) {
			lines[idx] = replacement;
		} else {
			// Insert the new key before the closing fence (last line).
			lines.splice(lines.length - 1, 0, replacement);
		}
		return serializeBoardFile({ frontmatter: lines, body: parts.body });
	});
}

/**
 * Delete a note per Obsidian file-management conventions (FR-041): move to
 * the system trash via the FileManager when available, otherwise fall back
 * to the vault delete primitive.
 */
export async function deleteNote(app: App, file: TFile): Promise<void> {
	const manager = app.fileManager as { trashFile?: (f: TFile) => Promise<void> } | undefined;
	if (manager !== undefined && typeof manager.trashFile === 'function') {
		await manager.trashFile(file);
		return;
	}
	await app.vault.delete(file);
}

/** Frontmatter relation slots a deletion can clear on a child note (T022). */
export type RelationSlot = 'activity' | 'task' | 'epic' | 'release';

/**
 * Line index of the first relation-slot line for `slot` — the key may
 * carry any PL/EN synonym (`epik:` is `epic`, `row:` is `release`, …),
 * matched case-insensitively (FR-012). Returns -1 when absent.
 */
function findSlotLine(lines: string[], slot: RelationSlot): number {
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? '';
		const colon = line.indexOf(':');
		if (colon === -1) {
			continue;
		}
		if (canonicalRelationField(line.slice(0, colon)) === slot) {
			return i;
		}
	}
	return -1;
}

/**
 * Clear one relation slot on a child note (T022 keep-contents): the slot
 * line is removed when present, a note without the slot is returned
 * unchanged. Only the slot line is touched — every other byte of the note
 * survives (FR-042).
 */
export async function clearRelationSlot(
	app: App,
	file: TFile,
	slot: RelationSlot,
): Promise<void> {
	await app.vault.process(file, (content) => {
		const parts = parseBoardFile(content);
		if (parts.frontmatter === null) {
			return content;
		}
		const lines = [...parts.frontmatter];
		const next = setFrontmatterSlot(lines, slot, null);
		if (next.length === lines.length) {
			// Slot absent — nothing to clear; keep the bytes identical.
			return content;
		}
		return serializeBoardFile({ frontmatter: next, body: parts.body });
	});
}

/** Relation slots a duplicate copy can remap (T024). */
const DUPLICATE_RELATION_SLOTS: RelationSlot[] = [
	'activity',
	'task',
	'epic',
	'release',
];

/**
 * Build the content of a duplicate copy (T024): the source note's bytes
 * with the title slot replaced by `newTitle` (the same cascade
 * `renameTitle` uses: `title` for hierarchy notes, `story` falling back
 * to `title` for stories) and every relation slot whose wikilink target
 * is a key of `remap` (old basename → the copy's file name) rewritten to
 * the copy. Slot keys match PL/EN synonyms case-insensitively (FR-012)
 * and keep their own spelling. The body, extra frontmatter and slot
 * positions survive byte-for-byte. A note without a frontmatter block is
 * returned unchanged — its file name carries the title (parser cascade).
 */
export function buildDuplicateContent(
	sourceContent: string,
	newTitle: string,
	remap: ReadonlyMap<string, string>,
): string {
	const parts = parseBoardFile(sourceContent);
	if (parts.frontmatter === null) {
		return sourceContent;
	}
	const lines = [...parts.frontmatter];
	const key = isHierarchyNote(lines)
		? 'title'
		: findKeyLine(lines, 'story') !== -1
			? 'story'
			: findKeyLine(lines, 'title') !== -1
				? 'title'
				: 'story';
	const titleLine = `${key}: ${yamlScalar(newTitle)}`;
	const titleIdx = findKeyLine(lines, key);
	if (titleIdx !== -1) {
		lines[titleIdx] = titleLine;
	} else {
		// Insert the title key before the closing fence (same as
		// setFrontmatterSlot's absent-slot path).
		lines.splice(lines.length - 1, 0, titleLine);
	}
	for (const slot of DUPLICATE_RELATION_SLOTS) {
		const idx = findSlotLine(lines, slot);
		if (idx === -1) {
			continue;
		}
		const line = lines[idx] ?? '';
		const colon = line.indexOf(':');
		if (colon === -1) {
			continue;
		}
		// Raw slot values carry the writer's quotes (`"[[Epic1]]"`), but
		// parseWikilink is anchored — unwrap a matched quote pair first (the
		// same unwrapping the metadata cache applies to frontmatter).
		const raw = line.slice(colon + 1).trim();
		const quoted =
			raw.length >= 2 &&
			((raw.startsWith('"') && raw.endsWith('"')) ||
				(raw.startsWith("'") && raw.endsWith("'")));
		const link = parseWikilink(quoted ? raw.slice(1, -1) : raw);
		if (link === null) {
			continue;
		}
		const replacement = remap.get(link.target);
		if (replacement !== undefined) {
			const alias = link.alias.length > 0 ? `|${link.alias}` : '';
			// The slot keeps the note's own key spelling (`epik:` stays
			// `epik:`) — only the link target changes (FR-012).
			lines[idx] = `${line.slice(0, colon).trim()}: ${yamlScalar(`[[${replacement}${alias}]]`)}`;
		}
	}
	return serializeBoardFile({ frontmatter: lines, body: parts.body });
}

/**
 * Set or remove a frontmatter relation slot in-place (key matching is
 * case-insensitive and synonym-aware — `epik:` is `epic`, FR-012). An
 * absent slot is inserted before the closing fence when `value` is
 * non-null; a slot with a null value is removed. A found slot keeps its
 * own key spelling.
 */
function setFrontmatterSlot(
	lines: string[],
	slot: RelationSlot,
	value: string | null,
): string[] {
	const next = [...lines];
	const idx = findSlotLine(next, slot);
	if (value === null) {
		if (idx === -1) {
			return next;
		}
		next.splice(idx, 1);
		return next;
	}
	if (idx !== -1) {
		const line = next[idx] ?? '';
		const colon = line.indexOf(':');
		const rawKey = colon === -1 ? slot : line.slice(0, colon).trim();
		next[idx] = `${rawKey}: ${yamlScalar(value)}`;
		return next;
	}
	next.splice(next.length - 1, 0, `${slot}: ${yamlScalar(value)}`);
	return next;
}

/**
 * Rewrite the story note's frontmatter with the plan's relation slots.
 * - `epic`/`release` are always set-or-remove (the cell they land in
 *   decides: unassigned cells remove the slot).
 * - Stored `task`/`activity` slots are rewritten only when the note
 *   already carries them — absent slots stay absent (the chain is derived
 *   from the epic, so an absent stored slot is never fabricated).
 * - The `story`/`title` slot is never touched.
 *
 * When the note has no frontmatter and both slots are null, the content is
 * returned unchanged. When surgery empties the frontmatter block, the whole
 * block (fences included) is removed.
 */
function rewriteStoryFrontmatter(content: string, plan: StoryMovePlan): string {
	const parts = parseBoardFile(content);
	if (parts.frontmatter === null) {
		if (plan.epicLink === null && plan.releaseLink === null) {
			return content;
		}
		const lines = ['---'];
		if (plan.epicLink !== null) {
			lines.push(`epic: ${yamlScalar(plan.epicLink)}`);
		}
		if (plan.releaseLink !== null) {
			lines.push(`release: ${yamlScalar(plan.releaseLink)}`);
		}
		lines.push('---');
		// epic/release slots are the only ones written here, so no stored
		// task/activity slot exists without a frontmatter block.
		return serializeBoardFile({ frontmatter: lines, body: parts.body });
	}
	const original = parts.frontmatter;
	// Synonym-aware gates (FR-012): a PL-keyed note carries the slot under
	// its own spelling — a canonical-only lookup would leave it stale.
	const hasTask = findSlotLine(original, 'task') !== -1;
	const hasActivity = findSlotLine(original, 'activity') !== -1;
	let lines = [...original];
	lines = setFrontmatterSlot(lines, 'epic', plan.epicLink);
	lines = setFrontmatterSlot(lines, 'release', plan.releaseLink);
	if (hasTask) {
		lines = setFrontmatterSlot(lines, 'task', plan.taskLink);
	}
	if (hasActivity) {
		lines = setFrontmatterSlot(lines, 'activity', plan.activityLink);
	}
	// Slot lines sit between the two fences — drop the whole block when
	// nothing remains (e.g. epic+release both removed).
	const hasSlots = lines.some(
		(line) => line.trim() !== '---' && line.trim() !== '',
	);
	if (!hasSlots) {
		return serializeBoardFile({ frontmatter: null, body: parts.body });
	}
	return serializeBoardFile({ frontmatter: lines, body: parts.body });
}

/**
 * Plan for a story move (T012): the final position among the target cell's
 * remaining stories (body order) plus the relation slots to write.
 */
export interface StoryMovePlan {
	/** Target-cell entries excluding the dragged story, in body order. */
	remaining: StoryEntry[];
	/** Final position among the remaining entries (0..remaining.length). */
	insertAt: number;
	/** New epic wikilink value (e.g. `[[Registration]]`) or null (remove). */
	epicLink: string | null;
	/** New release wikilink value or null (remove). */
	releaseLink: string | null;
	/** New stored task value or null — written only when a task slot exists. */
	taskLink: string | null;
	/** New stored activity value or null — written only when an activity slot exists. */
	activityLink: string | null;
}

/**
 * Move a story to a new cell/position and rewrite its relation slots
 * (T012). Two atomic `vault.process()` writes (one per file — no
 * cross-file transactions exist):
 *
 * 1. The story note's frontmatter (epic/release slots always set-or-remove;
 *    stored task/activity slots only when present; the `story`/`title` slot
 *    never touched). Failure here aborts before the board body is touched.
 * 2. The board body: the dragged link line is verified (it still resolves to
 *    the entry's path — a mismatch throws and leaves everything untouched),
 *    removed, and reinserted at the target position.
 *
 * The board file's own frontmatter is never rewritten here; the body's
 * non-link lines are preserved byte-for-byte.
 */
export async function moveStoryInBoard(
	app: App,
	boardFile: TFile,
	entry: StoryEntry,
	plan: StoryMovePlan,
): Promise<void> {
	const insertAt = Math.max(0, Math.min(plan.insertAt, plan.remaining.length));
	const targetPath = entry.targetPath;
	if (targetPath === null) {
		throw new Error('Story entry has no target note — refusing to write');
	}
	// Pre-flight: the dragged line must still resolve to the entry — refuse
	// before any file is touched. The in-callback check below is the
	// race-guard after the pre-flight read.
	const preflightContent = await app.vault.read(boardFile);
	const preflightLinks = parseBoardLinks(parseBoardFile(preflightContent).body);
	const preflightLink = preflightLinks.find(
		(l) => l.lineIndex === entry.bodyLineIndex,
	);
	if (preflightLink === undefined) {
		throw new Error('Story line not found in board body — refusing to write');
	}
	const preflightDest = app.metadataCache.getFirstLinkpathDest(
		preflightLink.target,
		boardFile.path,
	);
	if (preflightDest?.path !== targetPath) {
		throw new Error('Story body line mismatch — refusing to write');
	}
	// 1. Story note relations.
	// Structural check only — Obsidian returns TFile instances, but tests
	// pass plain file-like objects.
	const storyFile = app.vault.getAbstractFileByPath(targetPath) as TFile | null;
	if (storyFile === null || typeof storyFile.path !== 'string') {
		throw new Error(`Story note not found: ${targetPath}`);
	}
	const storyContent = await app.vault.read(storyFile);
	const nextStoryContent = rewriteStoryFrontmatter(storyContent, plan);
	if (nextStoryContent !== storyContent) {
		await app.vault.process(storyFile, () => nextStoryContent);
	}

	// 2. Board body.
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		const body = [...parts.body];
		const links = parseBoardLinks(body);
		const draggedLine = entry.bodyLineIndex;
		const draggedLink = links.find((l) => l.lineIndex === draggedLine);
		if (draggedLink === undefined) {
			throw new Error('Story line not found in board body — refusing to write');
		}
		const dest = app.metadataCache.getFirstLinkpathDest(
			draggedLink.target,
			boardFile.path,
		);
		if (dest?.path !== targetPath) {
			throw new Error('Story body line mismatch — refusing to write');
		}
		const rawLine = draggedLink.raw;
		body.splice(draggedLine, 1);

		// Reinsert at the target position.
		let insertion: number;
		if (plan.remaining.length > 0) {
			const last = plan.remaining.length - 1;
			const anchor =
				insertAt < plan.remaining.length
					? plan.remaining[insertAt]!
					: plan.remaining[last]!;
			const anchorLine = anchor.bodyLineIndex;
			const anchorIdx = anchorLine > draggedLine ? anchorLine - 1 : anchorLine;
			insertion = insertAt < plan.remaining.length ? anchorIdx : anchorIdx + 1;
		} else {
			// Empty target cell — append after the last link line in the body.
			const linksAfter = parseBoardLinks(body);
			const lastLink = linksAfter[linksAfter.length - 1];
			insertion =
				lastLink !== undefined ? lastLink.lineIndex + 1 : body.length;
		}
		body.splice(insertion, 0, rawLine);

		return serializeBoardFile({ frontmatter: parts.frontmatter, body });
	});
}

/** Apply a body transform to the board note atomically. */
async function writeBoardBody(
	app: App,
	boardFile: TFile,
	transform: (body: string[]) => string[],
): Promise<void> {
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		return serializeBoardFile({
			frontmatter: parts.frontmatter,
			body: transform(parts.body),
		});
	});
}

/**
 * Insert a link line in the board body (before `beforeLineIndex`).
 * `line` is the exact raw line to insert (e.g. `- [[New story]]`).
 */
export async function addLinkToBoard(
	app: App,
	boardFile: TFile,
	beforeLineIndex: number,
	line: string,
): Promise<void> {
	await writeBoardBody(app, boardFile, (body) =>
		insertLinkLine(body, beforeLineIndex, line),
	);
}

/**
 * One board-body line to remove, with the target the cached parse expected
 * (T022 round 2): the writer re-verifies the line still points at it before
 * mutating — the same convention as {@link moveStoryInBoard}.
 */
export interface BoardLineRemoval {
	/** Body line index recorded by the cached parse. */
	lineIndex: number;
	/** Resolved note path the cached parse resolved the link to. */
	targetPath: string;
}

/**
 * Remove several board-body lines in ONE verified pass (T022 round 2).
 *
 * Every removal carries the target the cached parse expected; the writer
 * re-resolves the current line's link (`parseBoardLinks` + the metadata
 * cache) and mirrors `moveStoryInBoard`'s mismatch convention: a line that
 * now resolves to a DIFFERENT note — or is no longer a link — refuses the
 * whole write. `vault.process` aborts on the throw, so nothing is written
 * and the caller can abort the delete before trashing any note (no
 * wrong-line removal, no half-delete).
 *
 * One deliberate deviation from the move flows: a line whose target
 * resolves to NO file is accepted. It cannot be another existing note's
 * line, and R-06 requires the link of an externally deleted note to be
 * cleaned up when that note is deleted through the board.
 */
export async function removeBoardLinks(
	app: App,
	boardFile: TFile,
	removals: readonly BoardLineRemoval[],
): Promise<void> {
	if (removals.length === 0) {
		return;
	}
	await writeBoardBody(app, boardFile, (body) => {
		const links = parseBoardLinks(body);
		const drop = new Set<number>();
		for (const removal of removals) {
			const link = links.find((l) => l.lineIndex === removal.lineIndex);
			if (link === undefined) {
				throw new Error('Board line not found — refusing to delete');
			}
			const dest = app.metadataCache.getFirstLinkpathDest(
				link.target,
				boardFile.path,
			);
			if (dest !== null && dest.path !== removal.targetPath) {
				throw new Error('Board line mismatch — refusing to delete');
			}
			drop.add(removal.lineIndex);
		}
		return removeLinkLines(body, [...drop]);
	});
}

/**
 * Move the board body line at `fromLineIndex` to the position whose index
 * is `toLineIndex` in the post-removal array.
 */
export async function moveLinkInBoard(
	app: App,
	boardFile: TFile,
	fromLineIndex: number,
	toLineIndex: number,
): Promise<void> {
	await writeBoardBody(app, boardFile, (body) =>
		moveLinkLine(body, fromLineIndex, toLineIndex),
	);
}

/** Plan for an epic move (T013): position, relation updates, children. */
export interface EpicMovePlan {
	/** The epic note being moved (carries `bodyLineIndex`). */
	source: HierarchyNoteEntry;
	/** Path of the task note the epic lands in (must equal the target column's task). */
	targetTaskPath: string;
	/**
	 * Local insertion index among the target task group's remaining epic
	 * lines (0..groupCount). The dragged epic lands relative to its group —
	 * never inside another task's group.
	 */
	insertAt: number;
	/** New stored `task` on the source epic (null = leave untouched). */
	newTaskLink: string | null;
	/** New stored `task` on child stories (null = leave untouched). */
	newChildTaskLink: string | null;
	/** New stored `activity` on child stories (null = leave untouched). */
	newChildActivityLink: string | null;
	/** Child stories whose epic relation points at the source epic. */
	children: StoryEntry[];
}

/** True when two frontmatter line arrays are identical. */
function frontmatterEqual(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((line, i) => line === b[i]);
}

/** Rewrite a story note's stored task/activity slots (T013 children). */
function rewriteChildStoryFrontmatter(
	content: string,
	taskLink: string | null,
	activityLink: string | null,
): string {
	const parts = parseBoardFile(content);
	if (parts.frontmatter === null) {
		return content;
	}
	const original = parts.frontmatter;
	// Synonym-aware gates (FR-012) — see rewriteStoryFrontmatter.
	const hasTask = findSlotLine(original, 'task') !== -1;
	const hasActivity = findSlotLine(original, 'activity') !== -1;
	if (!hasTask && !hasActivity) {
		return content;
	}
	let lines = [...original];
	if (hasTask && taskLink !== null) {
		lines = setFrontmatterSlot(lines, 'task', taskLink);
	}
	if (hasActivity && activityLink !== null) {
		lines = setFrontmatterSlot(lines, 'activity', activityLink);
	}
	if (frontmatterEqual(lines, original)) {
		return content;
	}
	const hasSlots = lines.some(
		(line) => line.trim() !== '---' && line.trim() !== '',
	);
	if (!hasSlots) {
		return serializeBoardFile({ frontmatter: null, body: parts.body });
	}
	return serializeBoardFile({ frontmatter: lines, body: parts.body });
}

/** Rewrite the source epic's stored `task` slot (T013). */
function rewriteEpicFrontmatter(content: string, taskLink: string | null): string {
	if (taskLink === null) {
		return content;
	}
	const parts = parseBoardFile(content);
	if (parts.frontmatter === null) {
		const lines = ['---', `task: ${yamlScalar(taskLink)}`, '---'];
		return serializeBoardFile({ frontmatter: lines, body: parts.body });
	}
	const original = parts.frontmatter;
	const lines = setFrontmatterSlot([...original], 'task', taskLink);
	if (frontmatterEqual(lines, original)) {
		return content;
	}
	return serializeBoardFile({ frontmatter: lines, body: parts.body });
}

/** Classify a body link target as an epic note (`usm-object: epic`). */
function isEpicLink(app: App, target: string, boardFilePath: string): boolean {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return false;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	const raw = getFrontmatterValue(frontmatter ?? {}, 'usm-object');
	return typeof raw === 'string' && raw.trim().toLowerCase() === 'epic';
}

/**
 * Resolve the path of the task note the epic at `target` points at (via
 * its stored `task` slot), or null when the epic is broken/unresolvable.
 */
function epicChainTaskPath(app: App, target: string, boardFilePath: string): string | null {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return null;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	if (frontmatter === null || frontmatter === undefined) {
		return null;
	}
	const raw = getFrontmatterValue(frontmatter, 'usm-object');
	if (typeof raw !== 'string' || raw.trim().toLowerCase() !== 'epic') {
		return null;
	}
	const taskRaw = getFrontmatterValue(frontmatter, 'task');
	if (typeof taskRaw !== 'string') {
		return null;
	}
	const wikilink = parseWikilink(taskRaw);
	if (wikilink === null) {
		return null;
	}
	const taskDest = app.metadataCache.getFirstLinkpathDest(wikilink.target, dest.path);
	return taskDest?.path ?? null;
}

/** True when a body link target resolves to the given note path. */
function isPathLink(
	app: App,
	target: string,
	boardFilePath: string,
	path: string,
): boolean {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	return dest !== null && dest !== undefined && dest.path === path;
}

/**
 * Move an epic note to a new position among the other epic lines and
 * rewrite its — and its child stories' — stored relations (T013). Two
 * atomic `vault.process()` writes per file (no cross-file transactions).
 *
 * 1. The source epic's frontmatter (stored `task` slot, when the epic
 *    crosses parents) and every child story's frontmatter (stored `task`
 *    slot when the epic crosses parents; stored `activity` slot when the
 *    derived activity changes). Failure here aborts before the board is
 *    touched.
 * 2. The board body: the dragged line is verified (it still resolves to
 *    the source note — a mismatch throws and leaves everything untouched),
 *    removed, and reinserted at the target position among the epic lines.
 */
export async function moveEpicInBoard(
	app: App,
	boardFile: TFile,
	plan: EpicMovePlan,
): Promise<void> {
	const source = plan.source;
	if (source.targetPath === null) {
		throw new Error('Epic entry has no target note — refusing to write');
	}
	// Pre-flight: the dragged line must still resolve to the source — refuse
	// before any file is touched. The in-callback check below is the
	// race-guard after the pre-flight read.
	const preflightContent = await app.vault.read(boardFile);
	const preflightLinks = parseBoardLinks(parseBoardFile(preflightContent).body);
	const preflightLink = preflightLinks.find(
		(l) => l.lineIndex === source.bodyLineIndex,
	);
	if (preflightLink === undefined) {
		throw new Error('Epic line not found in board body — refusing to write');
	}
	const preflightDest = app.metadataCache.getFirstLinkpathDest(
		preflightLink.target,
		boardFile.path,
	);
	if (preflightDest?.path !== source.targetPath) {
		throw new Error('Epic body line mismatch — refusing to write');
	}

	// 1. Source epic relations.
	const epicFile = app.vault.getAbstractFileByPath(source.targetPath) as TFile | null;
	if (epicFile === null || typeof epicFile.path !== 'string') {
		throw new Error(`Epic note not found: ${source.targetPath}`);
	}
	const epicContent = await app.vault.read(epicFile);
	const nextEpicContent = rewriteEpicFrontmatter(epicContent, plan.newTaskLink);
	if (nextEpicContent !== epicContent) {
		await app.vault.process(epicFile, () => nextEpicContent);
	}

	// 2. Child story relations.
	for (const child of plan.children) {
		const storyFile = app.vault.getAbstractFileByPath(child.targetPath ?? '') as TFile | null;
		if (storyFile === null || typeof storyFile.path !== 'string') {
			throw new Error(`Child story note not found: ${child.targetPath}`);
		}
		const storyContent = await app.vault.read(storyFile);
		const nextContent = rewriteChildStoryFrontmatter(
			storyContent,
			plan.newChildTaskLink,
			plan.newChildActivityLink,
		);
		if (nextContent !== storyContent) {
			await app.vault.process(storyFile, () => nextContent);
		}
	}

	// 3. Board body.
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		const body = [...parts.body];
		const links = parseBoardLinks(body);
		const draggedLine = source.bodyLineIndex;
		const draggedLink = links.find((l) => l.lineIndex === draggedLine);
		if (draggedLink === undefined) {
			throw new Error('Epic line not found in board body — refusing to write');
		}
		const dest = app.metadataCache.getFirstLinkpathDest(
			draggedLink.target,
			boardFile.path,
		);
		if (dest?.path !== source.targetPath) {
			throw new Error('Epic body line mismatch — refusing to write');
		}

		const rawLine = draggedLink.raw;
		body.splice(draggedLine, 1);

		// Re-parse after the removal: the remaining links carry fresh line indices.
		const remaining = parseBoardLinks(body);
		const groupLinks = remaining.filter(
			(l) => epicChainTaskPath(app, l.target, boardFile.path) === plan.targetTaskPath,
		);

		const insertAt = Math.max(0, Math.min(plan.insertAt, groupLinks.length));
		let insertion: number;
		if (insertAt < groupLinks.length) {
			// Land before the anchor epic line of the group.
			insertion = groupLinks[insertAt]!.lineIndex;
		} else if (groupLinks.length > 0) {
			// Land after the last remaining epic line of the group.
			insertion = groupLinks[groupLinks.length - 1]!.lineIndex + 1;
		} else {
			// The group is empty — land right after the target task's line.
			const taskLine = remaining.find(
				(l) => isPathLink(app, l.target, boardFile.path, plan.targetTaskPath),
			);
			if (taskLine !== undefined) {
				insertion = taskLine.lineIndex + 1;
			} else {
				const lastLink = remaining[remaining.length - 1];
				insertion = lastLink !== undefined ? lastLink.lineIndex + 1 : body.length;
			}
		}
		body.splice(insertion, 0, rawLine);

		return serializeBoardFile({ frontmatter: parts.frontmatter, body });
	});
}

/** Plan for a task move (T014): position, relation updates, children. */
export interface TaskMovePlan {
	/** The task note being moved (carries `bodyLineIndex`). */
	source: HierarchyNoteEntry;
	/** Path of the activity note the task lands under (must equal the target column's activity). */
	targetActivityPath: string;
	/**
	 * Local insertion index among the target activity group's remaining task
	 * lines (0..groupCount). The dragged task lands relative to its group —
	 * never inside another activity's group.
	 */
	insertAt: number;
	/** New stored `activity` on the source task (null = leave untouched). */
	newActivityLink: string | null;
	/** New stored `activity` on child stories (null = leave untouched). */
	newChildActivityLink: string | null;
	/** Child stories whose epic chain resolves to the source task. */
	children: StoryEntry[];
}

/**
 * Resolve the path of the activity note the task at `target` points at
 * (via its stored `activity` slot), or null when the task is broken.
 */
function taskChainActivityPath(
	app: App,
	target: string,
	boardFilePath: string,
): string | null {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return null;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	if (frontmatter === null || frontmatter === undefined) {
		return null;
	}
	const raw = getFrontmatterValue(frontmatter, 'usm-object');
	if (typeof raw !== 'string' || raw.trim().toLowerCase() !== 'task') {
		return null;
	}
	const activityRaw = getFrontmatterValue(frontmatter, 'activity');
	if (typeof activityRaw !== 'string') {
		return null;
	}
	const wikilink = parseWikilink(activityRaw);
	if (wikilink === null) {
		return null;
	}
	const activityDest = app.metadataCache.getFirstLinkpathDest(wikilink.target, dest.path);
	return activityDest?.path ?? null;
}

/** Rewrite the source task's stored `activity` slot (T014). */
function rewriteTaskFrontmatter(
	content: string,
	activityLink: string | null,
): string {
	if (activityLink === null) {
		return content;
	}
	const parts = parseBoardFile(content);
	if (parts.frontmatter === null) {
		const lines = ['---', `activity: ${yamlScalar(activityLink)}`, '---'];
		return serializeBoardFile({ frontmatter: lines, body: parts.body });
	}
	const original = parts.frontmatter;
	const lines = setFrontmatterSlot([...original], 'activity', activityLink);
	if (frontmatterEqual(lines, original)) {
		return content;
	}
	return serializeBoardFile({ frontmatter: lines, body: parts.body });
}

/**
 * Move a task note to a new position among the other task lines (with its
 * child epic lines moving together) and rewrite its — and its child stories' —
 * stored `activity` relations (T014). Two atomic `vault.process()` writes per
 * file (no cross-file transactions).
 *
 * 1. The source task's frontmatter (stored `activity` slot, when the task
 *    crosses parents) and every child story's frontmatter (stored `activity`
 *    slot when the derived activity changes; stored `task` slot untouched).
 *    Failure here aborts before the board is touched.
 * 2. The board body: the dragged task line and its child epic lines are
 *    removed together, recursing the insertion position among the target
 *    activity group's remaining task lines, and reinserted as one block.
 *    The stories' lines are left in place (the chain re-derives their cell).
 */
export async function moveTaskInBoard(
	app: App,
	boardFile: TFile,
	plan: TaskMovePlan,
): Promise<void> {
	const source = plan.source;
	if (source.targetPath === null) {
		throw new Error('Task entry has no target note — refusing to write');
	}
	// Pre-flight: the dragged line must still resolve to the source — refuse
	// before any file is touched. The in-callback check below is the
	// race-guard after the pre-flight read.
	const preflightContent = await app.vault.read(boardFile);
	const preflightLinks = parseBoardLinks(parseBoardFile(preflightContent).body);
	const preflightLink = preflightLinks.find(
		(l) => l.lineIndex === source.bodyLineIndex,
	);
	if (preflightLink === undefined) {
		throw new Error('Task line not found in board body — refusing to write');
	}
	const preflightDest = app.metadataCache.getFirstLinkpathDest(
		preflightLink.target,
		boardFile.path,
	);
	if (preflightDest?.path !== source.targetPath) {
		throw new Error('Task body line mismatch — refusing to write');
	}

	// 1. Source task relations.
	const taskFile = app.vault.getAbstractFileByPath(source.targetPath) as TFile | null;
	if (taskFile === null || typeof taskFile.path !== 'string') {
		throw new Error(`Task note not found: ${source.targetPath}`);
	}
	const taskContent = await app.vault.read(taskFile);
	const nextTaskContent = rewriteTaskFrontmatter(taskContent, plan.newActivityLink);
	if (nextTaskContent !== taskContent) {
		await app.vault.process(taskFile, () => nextTaskContent);
	}

	// 2. Child story relations: stored `activity` set-or-untouched, stored
	//    `task` slot untouched.
	for (const child of plan.children) {
		const storyFile = app.vault.getAbstractFileByPath(child.targetPath ?? '') as TFile | null;
		if (storyFile === null || typeof storyFile.path !== 'string') {
			throw new Error(`Child story note not found: ${child.targetPath}`);
		}
		const storyContent = await app.vault.read(storyFile);
		const nextContent = rewriteChildStoryFrontmatter(
			storyContent,
			null,
			plan.newChildActivityLink,
		);
		if (nextContent !== storyContent) {
			await app.vault.process(storyFile, () => nextContent);
		}
	}

	// 3. Board body: move the task line + its child epic lines as one block.
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		const body = [...parts.body];
		const links = parseBoardLinks(body);
		const draggedLine = source.bodyLineIndex;
		const draggedLink = links.find((l) => l.lineIndex === draggedLine);
		if (draggedLink === undefined) {
			throw new Error('Task line not found in board body — refusing to write');
		}
		const dest = app.metadataCache.getFirstLinkpathDest(
			draggedLink.target,
			boardFile.path,
		);
		if (dest?.path !== source.targetPath) {
			throw new Error('Task body line mismatch — refusing to write');
		}

		// The task's block: its line plus its child epic lines, in body order.
		const blockRaw: string[] = [draggedLink.raw];
		const blockLines = new Set<number>([draggedLine]);
		for (const link of links) {
			if (blockLines.has(link.lineIndex)) {
				continue;
			}
			if (
				epicChainTaskPath(app, link.target, boardFile.path) === source.targetPath
			) {
				blockRaw.push(link.raw);
				blockLines.add(link.lineIndex);
			}
		}

		// Remove the block lines (descending order so line indices stay valid).
		const toRemove = [...blockLines].sort((a, b) => b - a);
		for (const lineIndex of toRemove) {
			body.splice(lineIndex, 1);
		}

		// Re-parse after the removal: the remaining links carry fresh line indices.
		const remaining = parseBoardLinks(body);
		const groupLinks = remaining.filter(
			(l) => taskChainActivityPath(app, l.target, boardFile.path) === plan.targetActivityPath,
		);

		const insertAt = Math.max(0, Math.min(plan.insertAt, groupLinks.length));
		let insertion: number;
		if (insertAt < groupLinks.length) {
			// Land before the anchor task line of the group.
			insertion = groupLinks[insertAt]!.lineIndex;
		} else if (groupLinks.length > 0) {
			// Land after the last remaining task's whole block (its line plus
			// its child epic lines).
			const lastLink = groupLinks[groupLinks.length - 1]!;
			const lastDest = app.metadataCache.getFirstLinkpathDest(
				lastLink.target,
				boardFile.path,
			);
			const lastTaskPath = lastDest?.path ?? null;
			let blockEnd = lastLink.lineIndex;
			if (lastTaskPath !== null) {
				for (const link of remaining) {
					if (
						epicChainTaskPath(app, link.target, boardFile.path) === lastTaskPath
					) {
						blockEnd = Math.max(blockEnd, link.lineIndex);
					}
				}
			}
			insertion = blockEnd + 1;
		} else {
			// The group is empty — land right after the target activity's line.
			const activityLine = remaining.find(
				(l) => isPathLink(app, l.target, boardFile.path, plan.targetActivityPath),
			);
			if (activityLine !== undefined) {
				insertion = activityLine.lineIndex + 1;
			} else {
				const lastLink = remaining[remaining.length - 1];
				insertion = lastLink !== undefined ? lastLink.lineIndex + 1 : body.length;
			}
		}

		// The block is inserted at the anchor line index — re-derive in a
		// second pass so the task line and its epic lines land contiguously.
		body.splice(insertion, 0, ...blockRaw);

		return serializeBoardFile({ frontmatter: parts.frontmatter, body });
	});
}

/** True when a link target resolves to an activity note (`usm-object: activity`). */
function isActivityLink(
	app: App,
	target: string,
	boardFilePath: string,
): boolean {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return false;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	const raw = getFrontmatterValue(frontmatter ?? {}, 'usm-object');
	return typeof raw === 'string' && raw.trim().toLowerCase() === 'activity';
}

/**
 * Resolve the path of the activity note a body link target belongs to:
 * the activity itself, the task's stored activity, or the epic's stored
 * task → activity chain. Returns null when the chain is broken.
 */
function chainActivityPath(
	app: App,
	target: string,
	boardFilePath: string,
): string | null {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return null;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	if (frontmatter === null || frontmatter === undefined) {
		return null;
	}
	const raw = getFrontmatterValue(frontmatter, 'usm-object');
	if (typeof raw !== 'string') {
		return null;
	}
	const kind = raw.trim().toLowerCase();
	if (kind === 'activity') {
		return dest.path;
	}
	if (kind === 'task') {
		const activityRaw = getFrontmatterValue(frontmatter, 'activity');
		const wikilink = typeof activityRaw === 'string' ? parseWikilink(activityRaw) : null;
		if (wikilink === null) {
			return null;
		}
		const activityDest = app.metadataCache.getFirstLinkpathDest(wikilink.target, dest.path);
		return activityDest?.path ?? null;
	}
	if (kind === 'epic') {
		const taskRaw = getFrontmatterValue(frontmatter, 'task');
		const taskLink = typeof taskRaw === 'string' ? parseWikilink(taskRaw) : null;
		if (taskLink === null) {
			return null;
		}
		const taskDest = app.metadataCache.getFirstLinkpathDest(taskLink.target, dest.path);
		if (taskDest === null) {
			return null;
		}
		const taskFrontmatter = app.metadataCache.getFileCache(taskDest)?.frontmatter;
		const activityRaw = getFrontmatterValue(taskFrontmatter ?? {}, 'activity');
		const wikilink = typeof activityRaw === 'string' ? parseWikilink(activityRaw) : null;
		if (wikilink === null) {
			return null;
		}
		const activityDest = app.metadataCache.getFirstLinkpathDest(wikilink.target, taskDest.path);
		return activityDest?.path ?? null;
	}
	return null;
}

/** Plan for an activity move (T015): position only — activities carry no relations. */
export interface ActivityMovePlan {
	/** The activity note being moved (carries `bodyLineIndex`). */
	source: HierarchyNoteEntry;
	/**
	 * Insertion index within the remaining activity lines (0..groupCount).
	 */
	insertAt: number;
}

/**
 * Move an activity note to a new position among the other activity lines
 * (with its descendant task/epic lines moving together) — T015. The
 * activity's child stories are left in place (the chain re-derives their
 * cell); activities carry no relations, so nothing else changes.
 *
 * 1. The board body: the dragged activity line and every remaining line
 *    whose chain resolves to the source activity (its tasks and epics)
 *    are removed together, and reinserted as one block at the target
 *    position. The stories' lines are never touched.
 */
export async function moveActivityInBoard(
	app: App,
	boardFile: TFile,
	plan: ActivityMovePlan,
): Promise<void> {
	const source = plan.source;
	if (source.targetPath === null) {
		throw new Error('Activity entry has no target note — refusing to write');
	}
	// Pre-flight: the dragged line must still resolve to the source — refuse
	// before any file is touched. The in-callback check below is the
	// race-guard after the pre-flight read.
	const preflightContent = await app.vault.read(boardFile);
	const preflightLinks = parseBoardLinks(parseBoardFile(preflightContent).body);
	const preflightLink = preflightLinks.find(
		(l) => l.lineIndex === source.bodyLineIndex,
	);
	if (preflightLink === undefined) {
		throw new Error('Activity line not found in board body — refusing to write');
	}
	const preflightDest = app.metadataCache.getFirstLinkpathDest(
		preflightLink.target,
		boardFile.path,
	);
	if (preflightDest?.path !== source.targetPath) {
		throw new Error('Activity body line mismatch — refusing to write');
	}

	// Board body.
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		const body = [...parts.body];
		const links = parseBoardLinks(body);
		const draggedLine = source.bodyLineIndex;
		const draggedLink = links.find((l) => l.lineIndex === draggedLine);
		if (draggedLink === undefined) {
			throw new Error('Activity line not found in board body — refusing to write');
		}
		const dest = app.metadataCache.getFirstLinkpathDest(
			draggedLink.target,
			boardFile.path,
		);
		if (dest?.path !== source.targetPath) {
			throw new Error('Activity body line mismatch — refusing to write');
		}

		// The activity's block: the dragged line plus every descendant line
		// (its tasks and epics) whose chain resolves to the source activity,
		// in body order. Stories are left in place.
		const blockRaw: string[] = [draggedLink.raw];
		const blockLines = new Set<number>([draggedLine]);
		for (const link of links) {
			if (blockLines.has(link.lineIndex)) {
				continue;
			}
			if (chainActivityPath(app, link.target, boardFile.path) === source.targetPath) {
				blockRaw.push(link.raw);
				blockLines.add(link.lineIndex);
			}
		}

		// Remove the block lines (descending order so line indices stay valid).
		const toRemove = [...blockLines].sort((a, b) => b - a);
		for (const lineIndex of toRemove) {
			body.splice(lineIndex, 1);
		}

		// Re-parse after the removal: the remaining links carry fresh line indices.
		const remaining = parseBoardLinks(body);
		const groupLinks = remaining.filter((l) =>
			isActivityLink(app, l.target, boardFile.path),
		);

		const insertAt = Math.max(0, Math.min(plan.insertAt, groupLinks.length));
		let insertion: number;
		if (insertAt < groupLinks.length) {
			// Land before the anchor activity line.
			insertion = groupLinks[insertAt]!.lineIndex;
		} else if (groupLinks.length > 0) {
			// Land after the last remaining activity's whole block (its line
			// plus its descendant lines).
			const lastLink = groupLinks[groupLinks.length - 1]!;
			const lastDest = app.metadataCache.getFirstLinkpathDest(
				lastLink.target,
				boardFile.path,
			);
			const lastActivityPath = lastDest?.path ?? null;
			let blockEnd = lastLink.lineIndex;
			if (lastActivityPath !== null) {
				for (const link of remaining) {
					if (chainActivityPath(app, link.target, boardFile.path) === lastActivityPath) {
						blockEnd = Math.max(blockEnd, link.lineIndex);
					}
				}
			}
			insertion = blockEnd + 1;
		} else {
			// The group is empty — land at the very end of the body.
			insertion = body.length;
		}

		body.splice(insertion, 0, ...blockRaw);

		return serializeBoardFile({ frontmatter: parts.frontmatter, body });
	});
}

/** True when a link target resolves to a release note (`usm-object: release`). */
function isReleaseLink(
	app: App,
	target: string,
	boardFilePath: string,
): boolean {
	const dest = app.metadataCache.getFirstLinkpathDest(target, boardFilePath);
	if (dest === null) {
		return false;
	}
	const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
	const raw = getFrontmatterValue(frontmatter ?? {}, 'usm-object');
	return typeof raw === 'string' && raw.trim().toLowerCase() === 'release';
}

/** Plan for a release move (T016): position only — releases carry no relations. */
export interface ReleaseMovePlan {
	/** The release note being moved (carries `bodyLineIndex`). */
	source: HierarchyNoteEntry;
	/**
	 * Insertion index within the remaining release lines (0..groupCount).
	 */
	insertAt: number;
}

/**
 * Move a release note to a new position among the other release lines (T016).
 * Releases are top-level (no parent note, no stored relations), so the
 * dragged line is the only line that moves; stories and their lines are
 * never touched — the display row follows the note's body order.
 *
 * 1. The board body: the dragged release line is removed, and the remaining
 *    release-note lines keep their relative order. The dragged line is
 *    reinserted before the anchor release line (or after the last remaining
 *    release line when insertAt is one past the end).
 */
export async function moveReleaseInBoard(
	app: App,
	boardFile: TFile,
	plan: ReleaseMovePlan,
): Promise<void> {
	const source = plan.source;
	if (source.targetPath === null) {
		throw new Error('Release entry has no target note — refusing to write');
	}
	// Pre-flight: the dragged line must still resolve to the source — refuse
	// before any file is touched. The in-callback check below is the
	// race-guard after the pre-flight read.
	const preflightContent = await app.vault.read(boardFile);
	const preflightLinks = parseBoardLinks(parseBoardFile(preflightContent).body);
	const preflightLink = preflightLinks.find(
		(l) => l.lineIndex === source.bodyLineIndex,
	);
	if (preflightLink === undefined) {
		throw new Error('Release line not found in board body — refusing to write');
	}
	const preflightDest = app.metadataCache.getFirstLinkpathDest(
		preflightLink.target,
		boardFile.path,
	);
	if (preflightDest?.path !== source.targetPath) {
		throw new Error('Release body line mismatch — refusing to write');
	}

	// Board body.
	await app.vault.process(boardFile, (content) => {
		const parts = parseBoardFile(content);
		const body = [...parts.body];
		const links = parseBoardLinks(body);
		const draggedLine = source.bodyLineIndex;
		const draggedLink = links.find((l) => l.lineIndex === draggedLine);
		if (draggedLink === undefined) {
			throw new Error('Release line not found in board body — refusing to write');
		}
		const dest = app.metadataCache.getFirstLinkpathDest(
			draggedLink.target,
			boardFile.path,
		);
		if (dest?.path !== source.targetPath) {
			throw new Error('Release body line mismatch — refusing to write');
		}

		// Remove the dragged line (descending order not needed — single line).
		const rawLine = body[draggedLine]!;
		body.splice(draggedLine, 1);

		// Re-parse after removal so the anchor line indices are fresh.
		const remaining = parseBoardLinks(body);
		const releaseLinks = remaining.filter((l) =>
			isReleaseLink(app, l.target, boardFile.path),
		);

		const insertAt = Math.max(0, Math.min(plan.insertAt, releaseLinks.length));
		let insertion: number;
		if (insertAt < releaseLinks.length) {
			// Land before the anchor release line.
			insertion = releaseLinks[insertAt]!.lineIndex;
		} else if (releaseLinks.length > 0) {
			// Land after the last remaining release line.
			insertion = releaseLinks[releaseLinks.length - 1]!.lineIndex + 1;
		} else {
			// The group is empty — land at the very end of the body.
			insertion = body.length;
		}

		body.splice(insertion, 0, rawLine);

		return serializeBoardFile({ frontmatter: parts.frontmatter, body });
	});
}
