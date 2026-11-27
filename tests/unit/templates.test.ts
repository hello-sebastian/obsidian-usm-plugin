/**
 * Unit tests for note templates (T003, data-model.md E-02..E-06).
 *
 * Note content for story/release/activity/task/epic notes plus the
 * title-cascade helpers: note content is plain Markdown whose
 * frontmatter carries the usm-object flag, the cascade slot and the
 * wikilink relations.
 */
import { describe, it, expect } from 'vitest';
import {
	sanitizeFileName,
	buildStoryNoteContent,
	buildHierarchyNoteContent,
	resolveStoryCascade,
	resolveHierarchyCascade,
} from '../../src/domain/templates';

describe('sanitizeFileName', () => {
	it('removes file-name-invalid characters', () => {
		expect(sanitizeFileName('Validate email: v2')).toBe('Validate email v2');
		expect(sanitizeFileName('a/b\\c*d?e"f<g>h|i')).toBe('abcdefghi');
	});
	it('trims and collapses whitespace', () => {
		expect(sanitizeFileName('  Validate   email  ')).toBe('Validate email');
	});
	it('falls back to Untitled for empty input', () => {
		expect(sanitizeFileName('')).toBe('Untitled');
		expect(sanitizeFileName('   ')).toBe('Untitled');
		expect(sanitizeFileName('???')).toBe('Untitled');
	});
});

describe('buildStoryNoteContent', () => {
	it('emits story title in the cascade slot with all relations', () => {
		const content = buildStoryNoteContent({
			title: 'Validate email',
			activity: 'Onboarding',
			task: 'Sign up',
			epic: 'Registration',
			release: 'v1.0',
		});
		expect(content).toBe(
			[
				'---',
				'story: "Validate email"',
				'activity: "[[Onboarding]]"',
				'task: "[[Sign up]]"',
				'epic: "[[Registration]]"',
				'release: "[[v1.0]]"',
				'---',
				'',
			].join('\n'),
		);
	});
	it('omits relations that are missing or empty', () => {
		const content = buildStoryNoteContent({ title: 'Solo' });
		expect(content).toBe(['---', 'story: "Solo"', '---', ''].join('\n'));
	});
	it('quotes titles and relations that YAML would re-interpret', () => {
		expect(buildStoryNoteContent({ title: '2.0' })).toContain('story: "2.0"');
		expect(buildHierarchyNoteContent({ object: 'release', title: '2.0' })).toContain('title: "2.0"');
	});

	it('drops empty-string relations', () => {
		const content = buildStoryNoteContent({ title: 'Solo', release: '' });
		expect(content).toBe(['---', 'story: "Solo"', '---', ''].join('\n'));
	});
});

describe('buildHierarchyNoteContent', () => {
	it('emits the flag and title for a release (no relations)', () => {
		const content = buildHierarchyNoteContent({ object: 'release', title: 'v1.0' });
		expect(content).toBe(
			['---', 'usm-object: release', 'title: "v1.0"', '---', ''].join('\n'),
		);
	});
	it('emits the flag and title for an activity (no relations)', () => {
		const content = buildHierarchyNoteContent({ object: 'activity', title: 'Onboarding' });
		expect(content).toBe(
			['---', 'usm-object: activity', 'title: "Onboarding"', '---', ''].join('\n'),
		);
	});
	it('emits the activity relation for a task', () => {
		const content = buildHierarchyNoteContent({
			object: 'task',
			title: 'Sign up',
			parent: 'Onboarding',
		});
		expect(content).toBe(
			['---', 'usm-object: task', 'title: "Sign up"', 'activity: "[[Onboarding]]"', '---', ''].join('\n'),
		);
	});
	it('emits the task relation for an epic', () => {
		const content = buildHierarchyNoteContent({
			object: 'epic',
			title: 'Registration',
			parent: 'Sign up',
		});
		expect(content).toBe(
			['---', 'usm-object: epic', 'title: "Registration"', 'task: "[[Sign up]]"', '---', ''].join('\n'),
		);
	});
	it('ignores a parent passed for a top-level object', () => {
		const content = buildHierarchyNoteContent({
			object: 'activity',
			title: 'Onboarding',
			parent: 'Whatever',
		});
		expect(content).not.toContain('relation');
		expect(content).not.toContain('Whatever');
	});
});

describe('resolveStoryCascade', () => {
	it('prefers story over title, alias and file name', () => {
		expect(
			resolveStoryCascade({
				story: 'Validate email',
				title: 'Ignored',
				aliases: ['Also ignored'],
				fileName: 'Solo',
			}),
		).toBe('Validate email');
	});
	it('falls back to title, then first usable alias, then file name', () => {
		expect(
			resolveStoryCascade({ title: 'From title', aliases: ['A'], fileName: 'F' }),
		).toBe('From title');
		expect(resolveStoryCascade({ aliases: ['', 'Alias two'], fileName: 'F' })).toBe('Alias two');
		expect(resolveStoryCascade({ aliases: [], fileName: 'F' })).toBe('F');
		expect(resolveStoryCascade({ aliases: ['  '], fileName: 'F' })).toBe('F');
	});
});

describe('resolveHierarchyCascade', () => {
	it('prefers title, then first usable alias, then file name', () => {
		expect(resolveHierarchyCascade({ title: 'T', aliases: ['A'], fileName: 'F' })).toBe('T');
		expect(resolveHierarchyCascade({ title: '', aliases: ['A'], fileName: 'F' })).toBe('A');
		expect(resolveHierarchyCascade({ title: null, aliases: ['', '  '], fileName: 'F' })).toBe('F');
	});
});
