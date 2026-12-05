/**
 * T015 — sync date/status region (US5): pure state machine + rendering.
 *
 * Pure: no fs, no network. The CLI passes the manifest entry, the sync-state
 * per-component record, the (optional) drift slice, `fresh`, and the reference
 * clock. Never invents dates; never derives staleness from a timestamp alone;
 * never silently corrects invalid values; never embeds now/runId.
 */
import { describe, expect, it } from 'vitest';
import {
	attachSync,
	buildSyncEntryView,
	renderSyncRegion,
	type CatalogEntry,
} from '../../../sync/domain/catalog.ts';
import type { ComponentEntry } from '../../../sync/domain/manifest.ts';
import type { DriftComponent, SyncStateComponent } from '../../../sync/domain/drift.ts';

const FIXED_NOW = '2026-01-01T00:00:00.000Z';
const REF = '2026-06-01T00:00:00.000Z';

function entry(overrides: Partial<CatalogEntry> = {}): CatalogEntry {
	return {
		id: 'story',
		name: 'Story',
		metadata: null,
		status: 'unknown',
		productStatus: 'unknown',
		variantCoverage: 'none',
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

function manifestComponent(overrides: Partial<ComponentEntry> = {}): ComponentEntry {
	return {
		id: 'story',
		name: 'Story',
		figmaNodeId: '200:101',
		codePaths: ['src/ui/story-card.ts'],
		variants: [],
		variantCoverage: 'none',
		syncStatus: 'unknown',
		lastSyncedAt: null,
		...overrides,
	};
}

function stateRecord(overrides: Partial<SyncStateComponent> = {}): SyncStateComponent {
	return { status: 'unknown', lastSyncedAt: null, ...overrides };
}

function driftComponent(overrides: Partial<DriftComponent> = {}): DriftComponent {
	return {
		id: 'story',
		name: 'Story',
		status: 'unknown',
		reasons: [],
		duplicates: [],
		lastSyncedAt: null,
		variantCoverage: 'none',
		figmaNodeId: '200:101',
		devModeUrl: null,
		...overrides,
	};
}

function buildInput(overrides: Partial<Parameters<typeof buildSyncEntryView>[0]> = {}) {
	return {
		entry: entry(),
		manifest: manifestComponent(),
		stateRecord: null,
		drift: null,
		fresh: true,
		referenceNow: REF,
		metadataPassed: true,
		...overrides,
	};
}

describe('buildSyncEntryView — date markers', () => {
	it('not-applicable when there is no Figma counterpart (code-only)', () => {
		const view = buildSyncEntryView(buildInput({
			entry: entry({ figmaNodeId: null, figmaReference: { source: 'missing-figma-node', nodeId: null, devModeUrl: null } }),
			manifest: manifestComponent({ figmaNodeId: null }),
		}));
		expect(view.date.marker).toBe('not-applicable');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBeNull();
		expect(view.date.future).toBe(false);
		expect(view.status.marker).toBe('not-applicable');
		expect(view.stale).toBe(false);
	});

	it('manifest lastSyncedAt wins over state record; normalized to UTC ISO-8601; original preserved', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-15T10:30:00+02:00' }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-06-01T00:00:00.000Z' }),
		}));
		expect(view.date.marker).toBe('valid');
		expect(view.date.normalized).toBe('2026-01-15T08:30:00.000Z');
		expect(view.date.original).toBe('2026-01-15T10:30:00+02:00');
		expect(view.date.future).toBe(false);
	});

	it('future timestamp is flagged, never corrected', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-12-25T00:00:00.000Z' }),
		}));
		expect(view.date.marker).toBe('valid');
		expect(view.date.future).toBe(true);
		// never corrected — the raw value is retained, the normalized value is the real one
		expect(view.date.normalized).toBe('2026-12-25T00:00:00.000Z');
		expect(view.date.original).toBe('2026-12-25T00:00:00.000Z');
	});

	it('unparsable raw value → invalid, raw preserved, never corrected', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: 'not-a-date' }),
		}));
		expect(view.date.marker).toBe('invalid');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBe('not-a-date');
		expect(view.date.future).toBe(false);
	});

	it('wrong-type raw value → invalid, raw preserved', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: 123456 as never }),
		}));
		expect(view.date.marker).toBe('invalid');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBe('123456');
	});

	it('manifest explicitly records never + state record carries a date → never, disagreement disclosed', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: null }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-02-01T00:00:00.000Z' }),
		}));
		// manifest is authoritative — the state date is never surfaced as valid
		expect(view.date.marker).toBe('never');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBeNull();
		expect(view.date.future).toBe(false);
		expect(view.conflictNote).toContain('manifest records never-synced');
		expect(view.conflictNote).toContain('2026-02-01T00:00:00.000Z');
	});

	it('no manifest record at all + state record carries a value → value from sync-state, disclosed', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: null,
			stateRecord: stateRecord({ lastSyncedAt: '2026-02-01T00:00:00.000Z' }),
		}));
		expect(view.date.marker).toBe('valid');
		expect(view.date.normalized).toBe('2026-02-01T00:00:00.000Z');
		expect(view.conflictNote).toContain('no manifest record');
	});

	it('manifest absent + state record with explicit null → never (never epoch 0, never now)', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: null }),
			stateRecord: stateRecord({ lastSyncedAt: null }),
		}));
		expect(view.date.marker).toBe('never');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBeNull();
	});

	it('manifest explicitly records never + no state record → never', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: null }),
			stateRecord: null,
		}));
		expect(view.date.marker).toBe('never');
	});

	it('out-of-range day → invalid, raw preserved, never corrected by rollback', () => {
		// JS rolls 2025-02-29 over to 2025-03-01 silently — the honest rendering is invalid
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2025-02-29T00:00:00Z' }),
		}));
		expect(view.date.marker).toBe('invalid');
		expect(view.date.normalized).toBeNull();
		expect(view.date.original).toBe('2025-02-29T00:00:00Z');
	});

	it('no manifest record + no state record → unknown (no source anywhere)', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: null,
			stateRecord: null,
		}));
		expect(view.date.marker).toBe('unknown');
		expect(view.date.normalized).toBeNull();
	});

	it('conflicting per-side dates → manifest shown, conflict note, never merged', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-02-02T00:00:00.000Z' }),
		}));
		expect(view.date.normalized).toBe('2026-01-01T00:00:00.000Z');
		expect(view.conflictNote).toContain('manifest lastSyncedAt');
		expect(view.conflictNote).toContain('sync-state lastSyncedAt');
	});

	it('agreeing per-side dates → no conflict note', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
		}));
		expect(view.conflictNote).toBeNull();
	});

	it('invalid manifest value + valid state value → manifest still authoritative, shown as invalid', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: 'garbage' }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
		}));
		expect(view.date.marker).toBe('invalid');
		expect(view.date.original).toBe('garbage');
		expect(view.conflictNote).toContain('manifest lastSyncedAt');
	});
});

