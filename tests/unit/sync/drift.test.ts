import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeDrift, type SyncState } from '../../../sync/domain/drift.ts';
import { hashManifest, type Manifest } from '../../../sync/domain/manifest.ts';
import type { FigmaMetadata } from '../../../sync/domain/drift.ts';

const FIXTURES = join(process.cwd(), 'tests/helpers/sync');

function manifest(): Manifest {
	return JSON.parse(readFileSync(join(FIXTURES, 'manifest-valid.json'), 'utf8')) as Manifest;
}
function metadata(): FigmaMetadata {
	return JSON.parse(readFileSync(join(FIXTURES, 'metadata-sample.json'), 'utf8')) as FigmaMetadata;
}

function freshState(m: Manifest): SyncState {
	return {
		version: '1',
		lastSyncRunId: 'run-1',
		lastSyncAt: '2026-11-28T21:05:12Z',
		manifestHash: hashManifest(m),
		components: Object.fromEntries(m.components.map((c) => [c.id, { lastSyncedAt: '2026-11-28T21:05:12Z', status: 'in-sync' }])),
	};
}

const alwaysResolves = () => true;

describe('computeDrift — Figma visual references (T018)', () => {
	it('every mapped component carries figmaNodeId + devModeUrl computed from metadata fileKey (never hand-typed)', () => {
		const m = manifest();
		const meta = metadata();
		const r = computeDrift(m, freshState(m), meta, { codePathResolver: alwaysResolves });
		for (const c of r.components) {
			expect(typeof c.figmaNodeId).toBe('string');
			expect(c.devModeUrl).toBe(`https://www.figma.com/design/${meta.fileKey}?node-id=${c.figmaNodeId!.replace(/:/g, '-')}`);
		}
		const icon = r.components.find((c) => c.id === 'icon-frame');
		expect(icon?.figmaNodeId).toBe('25:1995');
		expect(icon?.devModeUrl).toBe(`https://www.figma.com/design/${meta.fileKey}?node-id=25-1995`);
	});

	it('unmapped entry (figmaNodeId null) → both fields null, never a fabricated URL', () => {
		const m = JSON.parse(readFileSync(join(FIXTURES, 'manifest-unmapped.json'), 'utf8')) as Manifest;
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		const button = r.components.find((c) => c.id === 'button');
		expect(button?.figmaNodeId).toBeNull();
		expect(button?.devModeUrl).toBeNull();
	});
});

