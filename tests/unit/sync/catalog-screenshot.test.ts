/**
 * T014 — screenshot region (US4): pure state machine + rendering.
 *
 * Pure: no fs, no network, no preview runner. File status is passed in by the
 * CLI (exists / sizeBytes / magicOk) — the domain never reads disk.
 */
import { describe, expect, it } from 'vitest';
import {
	attachScreenshots,
	buildScreenshotRef,
	derivedScreenshotPath,
	renderScreenshotRegion,
	type CatalogEntry,
	type CatalogMetadata,
	type ScreenshotFileCheck,
} from '../../../sync/domain/catalog.ts';
import type { PreviewResult } from '../../../sync/domain/catalog.ts';

function metaWithScreenshot(overrides: Record<string, unknown> = {}): CatalogMetadata {
	return {
		fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
		nodeId: '200:101',
		components: [
			{
				nodeId: '200:101',
				name: 'Story',
				kind: 'COMPONENT',
				nested: false,
				screenshot: {
					src: 'screenshots/story.png',
					capturedAt: '2026-01-01T00:00:00Z',
					scale: 1,
					size: '240x120',
					variant: 'default',
					mode: 'light',
					hiddenLayers: [],
					...overrides,
				},
			} as never,
		],
	};
}

const PNG_BYTES = { exists: true, sizeBytes: 1024, magicOk: true };

function entry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
	return {
		id: 'story',
		name: 'Story',
		metadata: null,
		status: 'unknown' as const,
		productStatus: 'unknown' as const,
		variantCoverage: 'none' as const,
		codeLocation: ['src/ui/story-card.ts'],
		figmaNodeId: '200:101',
		figmaReference: { source: 'figma', nodeId: '200:101', devModeUrl: null },
		warnings: [],
		order: 0,
		preview: null,
		comparison: null,
		unparsed: null,
		screenshot: null,
		sync: null,
		...overrides,
	};
}

const VALID_FILE: ScreenshotFileCheck = { exists: true, sizeBytes: 1024, magicOk: true };
const MISSING_FILE: ScreenshotFileCheck = { exists: false, sizeBytes: 0, magicOk: false };
const EMPTY_FILE: ScreenshotFileCheck = { exists: true, sizeBytes: 0, magicOk: false };
const BAD_PNG: ScreenshotFileCheck = { exists: true, sizeBytes: 64, magicOk: false };

function previewContext(variant: string, theme: string): PreviewResult {
	return {
		state: 'rendered',
		nondeterministic: false,
		markup: '<div class="usm-story-card"></div>',
		reason: null,
		error: null,
		context: { variant, state: 'default', theme, locale: 'en', viewport: 'default' },
		variants: [{ variant, markup: '<div></div>' }],
	};
}

describe('derivedScreenshotPath', () => {
	it('derives <component-id>.png, never node-id', () => {
		expect(derivedScreenshotPath('story')).toBe('screenshots/story.png');
	});
	it('rejects path-unsafe ids', () => {
		expect(derivedScreenshotPath('../etc')).toBeNull();
		expect(derivedScreenshotPath('a/b')).toBeNull();
		expect(derivedScreenshotPath('a\\b')).toBeNull();
		expect(derivedScreenshotPath('')).toBeNull();
	});
});