describe('buildSyncEntryView — status markers', () => {
	it('not-applicable when there is no Figma counterpart', () => {
		const view = buildSyncEntryView(buildInput({
			entry: entry({ figmaNodeId: null, figmaReference: { source: 'missing-figma-node', nodeId: null, devModeUrl: null } }),
			manifest: manifestComponent({ figmaNodeId: null }),
		}));
		expect(view.status.marker).toBe('not-applicable');
		expect(view.status.original).toBeNull();
	});

	it('drift in-sync + fresh → in-sync', () => {
		const view = buildSyncEntryView(buildInput({
			drift: driftComponent({ status: 'in-sync' }),
		}));
		expect(view.status.marker).toBe('in-sync');
		expect(view.stale).toBe(false);
	});

	it('drift out-of-date → stale (drift-state-driven only)', () => {
		const view = buildSyncEntryView(buildInput({
			drift: driftComponent({ status: 'out-of-date', reasons: ['manifest-hash-mismatch'] }),
			fresh: false,
		}));
		expect(view.status.marker).toBe('stale');
		expect(view.stale).toBe(true);
		expect(view.reasons).toContain('manifest-hash-mismatch');
	});

	it('fallback (metadata absent): recorded in-sync + fresh → in-sync', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'in-sync' }),
			metadataPassed: false,
		}));
		expect(view.status.marker).toBe('in-sync');
		expect(view.stale).toBe(false);
	});

	it('fallback: recorded out-of-date → stale', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'out-of-date' }),
			metadataPassed: false,
		}));
		expect(view.status.marker).toBe('stale');
		expect(view.stale).toBe(true);
	});

	it('fallback: unrecognizable recorded status → unknown, raw preserved', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'bogus-status' as never }),
			metadataPassed: false,
		}));
		expect(view.status.marker).toBe('unknown');
		expect(view.status.original).toBe('bogus-status');
	});

	it('recorded syncing/partial/failed preserved per status', () => {
		for (const recorded of ['syncing', 'partial', 'failed']) {
			const view = buildSyncEntryView(buildInput({
				stateRecord: stateRecord({ status: recorded as never }),
				metadataPassed: false,
			}));
			expect(view.status.marker).toBe(recorded);
			expect(view.status.original).toBe(recorded);
		}
	});

	it('no state record → unknown (never in-sync)', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: null,
			metadataPassed: false,
		}));
		expect(view.status.marker).toBe('unknown');
	});

	it('fresh === false → stale regardless of recorded status', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'in-sync' }),
			metadataPassed: false,
			fresh: false,
		}));
		expect(view.status.marker).toBe('stale');
		expect(view.stale).toBe(true);
		expect(view.reasons).toContain('manifest-hash-mismatch');
	});

	it('metadata absent → reasons are only manifest-hash-mismatch (no Figma-derived reasons)', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'in-sync' }),
			metadataPassed: false,
			fresh: false,
		}));
		expect(view.reasons).toEqual(['manifest-hash-mismatch']);
	});

	it('metadata present → drift reasons pass through honestly', () => {
		const view = buildSyncEntryView(buildInput({
			drift: driftComponent({ status: 'out-of-date', reasons: ['missing-figma-node'] }),
			fresh: true,
		}));
		expect(view.reasons).toContain('missing-figma-node');
	});

	it('stale is never derived from a timestamp alone', () => {
		// An old, in-sync, fresh component is NOT stale
		const view = buildSyncEntryView(buildInput({
			drift: driftComponent({ status: 'in-sync' }),
			manifest: manifestComponent({ lastSyncedAt: '2020-01-01T00:00:00.000Z' }),
		}));
		expect(view.status.marker).toBe('in-sync');
		expect(view.stale).toBe(false);
		expect(view.date.marker).toBe('valid'); // old date is still valid, never auto-stale
	});
});

