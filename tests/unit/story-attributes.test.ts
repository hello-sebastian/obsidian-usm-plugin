/**
 * Unit tests for story attribute reading (T031, US3).
 *
 * Covers `readStoryAttributes`, `normalizeAttributeValue`, `parseWikilink`
 * and `canonicalRelationField` from `src/obsidian/story-attributes.ts`
 * against the versioned fixtures (T028) and in-memory notes:
 * - PL/EN synonym matching (activity/aktywność, task/zadanie,
 *   epic/epik, release/wydanie/row) — FR-012
 * - case-insensitive field name matching — FR-012
 * - plain-text vs. wikilink value distinction (`{ text, linkPath? }`) — FR-007
 * - missing frontmatter → all attributes `null` — FR-011
 */
import { describe, it, expect } from 'vitest';
import {
	parseWikilink,
	normalizeAttributeValue,
	readStoryAttributes,
	canonicalRelationField,
} from '../../src/obsidian/story-attributes';
import { loadFixtureApp, buildAppFromContents } from '../helpers/fixture-app';

describe('readStoryAttributes — PL/EN synonyms (T031)', () => {
	it('reads English wikilink field names from the S1 fixture (FR-012)', () => {
		const { app, file } = loadFixtureApp();
		expect(readStoryAttributes(app, file('S1.md'))).toEqual({
			activity: null,
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Registration', linkPath: 'Registration.md' },
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
	});

	it('reads Polish field names from the S4 fixture (FR-012)', () => {
		const { app, file } = loadFixtureApp();
		expect(readStoryAttributes(app, file('S4.md'))).toEqual({
			activity: { text: 'Onboarding', linkPath: 'Onboarding.md' },
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Registration', linkPath: 'Registration.md' },
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
	});

	it('maps every synonym to its canonical field (FR-012)', () => {
		const { app, file } = buildAppFromContents({
			's.md': [
				'---',
				'aktywność: A1',
				'zadanie: T1',
				'epik: E1',
				'row: R1',
				'---',
				'body',
			].join('\n'),
		});
		expect(readStoryAttributes(app, file('s.md'))).toEqual({
			activity: { text: 'A1' },
			task: { text: 'T1' },
			epic: { text: 'E1' },
			release: { text: 'R1' },
		});
	});

	it('matches field names case-insensitively (FR-012)', () => {
		const { app, file } = buildAppFromContents({
			's.md': [
				'---',
				'ACTIVITY: A1',
				'Task: T1',
				'EpIc: E1',
				'Release: R1',
				'---',
				'body',
			].join('\n'),
		});
		expect(readStoryAttributes(app, file('s.md'))).toEqual({
			activity: { text: 'A1' },
			task: { text: 'T1' },
			epic: { text: 'E1' },
			release: { text: 'R1' },
		});
	});

	it('canonicalRelationField maps synonyms and ignores unknowns (FR-012)', () => {
		expect(canonicalRelationField('aktywność')).toBe('activity');
		expect(canonicalRelationField('zadanie')).toBe('task');
		expect(canonicalRelationField('epik')).toBe('epic');
		expect(canonicalRelationField('wydanie')).toBe('release');
		expect(canonicalRelationField('row')).toBe('release');
		expect(canonicalRelationField('status')).toBeUndefined();
	});

	it('ignores unknown frontmatter attributes (spec edge case)', () => {
		const { app, file } = buildAppFromContents({
			's.md': [
				'---',
				'activity: A1',
				'status: In Progress',
				'priority: high',
				'---',
				'body',
			].join('\n'),
		});
		expect(readStoryAttributes(app, file('s.md'))).toEqual({
			activity: { text: 'A1' },
			task: null,
			epic: null,
			release: null,
		});
	});

	it('does not leak story/title fields into the grid attributes (FR-009)', () => {
		const { app, file } = buildAppFromContents({
			's.md': [
				'---',
				'story: My story',
				'title: My title',
				'---',
				'body',
			].join('\n'),
		});
		expect(readStoryAttributes(app, file('s.md'))).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
	});
});

describe('readStoryAttributes — value types (T031)', () => {
	it('returns wikilink values with a linkPath when the target exists (FR-007)', () => {
		const { app, file } = buildAppFromContents({
			's.md': '---\nepic: "[[Auth]]"\n---\nbody\n',
			'Auth.md': 'auth note\n',
		});
		expect(readStoryAttributes(app, file('s.md')).epic).toEqual({
			text: 'Auth',
			linkPath: 'Auth.md',
		});
	});

	it('uses the wikilink alias as the display text (FR-007)', () => {
		const { app, file } = buildAppFromContents({
			's.md': '---\nepic: "[[Auth|Authentication epic]]"\n---\nbody\n',
			'Auth.md': 'auth note\n',
		});
		expect(readStoryAttributes(app, file('s.md')).epic).toEqual({
			text: 'Authentication epic',
			linkPath: 'Auth.md',
		});
	});

	it('strips heading references from wikilink value targets (FR-007)', () => {
		const { app, file } = buildAppFromContents({
			's.md': '---\nepic: "[[Auth#Details]]"\n---\nbody\n',
			'Auth.md': 'auth note\n\n## Details\n',
		});
		expect(readStoryAttributes(app, file('s.md')).epic).toEqual({
			text: 'Auth',
			linkPath: 'Auth.md',
		});
	});

	it('degrades a broken wikilink value to an inert label (FR-007)', () => {
		const { app, file } = loadFixtureApp();
		// S6's epic `[[Ghost epic]]` has no matching fixture note.
		const attrs = readStoryAttributes(app, file('S6.md'));
		expect(attrs.epic).toEqual({ text: 'Ghost epic' });
		expect(attrs.epic?.linkPath).toBeUndefined();
	});

	it('coerces non-string scalars to their text form', () => {
		const { app } = buildAppFromContents({
			's.md': 'body\n',
		});
		expect(normalizeAttributeValue(app, 2, 's.md')).toEqual({ text: '2' });
		expect(normalizeAttributeValue(app, true, 's.md')).toEqual({
			text: 'true',
		});
	});

	it('treats empty and non-scalar values as missing', () => {
		const { app } = buildAppFromContents({
			's.md': 'body\n',
		});
		expect(normalizeAttributeValue(app, '', 's.md')).toBeNull();
		expect(normalizeAttributeValue(app, '   ', 's.md')).toBeNull();
		expect(normalizeAttributeValue(app, null, 's.md')).toBeNull();
		expect(normalizeAttributeValue(app, undefined, 's.md')).toBeNull();
	});

	it('treats an empty-string frontmatter value as missing (FR-011)', () => {
		const { app, file } = buildAppFromContents({
			's.md': '---\nactivity: ""\n---\nbody\n',
		});
		expect(readStoryAttributes(app, file('s.md')).activity).toBeNull();
	});
});

describe('readStoryAttributes — missing attributes (T031)', () => {
	it('returns null for a missing epic (S2 fixture) (FR-011)', () => {
		const { app, file } = loadFixtureApp();
		expect(readStoryAttributes(app, file('S2.md'))).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: { text: 'v1.0', linkPath: 'v1.0.md' },
		});
	});

	it('returns null for a missing release (S5 fixture) (FR-011)', () => {
		const { app, file } = loadFixtureApp();
		expect(readStoryAttributes(app, file('S5.md'))).toEqual({
			activity: null,
			task: { text: 'Sign up', linkPath: 'Sign up.md' },
			epic: { text: 'Login', linkPath: 'Login.md' },
			release: null,
		});
	});

	it('returns all-null attributes for a note with no frontmatter (S3 fixture) (FR-011)', () => {
		const { app, file } = loadFixtureApp();
		expect(readStoryAttributes(app, file('S3.md'))).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
	});

	it('returns all-null attributes for a file with no cache entry (FR-011)', () => {
		const { app } = buildAppFromContents({
			's.md': 'body\n',
		});
		const unknown = { path: 'unknown.md', basename: 'unknown' } as never;
		expect(readStoryAttributes(app, unknown)).toEqual({
			activity: null,
			task: null,
			epic: null,
			release: null,
		});
	});
});

describe('parseWikilink (T031)', () => {
	it('parses a bare wikilink', () => {
		expect(parseWikilink('[[Target]]')).toEqual({
			target: 'Target',
			alias: '',
		});
	});

	it('parses a wikilink with an alias', () => {
		expect(parseWikilink('[[Target|Alias]]')).toEqual({
			target: 'Target',
			alias: 'Alias',
		});
	});

	it('parses a wikilink with a heading reference', () => {
		expect(parseWikilink('[[Target#Heading]]')).toEqual({
			target: 'Target',
			alias: '',
		});
	});

	it('parses a wikilink with a heading and an alias', () => {
		expect(parseWikilink('[[Target#Heading|Alias]]')).toEqual({
			target: 'Target',
			alias: 'Alias',
		});
	});

	it('trims surrounding whitespace', () => {
		expect(parseWikilink('  [[Target]]  ')).toEqual({
			target: 'Target',
			alias: '',
		});
	});

	it('rejects plain text', () => {
		expect(parseWikilink('plain text')).toBeNull();
	});

	it('rejects an empty wikilink', () => {
		expect(parseWikilink('[[ ]]')).toBeNull();
	});
});