describe('buildScreenshotRef — state machine', () => {
	it('not-applicable for a code-only entry (no Figma counterpart)', () => {
		const ref = buildScreenshotRef({
			entry: entry({ figmaNodeId: null, figmaReference: { source: 'missing-figma-node', nodeId: null, devModeUrl: null } }),
			metadata: null,
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('not-applicable');
		expect(ref.src).toBeNull();
		expect(ref.reason).toContain('no Figma counterpart');
	});

	it('not-applicable when the reference is not figma-sourced', () => {
		const ref = buildScreenshotRef({
			entry: entry({ figmaReference: { source: 'unmapped', nodeId: '200:101', devModeUrl: null } }),
			metadata: null,
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('not-applicable');
	});

	it('unavailable for a metadata-only entry (no component-id available)', () => {
		const ref = buildScreenshotRef({
			entry: entry({ id: '200:101' }),
			metadata: metaWithScreenshot(),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: true,
		});
		expect(ref.state).toBe('screenshot-unavailable');
		expect(ref.reason).toContain('no component-id');
	});

	it('unavailable for a path-unsafe component id', () => {
		const ref = buildScreenshotRef({
			entry: entry({ id: 'a/b' }),
			metadata: metaWithScreenshot(),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('screenshot-unavailable');
		expect(ref.reason).toContain('not a safe filename');
	});

	it('missing when the file does not exist', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: MISSING_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('screenshot-missing');
		expect(ref.reason).toContain('screenshots/story.png');
	});

	it('failed when the file is zero-byte', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: EMPTY_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('screenshot-failed');
		expect(ref.reason).toContain('empty');
	});

	it('failed when the file is not a valid PNG', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: BAD_PNG,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('screenshot-failed');
		expect(ref.reason).toContain('not a valid PNG');
	});

	it('available when the file validates', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('available');
		expect(ref.src).toBe('screenshots/story.png');
		expect(ref.reason).toBeNull();
	});
});

describe('buildScreenshotRef — unreadable file', () => {
	it('unreadable file → screenshot-unavailable with a code-level reason, never a path', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: { exists: false, sizeBytes: 0, magicOk: false, unreadableReason: 'unreadable-file' },
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('screenshot-unavailable');
		expect(ref.reason).toContain('unreadable-file');
		expect(ref.reason).not.toContain('/');
		expect(ref.reason).not.toContain('screenshots/');
	});
});

describe('buildScreenshotRef — absent component vs absent block', () => {
	it('metadata passes but the component is absent → honest "not present" reason', () => {
		const ref = buildScreenshotRef({
			entry: entry({ figmaNodeId: '200:999' }),
			metadata: metaWithScreenshot(),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('available');
		expect(ref.notes.some((n) => n.includes('component not present'))).toBe(true);
		expect(ref.notes.some((n) => n.includes('no screenshot block recorded'))).toBe(false);
	});

	it('available state carries an honest staleness note (sync date + stale region owns it)', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('sync date + stale region'))).toBe(true);
		expect(ref.notes.some((n) => n.includes('age is never derived from capturedAt'))).toBe(true);
	});
});

describe('buildScreenshotRef — provenance + notes', () => {
	it('carries the recorded provenance fields', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ relationshipToSync: 'captured before last successful sync' }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.provenance).not.toBeNull();
		expect(ref.provenance!.sourceFileKey).toBe('AAAAAAAAAAAAAAAAAAAAAA');
		expect(ref.provenance!.nodeId).toBe('200:101');
		expect(ref.provenance!.variant).toBe('default');
		expect(ref.provenance!.mode).toBe('light');
		expect(ref.provenance!.scale).toBe(1);
		expect(ref.provenance!.size).toBe('240x120');
		expect(ref.provenance!.capturedAt).toBe('2026-01-01T00:00:00Z');
		expect(ref.provenance!.relationshipToSync).toBe('captured before last successful sync');
		expect(ref.provenance!.hiddenLayers).toEqual([]);
	});

	it('provenance incomplete is marked when fields are missing', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ relationshipToSync: '' as never, mode: undefined as never, scale: undefined as never }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('available');
		expect(ref.notes.some((n) => n.includes('missing:'))).toBe(true);
	});

	it('hidden-layer caveat is recorded as a note and never a clean claim', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ hiddenLayers: ['extraLayer'] }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('extraLayer'))).toBe(true);
		expect(ref.notes.some((n) => n.includes('never claims clean visual verification'))).toBe(true);
	});

	it('metadata absent → provenance incomplete marker, never a fabricated provenance', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: null,
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.state).toBe('available');
		expect(ref.provenance).toBeNull();
		expect(ref.notes.some((n) => n.includes('no session-side metadata passed'))).toBe(true);
	});

	it('metadata present but no screenshot block → incomplete marker, never fabricated', () => {
		const meta: CatalogMetadata = {
			fileKey: 'AAAAAAAAAAAAAAAAAAAAAA',
			nodeId: '200:101',
			components: [{ nodeId: '200:101', name: 'Story', kind: 'COMPONENT', nested: false }],
		};
		const ref = buildScreenshotRef({ entry: entry(), metadata: meta, file: VALID_FILE, preview: null, isMetadataOnly: false });
		expect(ref.state).toBe('available');
		expect(ref.provenance).toBeNull();
		expect(ref.notes.some((n) => n.includes('no screenshot block recorded'))).toBe(true);
	});

	it('hidden layers is honest-empty when metadata carries none recorded', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ hiddenLayers: [] }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.provenance!.hiddenLayers).toEqual([]);
		expect(ref.notes.some((n) => n.includes('never claims clean visual verification'))).toBe(false);
	});

	it('src disagreement with the resolved path is stated, never silently used', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ src: 'screenshots/button.png' }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('disagrees with resolved path'))).toBe(true);
		expect(ref.src).toBe('screenshots/story.png');
	});

	it('preview variant mismatch is stated, not apples-to-apples', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ variant: 'Diary/Regular', mode: 'dark' }),
			file: VALID_FILE,
			preview: previewContext('default', 'unspecified'),
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('Diary/Regular') && n.includes('differs from the previewed variant'))).toBe(true);
	});

	it('mode mismatch vs a known preview theme is stated', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ mode: 'dark' }),
			file: VALID_FILE,
			preview: previewContext('default', 'light'),
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('differs from the previewed theme'))).toBe(true);
	});

	it('mode comparison is NOT claimed when the preview theme is unspecified', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ mode: 'dark' }),
			file: VALID_FILE,
			preview: previewContext('default', 'unspecified'),
			isMetadataOnly: false,
		});
		expect(ref.notes.some((n) => n.includes('previewed theme'))).toBe(false);
	});
});