describe('buildSyncEntryView — per-parameter provenance + metadata flag', () => {
	it('per-parameter sync provenance is always honestly unknown', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
		}));
		expect(view.perParameterProvenance).toBe('unknown');
	});

	it('metadataPassed is echoed honestly', () => {
		expect(buildSyncEntryView(buildInput({ metadataPassed: false })).metadataPassed).toBe(false);
		expect(buildSyncEntryView(buildInput({ metadataPassed: true })).metadataPassed).toBe(true);
	});
});

describe('renderSyncRegion', () => {
	it('valid date: <time>, datetime/original shown, never now/runId', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-marker="valid"');
		expect(html).toContain('datetime="2026-01-01T00:00:00.000Z"');
		expect(html).toContain('2026-01-01T00:00:00.000Z');
		expect(html).not.toContain('run-');
		expect(html).not.toContain('data="now"');
	});

	it('invalid: explicit invalid marker, raw preserved (escaped)', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '<script>alert(1)</script>' }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-marker="invalid"');
		expect(html).toContain('&lt;script&gt;');
		expect(html).not.toContain('<script>');
	});

	it('never: never renders an epoch-0 or now date', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: null }),
			stateRecord: stateRecord({ lastSyncedAt: null }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-marker="never"');
		expect(html).not.toContain('1970-01-01');
		expect(html).not.toContain('<time');
	});

	it('unknown: explicit unknown marker', () => {
		const view = buildSyncEntryView(buildInput({ manifest: null, stateRecord: null }));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-marker="unknown"');
	});

	it('not-applicable: no Figma counterpart', () => {
		const view = buildSyncEntryView(buildInput({
			entry: entry({ figmaNodeId: null, figmaReference: { source: 'missing-figma-node', nodeId: null, devModeUrl: null } }),
			manifest: manifestComponent({ figmaNodeId: null }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-marker="not-applicable"');
		expect(html).toContain('not-applicable');
	});

	it('future: flagged, never corrected', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-12-25T00:00:00.000Z' }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('future');
		expect(html).toContain('2026-12-25');
	});

	it('conflict note is rendered and escaped', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
			stateRecord: stateRecord({ lastSyncedAt: '2026-02-02T00:00:00.000Z' }),
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('conflict');
		expect(html).toContain('sync-state lastSyncedAt');
	});

	it('status is shown separately from the date, with reasons', () => {
		const view = buildSyncEntryView(buildInput({
			drift: driftComponent({ status: 'out-of-date', reasons: ['manifest-hash-mismatch'] }),
			fresh: false,
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-status="stale"');
		expect(html).toContain('manifest-hash-mismatch');
		expect(html).toContain('<dt>sync status</dt>');
		expect(html).toContain('<dt>sync date</dt>');
	});

	it('unknown status with a raw recorded value preserves the raw, honestly labeled', () => {
		const view = buildSyncEntryView(buildInput({
			stateRecord: stateRecord({ status: 'bogus-status' as never }),
			metadataPassed: false,
		}));
		const html = renderSyncRegion(view);
		expect(html).toContain('data-status="unknown"');
		expect(html).toContain('bogus-status');
	});

	it('metadata absent → honest "metadata not passed" note; never a fabricated status', () => {
		const view = buildSyncEntryView(buildInput({ metadataPassed: false }));
		const html = renderSyncRegion(view);
		expect(html).toContain('metadata not passed');
	});

	it('per-parameter provenance row is always present and honest', () => {
		const view = buildSyncEntryView(buildInput());
		const html = renderSyncRegion(view);
		expect(html).toContain('per-parameter provenance');
		expect(html).toContain('unknown');
	});

	it('sync region never embeds the isolated generated-at field (kept separate in the header)', () => {
		const view = buildSyncEntryView(buildInput({
			manifest: manifestComponent({ lastSyncedAt: '2026-01-01T00:00:00.000Z' }),
		}));
		const html = renderSyncRegion(view);
		expect(html).not.toContain('generated-at');
		expect(html).not.toContain('generated ');
	});

	it('null view renders the not-wired placeholder', () => {
		const html = renderSyncRegion(null);
		expect(html).toContain('not wired');
	});
});

describe('attachSync', () => {
	it('attaches views by entry order — duplicate ids cannot clobber the canonical view', () => {
		const page = {
			generatedAt: FIXED_NOW,
			entries: [
				entry({ id: 'story', order: 0 }),
				entry({ id: 'story', order: 1 }), // same id — collision must not clobber
			],
			warnings: [],
			header: {
				what: 'catalog',
				generatedAt: FIXED_NOW,
				generatedFrom: { manifest: 'm', state: 's', metadata: null },
				vocabulary: [],
				notVerified: [],
			},
		};
		const raw = buildSyncEntryView(buildInput());
		const views = [raw, { ...raw, status: { marker: 'stale' as const, original: 'stale' } }];
		const out = attachSync(page as never, views);
		expect(out.entries[0]?.sync?.status.marker).toBe(raw.status.marker);
		expect(out.entries[1]?.sync?.status.marker).toBe('stale');
	});

	it('skips entries whose slot is undefined', () => {
		const page = {
			generatedAt: FIXED_NOW,
			entries: [entry({ id: 'story', order: 0 })],
			warnings: [],
			header: {
				what: 'catalog',
				generatedAt: FIXED_NOW,
				generatedFrom: { manifest: 'm', state: 's', metadata: null },
				vocabulary: [],
				notVerified: [],
			},
		};
		const out = attachSync(page as never, [undefined]);
		expect(out.entries[0]?.sync).toBeNull();
	});
});
