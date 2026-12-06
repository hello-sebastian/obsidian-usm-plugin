/**
 * Unit tests for the board-file module (T002, E-01/E-07).
 *
 * Pure body parser/serializer with byte-for-byte preservation of
 * non-link lines and ordered link-list operations (insert/remove/move/
 * reposition). Every operation operates on the raw line array so user
 * notes outside the link list are never touched.
 */
import { describe, it, expect } from 'vitest';
import {
	isLinkLine,
	parseBoardFile,
	serializeBoardFile,
	parseBoardLinks,
	removeLinkLines,
	insertLinkLine,
	moveLinkLine,
	extractLinkBlock,
	insertLinkBlock,
} from '../../src/domain/board-file';

const CONTENT_WITH_FRONTMATTER = `---
usm-board: true
usm-view: map
---

# My Board

- [[Release: v1.0]]

- [[Activity: Onboarding]]
- [[Story: Validate email]]
- [[Story: Create account]]

Some trailing note.
`;

describe('isLinkLine', () => {
	it('matches a bare wikilink line', () => {
		expect(isLinkLine('[[Note name]]')).toBe(true);
	});
	it('matches a list-marker wikilink line', () => {
		expect(isLinkLine('- [[Note name]]')).toBe(true);
		expect(isLinkLine('* [[Note name]]')).toBe(true);
		expect(isLinkLine('+ [[Note name|alias]]')).toBe(true);
	});
	it('matches wikilinks with heading/block references', () => {
		expect(isLinkLine('- [[Note name#heading]]')).toBe(true);
		expect(isLinkLine('- [[Note name#^block]]')).toBe(true);
	});
	it('rejects lines with prose around the wikilink', () => {
		expect(isLinkLine('see [[Note name]]')).toBe(false);
		expect(isLinkLine('- [[Note name]] extra')).toBe(false);
		expect(isLinkLine('- just text')).toBe(false);
		expect(isLinkLine('')).toBe(false);
	});
});

describe('parseBoardFile', () => {
	it('splits frontmatter and body', () => {
		const parts = parseBoardFile(CONTENT_WITH_FRONTMATTER);
		expect(parts.frontmatter).toEqual([
			'---',
			'usm-board: true',
			'usm-view: map',
			'---',
		]);
		expect(parts.body.join('\n')).toContain('# My Board');
		expect(parts.body.join('\n')).toContain('- [[Release: v1.0]]');
	});
	it('treats content without frontmatter as body', () => {
		const parts = parseBoardFile('- [[Note: a]]\n');
		expect(parts.frontmatter).toBeNull();
		expect(parts.body).toEqual(['- [[Note: a]]', '']);
	});
});

describe('serializeBoardFile', () => {
	it('round-trips byte-for-byte with frontmatter', () => {
		const parts = parseBoardFile(CONTENT_WITH_FRONTMATTER);
		expect(serializeBoardFile(parts)).toBe(CONTENT_WITH_FRONTMATTER);
	});
	it('round-trips content without frontmatter', () => {
		const content = '- [[Note: a]]\n- [[Note: b]]\n';
		expect(serializeBoardFile(parseBoardFile(content))).toBe(content);
	});
	it('round-trips content with no trailing newline', () => {
		const content = '- [[Note: a]]';
		expect(serializeBoardFile(parseBoardFile(content))).toBe(content);
	});
});

describe('parseBoardLinks', () => {
	it('extracts links in document order with index and lineIndex', () => {
		const parts = parseBoardFile(CONTENT_WITH_FRONTMATTER);
		const links = parseBoardLinks(parts.body);
		expect(links.map((l) => l.target)).toEqual([
			'Release: v1.0',
			'Activity: Onboarding',
			'Story: Validate email',
			'Story: Create account',
		]);
		expect(links.map((l) => l.index)).toEqual([0, 1, 2, 3]);
		expect(links[0]?.lineIndex).toBe(parts.body.indexOf('- [[Release: v1.0]]'));
	});
	it('strips heading/block references from the target', () => {
		const links = parseBoardLinks(['- [[Note name#heading]]', '- [[Note name#^block]]']);
		expect(links.map((l) => l.target)).toEqual(['Note name', 'Note name']);
	});
	it('uses the alias as displayText when present, otherwise the target', () => {
		const links = parseBoardLinks(['- [[Note name|My Alias]]', '- [[Note name]]']);
		expect(links[0]?.displayText).toBe('My Alias');
		expect(links[1]?.displayText).toBe('Note name');
	});
	it('preserves the raw line of each link', () => {
		const lines = ['- [[Note: a]]', '- [[Note: b|alias]]'];
		const links = parseBoardLinks(lines);
		expect(links[0]?.raw).toBe('- [[Note: a]]');
		expect(links[1]?.raw).toBe('- [[Note: b|alias]]');
	});
	it('ignores non-link lines', () => {
		const links = parseBoardLinks(['# Title', '', 'some text', '- [[Note: a]]']);
		expect(links).toHaveLength(1);
	});
});

describe('link-list operations', () => {
	const body = ['# H', '- [[A]]', '', '- [[B]]', '- [[C]]', '# Tail'];

	it('removeLinkLines removes every given line in one pass', () => {
		const next = removeLinkLines(body, [1, 3]);
		expect(next).toEqual(['# H', '', '- [[C]]', '# Tail']);
	});

	it('insertLinkLine inserts before the given line index', () => {
		const next = insertLinkLine(body, 3, '- [[New]]');
		expect(next).toEqual([
			'# H',
			'- [[A]]',
			'',
			'- [[New]]',
			'- [[B]]',
			'- [[C]]',
			'# Tail',
		]);
	});

	it('insertLinkLine with index 0 prepends to the body', () => {
		const next = insertLinkLine(body, 0, '- [[First]]');
		expect(next[0]).toBe('- [[First]]');
		expect(next[1]).toBe('# H');
	});

	it('moveLinkLine moves a link to a new position', () => {
		// Move the link on line 1 to sit before the "# Tail" line.
		const next = moveLinkLine(body, 1, 4);
		expect(next).toEqual([
			'# H',
			'',
			'- [[B]]',
			'- [[C]]',
			'- [[A]]',
			'# Tail',
		]);
	});

	it('extractLinkBlock removes multiple lines and returns them in original order', () => {
		const { body: rest, removed } = extractLinkBlock(body, [1, 3, 4]);
		expect(rest).toEqual(['# H', '', '# Tail']);
		expect(removed.map((l) => l.target)).toEqual(['A', 'B', 'C']);
	});

	it('insertLinkBlock inserts a block of lines before a position', () => {
		const next = insertLinkBlock(body, 3, ['- [[New1]]', '- [[New2]]']);
		expect(next).toEqual([
			'# H',
			'- [[A]]',
			'',
			'- [[New1]]',
			'- [[New2]]',
			'- [[B]]',
			'- [[C]]',
			'# Tail',
		]);
	});
});