describe('renderScreenshotRegion', () => {
	it('available: referenced <img>, alt present, never base64, never match', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot({ relationshipToSync: 'captured before last sync', hiddenLayers: ['extraLayer'] }),
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		const html = renderScreenshotRegion(ref);
		expect(html).toContain('<img src="screenshots/story.png"');
		expect(html).toContain('alt="');
		expect(html).not.toContain('data:image/');
		expect(html).not.toContain('base64');
		expect(html.toLowerCase()).not.toContain('match');
		expect(html).toContain('extraLayer');
		expect(html).toContain('captured before last sync');
		expect(html).toContain('AAAAAAAAAAAAAAAAAAAAAA');
	});

	it('not-applicable: no img, not match', () => {
		const ref = buildScreenshotRef({
			entry: entry({ figmaNodeId: null, figmaReference: { source: 'missing-figma-node', nodeId: null, devModeUrl: null } }),
			metadata: null,
			file: VALID_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		const html = renderScreenshotRegion(ref);
		expect(html).not.toContain('<img');
		expect(html).toContain('not applicable');
	});

	it('missing: explicit state + reason, never a broken img', () => {
		const ref = buildScreenshotRef({
			entry: entry(),
			metadata: metaWithScreenshot(),
			file: MISSING_FILE,
			preview: null,
			isMetadataOnly: false,
		});
		const html = renderScreenshotRegion(ref);
		expect(html).not.toContain('<img');
		expect(html).toContain('screenshot-missing');
		expect(html).toContain('screenshots/story.png');
	});

	it('empty/corrupt: explicit state + reason, never a broken img', () => {
		for (const [file, snippet] of [[EMPTY_FILE, 'empty'], [BAD_PNG, 'not a valid PNG']] as const) {
			const ref = buildScreenshotRef({
				entry: entry(),
				metadata: metaWithScreenshot(),
				file,
				preview: null,
				isMetadataOnly: false,
			});
			const html = renderScreenshotRegion(ref);
			expect(html).not.toContain('<img');
			expect(html).toContain('screenshot-failed');
			expect(html).toContain(snippet);
		}
	});

	it('null ref renders the not-wired placeholder', () => {
		const html = renderScreenshotRegion(null);
		expect(html).toContain('not wired');
	});
});

describe('attachScreenshots', () => {
	it('attaches refs by entry order — duplicate ids cannot clobber the canonical ref', () => {
		const page = { generatedAt: 'x', entries: [entry(), entry({ id: 'story', name: 'Metadata-only copy', order: 1 })], warnings: [], header: { what: 'x', generatedAt: 'x', generatedFrom: { manifest: 'm', state: 's', metadata: null }, vocabulary: [], notVerified: [] } };
		const canonical = buildScreenshotRef({ entry: entry(), metadata: metaWithScreenshot(), file: VALID_FILE, preview: null, isMetadataOnly: false });
		const metadataOnly = buildScreenshotRef({ entry: entry({ id: 'story' }), metadata: metaWithScreenshot(), file: VALID_FILE, preview: null, isMetadataOnly: true });
		const attached = attachScreenshots(page, [canonical, metadataOnly]);
		expect(attached.entries[0]?.screenshot).toBe(canonical);
		expect(attached.entries[1]?.screenshot).toBe(metadataOnly);
		expect(attached.entries[0]?.screenshot?.state).not.toBe('screenshot-unavailable');
	});

	it('skips entries whose slot is undefined', () => {
		const page = { generatedAt: 'x', entries: [entry(), entry({ id: 'chips', name: 'Chips', order: 1 })], warnings: [], header: { what: 'x', generatedAt: 'x', generatedFrom: { manifest: 'm', state: 's', metadata: null }, vocabulary: [], notVerified: [] } };
		const attached = attachScreenshots(page, [undefined]);
		expect(attached.entries.find((e) => e.id === 'story')!.screenshot).toBeNull();
		expect(attached.entries.find((e) => e.id === 'chips')!.screenshot).toBeNull();
	});
});
