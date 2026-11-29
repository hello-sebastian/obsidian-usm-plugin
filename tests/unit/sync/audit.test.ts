import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
	buildAuditRecord,
	buildBaselineState,
	buildState,
	hashExactOp,
	type AuditOpInput,
} from '../../../sync/domain/audit.ts';
import { canonicalJson, hashManifest, type Manifest } from '../../../sync/domain/manifest.ts';

const FIXTURE = 'tests/helpers/sync/manifest-valid.json';
const manifest = (): Manifest => JSON.parse(readFileSync(FIXTURE, 'utf8')) as Manifest;

function ops(...ids: string[]) {
	return ids.map((id) => ({ id, type: 'mechanical' as const, component: 'icon-frame', description: `op ${id}`, details: undefined }));
}

describe('buildState — confirmed-apply merge', () => {
	it('sets scoped components to in-sync with lastSyncedAt=now', () => {
		const m = manifest();
		const s = buildState(null, m, 'run-1', '2026-11-29T00:00:00Z', ['icon-frame']);
		expect(s.components['icon-frame']).toEqual({ lastSyncedAt: '2026-11-29T00:00:00Z', status: 'in-sync' });
	});

	it('preserves unrelated component entries from a previous state', () => {
		const m = manifest();
		const prev = {
			version: '1',
			lastSyncRunId: 'run-0',
			lastSyncAt: '2026-11-28T00:00:00Z',
			manifestHash: 'sha256:old',
			components: { story: { lastSyncedAt: '2026-11-28T00:00:00Z', status: 'in-sync' as const } },
		};
		const s = buildState(prev, m, 'run-2', '2026-11-29T00:00:00Z', ['icon-frame']);
		expect(s.components['story']).toEqual({ lastSyncedAt: '2026-11-28T00:00:00Z', status: 'in-sync' });
		expect(s.components['icon-frame']).toEqual({ lastSyncedAt: '2026-11-29T00:00:00Z', status: 'in-sync' });
	});

	it('lands unscoped, previously-unknown components as unknown with null lastSyncedAt', () => {
		const m = manifest();
		const s = buildState(null, m, 'run-1', '2026-11-29T00:00:00Z', ['icon-frame']);
		expect(s.components['story']).toEqual({ lastSyncedAt: null, status: 'unknown' });
	});

	it('carries the manifest hash and run identity', () => {
		const m = manifest();
		const s = buildState(null, m, 'run-1', '2026-11-29T00:00:00Z', ['icon-frame']);
		expect(s.version).toBe('1');
		expect(s.lastSyncRunId).toBe('run-1');
		expect(s.lastSyncAt).toBe('2026-11-29T00:00:00Z');
		expect(s.manifestHash).toBe(hashManifest(m));
	});
});

describe('buildBaselineState', () => {
	it('sets every component to unknown/null, never in-sync', () => {
		const m = manifest();
		const s = buildBaselineState(m, 'run-1', '2026-11-29T00:00:00Z');
		for (const c of m.components) {
			expect(s.components[c.id]).toEqual({ lastSyncedAt: null, status: 'unknown' });
		}
		expect(s.manifestHash).toBe(hashManifest(m));
		expect(s.lastSyncRunId).toBe('run-1');
	});
});

describe('hashExactOp — confirmation anchor', () => {
	it('is deterministic and sha256-prefixed', () => {
		const op = { id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd', details: { file: 'styles.css' }, safetyRefused: false };
		const a = hashExactOp(op);
		const b = hashExactOp({ ...op });
		expect(a).toBe(b);
		expect(a).toMatch(/^sha256:[0-9a-f]{64}$/);
	});

	it('changes when the op content changes', () => {
		const base = { id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd' };
		expect(hashExactOp(base)).not.toBe(hashExactOp({ ...base, description: 'edited' }));
	});

	it('is exactly sha256 of the canonical JSON of the exact op', () => {
		const op = { id: 'op-1', type: 'mechanical', component: 'icon-frame', description: 'd' };
		const expected = `sha256:${createHash('sha256').update(canonicalJson(op)).digest('hex')}`;
		expect(hashExactOp(op)).toBe(expected);
	});
});

describe('buildAuditRecord', () => {
	const opIn = (decision: 'confirmed' | 'rejected' | 'pending' | 'not-proposed', refs = false): AuditOpInput => ({
		opId: 'op-1',
		type: 'mechanical',
		component: 'icon-frame',
		description: 'd',
		details: { file: 'styles.css' },
		decision,
		refusedBySafety: refs,
	});

	it('computes the op hash and flags refused-by-safety, never silently applied', () => {
		const rec = buildAuditRecord({
			runId: 'run-1',
			timestamp: '2026-11-29T00:00:00Z',
			direction: 'code-to-figma',
			outcome: 'applied',
			scope: ['icon-frame'],
			ops: [opIn('confirmed'), opIn('confirmed', true)],
		});
		expect(rec.version).toBe('1');
		expect(rec.runId).toBe('run-1');
		expect(rec.ops).toHaveLength(2);
		const [first, second] = rec.ops;
		expect(first?.hash).toMatch(/^sha256:/);
		expect(second?.refusedBySafety).toBe(true);
		expect(first?.decision).toBe('confirmed');
	});

	it('keys the hash over the exact op JSON, not over the hash field', () => {
		const rec = buildAuditRecord({
			runId: 'run-1', timestamp: '2026-11-29T00:00:00Z', direction: 'code-to-figma',
			outcome: 'applied', scope: ['icon-frame'], ops: [opIn('confirmed')],
		});
		const [op] = rec.ops;
		const expected = `sha256:${createHash('sha256').update(canonicalJson((() => { const { hash, ...rest } = op!; return rest; })())).digest('hex')}`;
		expect(op?.hash).toBe(expected);
	});
});
