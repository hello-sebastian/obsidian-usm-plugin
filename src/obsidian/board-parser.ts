/**
 * Board file parsing (T005) per contracts/board-file-format.md and
 * data-model.md E-02..E-07.
 *
 * Reads the board note exclusively through `app.metadataCache`
 * (research R-02). The body is an ordered list of wikilinks; every
 * non-wikilink line is ignored (byte-for-byte preserved by the writer,
 * never parsed here — the board-file domain module is the single owner
 * of body mutations). Duplicates are preserved as separate entries in
 * order of appearance (FR-018). Broken links are marked `isBroken: true`
 * and never block the board (FR-018 edge case).
 *
 * Hierarchy note kind is classified by the note's `usm-object` flag —
 * an absent or unrecognized value means the note is a story (spec edge
 * case). The board file's own frontmatter gates rendering
 * (`usm-board` / `usm-view`); `usm-release-order` is removed entirely.
 */
import { App, TFile, type LinkCache } from 'obsidian';
import type {
	BoardConfig,
	BoardLinkEntry,
	HierarchyNoteEntry,
	LinkKind,
	StoryEntry,
	StoryAttributes,
} from '../domain/types';
import { normalizeKey } from '../domain/types';
import {
	resolveHierarchyCascade,
	resolveStoryCascade,
} from '../domain/templates';
import {
	getFrontmatterValue,
	normalizeAttributeValue,
	parseWikilink,
	readStoryAttributes,
} from './story-attributes';

const EMPTY_ATTRIBUTES: StoryAttributes = {
	activity: null,
	task: null,
	epic: null,
	release: null,
};

const HIERARCHY_KINDS = new Set(['release', 'activity', 'task', 'epic']);

export interface ParsedBoard {
	/** Flat E-07 link list — one entry per body line, in order (broken links included). */
	links: BoardLinkEntry[];
	/** Story entries (kind === 'story', broken included), in body order. */
	stories: StoryEntry[];
	/** Hierarchy entries (kind release|activity|task|epic, targetPath always present), in body order. */
	hierarchy: HierarchyNoteEntry[];
}

/**
 * Read the board-level configuration from the board file frontmatter.
 *
 * - `usm-board` (boolean, case-insensitive) gates map rendering (FR-001).
 * - `usm-view` (`map` default / `edit` / `preview`); missing or
 *   unrecognized values fall back to `map` (FR-026, spec edge case).
 * Unknown attributes are ignored — they never cause an error.
 * `usm-release-order` is removed entirely (clean break, E-01).
 */
export function readBoardConfig(app: App, file: TFile): BoardConfig {
	const config: BoardConfig = {
		isBoard: false,
		usmView: 'map',
	};
	const cache = app.metadataCache.getFileCache(file);
	const frontmatter = cache?.frontmatter;
	if (frontmatter === null || frontmatter === undefined) {
		return config;
	}
	for (const [rawKey, rawValue] of Object.entries(frontmatter)) {
		const key = rawKey.trim().toLowerCase();
		if (key === 'usm-board') {
			config.isBoard = rawValue === true || rawValue === 'true';
		} else if (key === 'usm-view') {
			if (typeof rawValue === 'string') {
				const view = rawValue.trim().toLowerCase();
				if (view === 'map' || view === 'edit' || view === 'preview') {
					config.usmView = view;
				}
			}
		}
		// All other attributes are ignored (spec edge case).
	}
	return config;
}

/**
 * Parse the board-level configuration from raw file content (frontmatter
 * only). Used as a fallback when the metadata cache has not indexed the
 * frontmatter yet (first-open race, Bug 1). Mirrors {@link readBoardConfig}
 * but reads the raw text instead of the cache, so it works before the
 * cache is warm.
 */
