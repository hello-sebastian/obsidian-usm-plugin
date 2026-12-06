import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPlan, computePlanHash, isValidIntent, verifyPlanHash, type EditIntent } from '../../../sync/domain/plan.ts';
import { hashManifest, type Manifest } from '../../../sync/domain/manifest.ts';
import type { EditOp } from '../../../sync/domain/safety.ts';

const manifest = (): Manifest => JSON.parse(readFileSync('tests/helpers/sync/manifest-valid.json', 'utf8')) as Manifest;

const intent: EditIntent = { direction: 'code-to-figma', summary: 'Apply the ops' };

function cleanOp(id: string): EditOp {
	return { id, type: 'mechanical', component: 'icon-frame', description: `op ${id}`, details: { file: 'styles.css' } };
}

describe('buildPlan', () => {
	it('builds a passing plan for clean ops', () => {
		const r = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1', now: '2026-11-29T00:00:00Z' });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value.version).toBe('1');
		expect(r.value.runId).toBe('run-1');
		expect(r.value.safetyVerdict).toBe('pass');
		expect(r.value.risk).toBe('low');
		expect(r.value.manifestHash).toBe(hashManifest(manifest()));
		expect(r.value.ops).toHaveLength(1);
		expect(r.value.ops[0]?.safetyRefused).toBe(false);
		expect(r.value.planHash).toMatch(/^sha256:[0-9a-f]{64}$/);
	});

	it('refuses an empty plan', () => {
		const r = buildPlan({ intent, ops: [], manifest: manifest(), runId: 'run-1', now: '2026-11-29T00:00:00Z' });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value.safetyVerdict).toBe('refused');
		expect(r.value.ops).toHaveLength(0);
	});

	it('refuses a plan containing a safety-refused op, flags every op, and stays unusable', () => {
		const ops: EditOp[] = [
			cleanOp('op-1'),
			{ id: 'op-2', type: 'mechanical', component: 'icon-frame', description: 'delete', details: { op: 'delete' } },
		];
		const r = buildPlan({ intent, ops, manifest: manifest(), runId: 'run-1', now: '2026-11-29T00:00:00Z' });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value.safetyVerdict).toBe('refused');
		expect(r.value.ops.every((o) => o.safetyRefused === true)).toBe(true);
	});

	it('never invents an intent — a missing/invalid intent is a refusal, not a default', () => {
		const bad = buildPlan({ intent: { direction: 'not-a-direction', summary: '' } as unknown as EditIntent, ops: [cleanOp('op-1')], manifest: manifest() });
		expect(bad.ok).toBe(false);
		if (bad.ok) return;
		expect(bad.error.code).toBe('invalid-intent');
	});

	it('never invents an intent from the ops — intent is copied verbatim', () => {
		const custom = { direction: 'figma-to-code' as const, summary: 'move classes from figma' };
		const r = buildPlan({ intent: custom, ops: [cleanOp('op-1')], manifest: manifest() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value.intent).toEqual(custom);
	});

	it('risk is surfaced from the ops, never downgraded', () => {
		const ops: EditOp[] = [{ id: 'op-1', type: 'figma-mutation', component: 'icon-frame', description: 'edit variant', details: { op: 'edit-variant' } }];
		const r = buildPlan({ intent, ops, manifest: manifest() });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value.risk).toBe('high');
	});

	it('is deterministic — same input, same planHash', () => {
		const a = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1', now: '2026-11-29T00:00:00Z' });
		const b = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1', now: '2026-11-29T00:00:00Z' });
		expect(a.ok && b.ok).toBe(true);
		if (a.ok && b.ok) expect(a.value.planHash).toBe(b.value.planHash);
	});
});

describe('verifyPlanHash — confirmation-gate anchor (E-13)', () => {
	it('passes on an untouched plan', () => {
		const r = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1' });
		if (!r.ok) throw new Error('expected ok');
		expect(verifyPlanHash(r.value)).toBe(true);
	});

	it('refuses when any field was edited after hashing', () => {
		const r = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1' });
		if (!r.ok) throw new Error('expected ok');
		const plan = r.value;
		for (const field of ['risk', 'runId', 'manifestHash', 'safetyVerdict'] as const) {
			const tampered = { ...plan, [field]: 'tampered' };
			expect(verifyPlanHash(tampered)).toBe(false);
		}
		const tamperedOp = { ...plan, ops: [{ ...plan.ops[0]!, description: 'edited' }] };
		expect(verifyPlanHash(tamperedOp)).toBe(false);
	});

	it('refuses when the intent was edited after hashing', () => {
		const r = buildPlan({ intent, ops: [cleanOp('op-1')], manifest: manifest(), runId: 'run-1' });
		if (!r.ok) throw new Error('expected ok');
		const tampered = { ...r.value, intent: { ...r.value.intent, summary: 'different' } };
		expect(verifyPlanHash(tampered)).toBe(false);
	});
});
