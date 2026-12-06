/**
 * Board-file module (T002, data-model.md E-01/E-07).
 *
 * Pure parser/serializer of the board note: the frontmatter block and the
 * flat body — an interleaved, display-order list of wikilinks, one per
 * line — with byte-for-byte preservation of every line that is not a
 * wikilink (headers, free-form text, comments, empty lines). Every write
 * the plugin performs goes through this module so user notes outside the
 * link list are never touched (contracts/board-file-format.md).
 *
 * All operations are pure: they take the raw line array and return a new
 * one. Line indices refer to positions inside the body (or the raw file),
 * never to link-list indices — callers resolve positions via
 * {@link parseBoardLinks}.
 */

/** A wikilink recognized as a body line (optionally with a list marker). */
const LINK_LINE_RE = /^\s*(?:[-*+]\s+)?\[\[([^[\]]+)\]\]\s*$/;

export interface BoardFileParts {
	/**
	 * Raw frontmatter lines including both `---` fences, or `null` when the
	 * file has no frontmatter block. Never rewritten except by callers that
	 * own frontmatter updates (they go through the writer, which rewrites
	 * the whole block via the serializer).
	 */
	frontmatter: string[] | null;
	/** Raw body lines (one element per line; the array may end with an
	 * empty string when the file ends with a newline). */
	body: string[];
}

export interface BoardLink {
	/** Order of appearance in the link list (0-based). */
	index: number;
	/** Position of the line inside the body. */
	lineIndex: number;
	/** The exact raw line, preserved byte-for-byte. */
	raw: string;
	/** Wikilink target with heading/block reference stripped. */
	target: string;
	/** Wikilink alias (trimmed), or `''` when absent. */
	alias: string;
	/** Alias when present, otherwise the target. */
	displayText: string;
}

/** True when the line is exactly an optional list marker plus a wikilink. */
export function isLinkLine(line: string): boolean {
	return LINK_LINE_RE.test(line);
}

/**
 * Split a raw board file into frontmatter and body lines.
 *
 * The frontmatter block is recognized when the first line is exactly
 * `---` and a later line is exactly `---`; everything else is body.
 * Line splitting is exact — a trailing newline yields a final empty
 * element, which {@link serializeBoardFile} re-attaches, so round-trips
 * are byte-for-byte.
 */
export function parseBoardFile(content: string): BoardFileParts {
	const lines = content.split('\n');
	if (lines[0]?.trim() !== '---') {
		return { frontmatter: null, body: lines };
	}
	for (let i = 1; i < lines.length; i++) {
		if (lines[i]?.trim() === '---') {
			return { frontmatter: lines.slice(0, i + 1), body: lines.slice(i + 1) };
		}
	}
	// Unclosed frontmatter fence: treat everything as body (defensive).
	return { frontmatter: null, body: lines };
}

/** Reassemble a board file from its parts, byte-for-byte. */
export function serializeBoardFile(parts: BoardFileParts): string {
	const body = parts.body.join('\n');
	if (parts.frontmatter === null) {
		return body;
	}
	return `${parts.frontmatter.join('\n')}\n${body}`;
}

/** Extract the ordered link entries from a body line array. */
export function parseBoardLinks(body: string[]): BoardLink[] {
	const links: BoardLink[] = [];
	for (let i = 0; i < body.length; i++) {
		const line = body[i] ?? '';
		if (!isLinkLine(line)) {
			continue;
		}
		const inner = LINK_LINE_RE.exec(line)?.[1]?.trim() ?? '';
		const pipeIndex = inner.indexOf('|');
		let target = pipeIndex >= 0 ? inner.slice(0, pipeIndex) : inner;
		const alias = pipeIndex >= 0 ? inner.slice(pipeIndex + 1).trim() : '';
		// Strip heading / block references from the target.
		const hashIndex = target.indexOf('#');
		if (hashIndex >= 0) {
			target = target.slice(0, hashIndex);
		}
		target = target.trim();
		links.push({
			index: links.length,
			lineIndex: i,
			raw: line,
			target,
			alias,
			displayText: alias.length > 0 ? alias : target,
		});
	}
	return links;
}

/** Return the body without the lines at `lineIndices` (single pass). */
export function removeLinkLines(
	body: string[],
	lineIndices: readonly number[],
): string[] {
	const drop = new Set(lineIndices);
	return body.filter((_, i) => !drop.has(i));
}

/**
 * Insert `line` before the line at `beforeLineIndex` (0 prepends to the
 * body). Other lines are untouched.
 */
export function insertLinkLine(
	body: string[],
	beforeLineIndex: number,
	line: string,
): string[] {
	const next = [...body];
	next.splice(beforeLineIndex, 0, line);
	return next;
}

/**
 * Move the line at `fromLineIndex` to the position whose index is
 * `toLineIndex` in the post-removal array. Non-link lines are never
 * reordered — only the link line moves. (Callers computing `toLineIndex`
 * must account for the removal: e.g. moving the link on line 1 before the
 * "# Tail" line (currently line 5) yields index 4 in the post-removal
 * array.)
 */
export function moveLinkLine(
	body: string[],
	fromLineIndex: number,
	toLineIndex: number,
): string[] {
	const next = [...body];
	const [line] = next.splice(fromLineIndex, 1);
	if (line === undefined) {
		return next;
	}
	next.splice(toLineIndex, 0, line);
	return next;
}

/**
 * Remove the lines at the given indices (any order) and return them with
 * their parsed link metadata, plus the remaining body. Non-link lines at
 * the given indices are removed like any other line — callers pass link
 * line indices only.
 */
export function extractLinkBlock(
	body: string[],
	lineIndices: readonly number[],
): { body: string[]; removed: BoardLink[] } {
	const removed = parseBoardLinks(body).filter((link) =>
		lineIndices.includes(link.lineIndex),
	);
	// Remove only line indices that were passed (descending, to keep
	// remaining indices valid).
	const sorted = [...lineIndices].sort((a, b) => b - a);
	const rest = [...body];
	for (const idx of sorted) {
		if (idx >= 0 && idx < rest.length) {
			rest.splice(idx, 1);
		}
	}
	return { body: rest, removed };
}

/** Insert `lines` before the line at `beforeLineIndex` (0 prepends). */
export function insertLinkBlock(
	body: string[],
	beforeLineIndex: number,
	lines: readonly string[],
): string[] {
	const next = [...body];
	next.splice(beforeLineIndex, 0, ...lines);
	return next;
}