export function parseBoardConfigFromContent(data: string): BoardConfig {
	const config: BoardConfig = {
		isBoard: false,
		usmView: 'map',
	};
	const fmMatch = data.match(/^---\r?\n([\s\S]*?)\r?\n---/);
	if (fmMatch === null) {
		return config;
	}
	const lines = (fmMatch[1] ?? '').split(/\r?\n/);
	for (const line of lines) {
		const m = line.match(/^\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
		if (m === null) {
			continue;
		}
		const key = (m[1] ?? '').trim().toLowerCase();
		const value = (m[2] ?? '').trim().replace(/^["']|["']$/g, '');
		if (key === 'usm-board') {
			config.isBoard = value.toLowerCase() === 'true';
		} else if (key === 'usm-view') {
			if (value === 'map' || value === 'edit' || value === 'preview') {
				config.usmView = value;
			}
		}
		// All other attributes are ignored (spec edge case).
	}
	return config;
}

/** Classify a body link by the target note's `usm-object` flag. */
function kindOf(frontmatter: Record<string, unknown> | null | undefined): LinkKind {
	if (frontmatter === null || frontmatter === undefined) {
		return 'story';
	}
	const raw = getFrontmatterValue(frontmatter, 'usm-object');
	if (typeof raw !== 'string') {
		return 'story';
	}
	const value = raw.trim().toLowerCase();
	if (HIERARCHY_KINDS.has(value)) {
		return value as LinkKind;
	}
	// Unrecognized/missing flag → treated as a story (validation rule).
	return 'story';
}

/** Display text of a wikilink: the alias when present, otherwise the note name. */
function wikilinkDisplayText(link: LinkCache): string {
	const parsed = parseWikilink(link.original);
	if (parsed !== null) {
		return parsed.alias.length > 0 ? parsed.alias : parsed.target;
	}
	// Fallback: strip heading/block from the resolved destination.
	const hashIndex = link.link.indexOf('#');
	const target = hashIndex >= 0 ? link.link.slice(0, hashIndex) : link.link;
	return target.trim();
}

/** Resolve a wikilink target (`epic.task`, `task.activity`, ...) to a note path. */
function resolveWikilinkPath(
	app: App,
	raw: unknown,
	sourcePath: string,
): string | null {
	if (typeof raw !== 'string') {
		return null;
	}
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return null;
	}
	const wikilink = parseWikilink(trimmed);
	if (wikilink === null) {
		return null;
	}
	const dest = app.metadataCache.getFirstLinkpathDest(wikilink.target, sourcePath);
	return dest === null ? null : dest.path;
}

/** Read the aliases array from a note's frontmatter. */
function aliasesOf(frontmatter: Record<string, unknown> | null | undefined): string[] {
	if (frontmatter === null || frontmatter === undefined) {
		return [];
	}
	const raw = getFrontmatterValue(frontmatter, 'aliases');
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw.filter((a): a is string => typeof a === 'string');
}

/**
 * Parse the ordered body link list of a board file.
 *
 * Uses the metadata cache's `links` reference list (document order),
 * restricted to the body — links inside the frontmatter block are
 * excluded so config values never leak into the story list.
 */
export function parseBoardEntries(app: App, boardFile: TFile): ParsedBoard {
	const cache = app.metadataCache.getFileCache(boardFile);
	const links: BoardLinkEntry[] = [];
	const stories: StoryEntry[] = [];
	const hierarchy: HierarchyNoteEntry[] = [];
	if (cache === null || cache === undefined) {
		return { links, stories, hierarchy };
	}
	const cacheLinks = cache.links ?? [];
	// Frontmatter occupies lines [0 .. frontmatterPosition.end.line];
	// only body links (after that range) are board references.
	const frontmatterEndLine = cache.frontmatterPosition?.end.line ?? -1;

	// Sort by document position to guarantee order of appearance.
	const ordered = [...cacheLinks]
		.filter((link) => link.position.start.line > frontmatterEndLine)
		.sort(
			(a, b) =>
				a.position.start.line - b.position.start.line ||
				a.position.start.col - b.position.start.col,
		);

	ordered.forEach((link, index) => {
		const id = `${boardFile.path}::${index}`;
		const displayText = wikilinkDisplayText(link);
		const dest = app.metadataCache.getFirstLinkpathDest(link.link, boardFile.path);
		// Line index inside the board body — links are filtered to body
		// lines (file line > frontmatterEndLine), so the offset is exact.
		const bodyLineIndex = link.position.start.line - (frontmatterEndLine + 1);

		if (dest === null) {
			// Broken link → placeholder entry (FR-018 edge case). A missing note
			// carries no flag, so it always classifies as a story.
			links.push({
				index,
				kind: 'story',
				targetPath: null,
				displayText,
				isBroken: true,
			});
			stories.push({
				id,
				targetPath: null,
				displayText,
				title: displayText,
				attributes: { ...EMPTY_ATTRIBUTES },
				isBroken: true,
				bodyLineIndex,
			});
			return;
		}

		const noteCache = app.metadataCache.getFileCache(dest);
		const frontmatter = noteCache?.frontmatter;
		const kind = kindOf(frontmatter);

		links.push({
			index,
			kind,
			targetPath: dest.path,
			displayText,
			isBroken: false,
		});

		if (kind === 'story') {
			// Stories carry the story-relations + story/title cascade.
			const attributes = readStoryAttributes(app, dest);
			const title = resolveStoryCascade({
				story: displayTextOf(app, frontmatter, 'story', dest.path),
				title: displayTextOf(app, frontmatter, 'title', dest.path),
				aliases: aliasesOf(frontmatter),
				fileName: dest.basename,
			});
			stories.push({
				id,
				targetPath: dest.path,
				displayText,
				title,
				attributes,
				isBroken: false,
				bodyLineIndex,
			});
			return;
		}

		// Hierarchy note: title cascade (title → first alias → file name),
		// plus the parent relation resolved to a path (epic→task, task→activity).
		const title = resolveHierarchyCascade({
			title: displayTextOf(app, frontmatter, 'title', dest.path),
			aliases: aliasesOf(frontmatter),
			fileName: dest.basename,
		});
		const parentPath =
			kind === 'epic'
				? resolveWikilinkPath(app, getFrontmatterValue(frontmatter ?? {}, 'task'), dest.path)
				: kind === 'task'
					? resolveWikilinkPath(app, getFrontmatterValue(frontmatter ?? {}, 'activity'), dest.path)
					: null;
		hierarchy.push({
			kind,
			targetPath: dest.path,
			title,
			key: normalizeKey(title),
			parentPath,
			bodyLineIndex,
		});
	});

	return { links, stories, hierarchy };
}

/**
 * Resolve a frontmatter text value to display text through the same
 * wikilink/alias handling used for attribute values.
 */
function displayTextOf(
	app: App,
	frontmatter: Record<string, unknown> | null | undefined,
	key: string,
	sourcePath: string,
): string | null {
	if (frontmatter === null || frontmatter === undefined) {
		return null;
	}
	const raw = getFrontmatterValue(frontmatter, key);
	const value = normalizeAttributeValue(app, raw, sourcePath);
	if (value === null) {
		return null;
	}
	return value.text.length > 0 ? value.text : null;
}