describe('computeDrift', () => {
	it('produces a DriftReport with version/runId/timestamp/manifestHash/fresh/components/unmapped/warnings', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves, now: '2026-11-29T00:00:00Z', runId: 'run-x' });
		expect(r.version).toBe('1');
		expect(r.runId).toBe('run-x');
		expect(r.timestamp).toBe('2026-11-29T00:00:00Z');
		expect(r.manifestHash).toBe(hashManifest(m));
		expect(r.fresh).toBe(true);
		expect(r.components).toHaveLength(8);
		expect(Array.isArray(r.unmapped)).toBe(true);
		expect(Array.isArray(r.warnings)).toBe(true);
	});

	it('default runId is unique per invocation', () => {
		const m = manifest();
		const r1 = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves, now: '2026-11-29T00:00:00Z' });
		const r2 = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves, now: '2026-11-29T00:00:00Z' });
		expect(r1.runId).not.toBe(r2.runId);
		expect(r1.runId).toMatch(/^run-/);
	});

	it('per-component status from the 4-state set', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		for (const c of r.components) expect(['in-sync', 'out-of-date', 'unmapped', 'unknown']).toContain(c.status);
	});

	it('manifest-hash-mismatch when sync-state manifestHash ≠ current (E-8); stale never reads as in-sync', () => {
		const m = manifest();
		const stale = freshState(m);
		const r = computeDrift(m, { ...stale, manifestHash: 'sha256:dead' }, metadata(), { codePathResolver: alwaysResolves });
		expect(r.fresh).toBe(false);
		expect(r.warnings).toContain('stale-manifest');
		expect(r.components.every((c) => c.reasons.includes('manifest-hash-mismatch'))).toBe(true);
		expect(r.components.some((c) => c.status === 'in-sync')).toBe(false);
	});

	it('missing-figma-node when Figma metadata lacks the component (E-15); never in-sync', () => {
		const m = manifest();
		const meta = metadata();
		meta.components = meta.components.filter((c) => c.nodeId !== '25:1995');
		const r = computeDrift(m, freshState(m), meta, { codePathResolver: alwaysResolves });
		const icon = r.components.find((c) => c.id === 'icon-frame');
		expect(icon?.reasons).toContain('missing-figma-node');
		expect(icon?.status).not.toBe('in-sync');
	});

	it('missing-code-path when a glob resolves to zero files (E-3)', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: () => false });
		expect(r.components.every((c) => c.reasons.includes('missing-code-path'))).toBe(true);
	});

	it('unknown-variant-axis when a known component carries an axis absent from Figma metadata (E-5)', () => {
		const m = manifest();
		const meta = metadata();
		const icon = meta.components.find((c) => c.nodeId === '25:1995');
		if (icon?.nested) icon.nested.fillAxes = []; // Figma lacks Fill axis
		const r = computeDrift(m, freshState(m), meta, { codePathResolver: alwaysResolves });
		const iconFinding = r.components.find((c) => c.id === 'icon-frame');
		expect(iconFinding?.reasons).toContain('unknown-variant-axis');
	});

	it('unknown-variant-axis when the Figma nested list for an axis is missing entirely (E-5)', () => {
		const m = manifest();
		const meta = metadata();
		const icon = meta.components.find((c) => c.nodeId === '25:1995');
		if (icon?.nested) delete icon.nested.icons; // Figma metadata omits the icons list
		const r = computeDrift(m, freshState(m), meta, { codePathResolver: alwaysResolves });
		const iconFinding = r.components.find((c) => c.id === 'icon-frame');
		expect(iconFinding?.reasons).toContain('unknown-variant-axis');
	});

	it('fresh + no reasons + declared in-sync → in-sync; fresh + no reasons + declared unknown stays unknown (never invented)', () => {
		const m = manifest();
		const inSync = { ...m, components: m.components.map((c) => ({ ...c, syncStatus: 'in-sync' as const })) };
		const r = computeDrift(inSync, freshState(inSync), metadata(), { codePathResolver: alwaysResolves });
		// clean scope components (no reasons, full coverage) are in-sync; coverage/duplicate components stay out-of-date
		for (const id of ['story', 'chips', 'top-instance', 'task-column']) {
			expect(r.components.find((c) => c.id === id)?.status).toBe('in-sync');
		}
		expect(r.components.find((c) => c.id === 'icon-frame')?.status).not.toBe('in-sync');

		const unknown = { ...m, components: m.components.map((c) => ({ ...c, syncStatus: 'unknown' as const })) };
		const r2 = computeDrift(unknown, freshState(unknown), metadata(), { codePathResolver: alwaysResolves });
		for (const id of ['story', 'chips', 'top-instance', 'task-column']) {
			expect(r2.components.find((c) => c.id === id)?.status).toBe('unknown');
		}
		expect(r2.components.find((c) => c.id === 'icon-frame')?.status).not.toBe('in-sync');
	});

	it('fresh + duplicate noted in manifest still reports duplicate-node-id (reported, never merged)', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		const icon = r.components.find((c) => c.id === 'icon-frame');
		expect(icon?.reasons).toContain('duplicate-node-id');
		expect(icon?.status).not.toBe('in-sync');
	});

	it('duplicate-node-id surfaced for Chevron Backward 25:2036/25:2040, never merged (E-7)', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		const icon = r.components.find((c) => c.id === 'icon-frame');
		expect(icon?.reasons).toContain('duplicate-node-id');
		expect(JSON.stringify(icon?.duplicates)).toContain('25:2036');
		expect(JSON.stringify(icon?.duplicates)).toContain('25:2040');
	});

	it('unmapped-entry for figmaNodeId: null (Button, E-11); listed in unmapped[]; never an error', () => {
		const button: Manifest = {
			version: '1',
			updatedAt: '2026-11-28T21:05:12Z',
			components: [
				{ id: 'button', name: 'Button', figmaNodeId: null, codePaths: ['src/ui/story-card.ts'], variants: [], variantCoverage: 'none', syncStatus: 'unmapped', lastSyncedAt: null },
			],
		};
		const r = computeDrift(button, { version: '1', lastSyncRunId: null, lastSyncAt: null, manifestHash: hashManifest(button), components: {} }, metadata(), { codePathResolver: alwaysResolves });
		const c = r.components.find((x) => x.id === 'button');
		expect(c?.status).toBe('unmapped');
		expect(c?.reasons).toContain('unmapped-entry');
		expect(r.unmapped).toContain('button');
	});

	it('Figma top-level component with no manifest entry → unmapped (unmapped-either-side, E-3)', () => {
		const m = manifest();
		const meta = metadata();
		meta.components.push({ nodeId: '999:1', name: 'New thing', kind: 'symbol', nested: null });
		const r = computeDrift(m, freshState(m), meta, { codePathResolver: alwaysResolves });
		expect(JSON.stringify(r.unmapped)).toContain('999:1');
	});

	it('variant-coverage-gap', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		expect(r.components.find((c) => c.id === 'icon-frame')?.reasons).toContain('variant-coverage-gap');
	});

	it('lastSyncedAt comes from the manifest, not sync-state alone', () => {
		const m = manifest();
		const r = computeDrift(m, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		expect(r.components[0]?.lastSyncedAt).toBe(m.components[0]?.lastSyncedAt ?? null);
	});

	it('stale syncStatus in manifest never reads as in-sync', () => {
		const m = manifest();
		const staleComps = m.components.map((c) => ({ ...c, syncStatus: 'out-of-date' as const }));
		const r = computeDrift({ ...m, components: staleComps }, freshState(m), metadata(), { codePathResolver: alwaysResolves });
		// manifest edit changed the hash → not fresh anyway; explicitly stale syncStatus never in-sync
		expect(r.components.some((c) => c.status === 'in-sync')).toBe(false);
	});
});
