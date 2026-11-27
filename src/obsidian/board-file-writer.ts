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
import {
	insertLinkLine,
	moveLinkLine,
	parseBoardFile,
	removeLinkLine,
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

/**
 * Render a frontmatter scalar: a conservative plain-scalar shape stays
 * unquoted, anything else is double-quoted (so titles with colons,
 * hashes, or surrounding spaces stay valid YAML).
 */
function yamlScalar(value: string): string {
	if (/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(value)) {
		return value;
	}
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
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

/** Remove the board body line at `lineIndex`. */
export async function removeLinkFromBoard(
	app: App,
	boardFile: TFile,
	lineIndex: number,
): Promise<void> {
	await writeBoardBody(app, boardFile, (body) =>
		removeLinkLine(body, lineIndex),
	);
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
