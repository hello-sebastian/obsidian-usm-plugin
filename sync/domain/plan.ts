/**
 * `sync/domain/plan.ts` — pure edit-plan builder + confirmation-gate check.
 *
 * The plan is the artifact the user reviews before any apply. `planHash` is
 * sha256 over the exact plan shown to the user (everything except planHash
 * itself) — the confirmation anchor. Intent is user-supplied and verbatim;
 * risk and safetyVerdict are computed by the deterministic layer, never
 * downgraded by it. No fs, no network, no Figma access.
 */
import { createHash, randomBytes } from 'node:crypto';
import { err, ok, syncError, type Result } from './errors.ts';
import { canonicalJson, hashManifest, type Manifest } from './manifest.ts';
import { checkOpSafety, deriveRisk, type EditOp } from './safety.ts';

export type IntentDirection = 'code-to-figma' | 'figma-to-code' | 'read-only';

export interface EditIntent {
	readonly direction: IntentDirection;
	readonly summary: string;
}

export interface PlannedOp extends EditOp {
	readonly safetyRefused: boolean;
}

export interface EditPlan {
	readonly version: '1';
	readonly runId: string;
	readonly planHash: string;
	readonly manifestHash: string;
	readonly ops: readonly PlannedOp[];
	readonly safetyVerdict: 'pass' | 'refused';
	readonly risk: 'low' | 'medium' | 'high';
	readonly intent: EditIntent;
}

const INTENT_DIRECTIONS = new Set(['code-to-figma', 'figma-to-code', 'read-only']);

export function isValidIntent(raw: unknown): raw is EditIntent {
	if (typeof raw !== 'object' || raw === null) return false;
	const i = raw as Record<string, unknown>;
	return (
		typeof i.direction === 'string' &&
		INTENT_DIRECTIONS.has(i.direction) &&
		typeof i.summary === 'string' &&
		i.summary.trim().length > 0
	);
}

function runIdFor(now: string): string {
	const compact = now.replace(/[^0-9A-Za-z]/g, '').slice(0, 15);
	return `run-${compact}-${randomBytes(3).toString('hex')}`;
}

/** Hash of the exact plan JSON shown to the user (everything except planHash). */
export function computePlanHash(plan: Omit<EditPlan, 'planHash'> & { planHash?: string }): string {
	const { planHash: _ignored, ...rest } = plan;
	return `sha256:${createHash('sha256').update(canonicalJson(rest)).digest('hex')}`;
}

/** Mechanical re-check: hash the plan as loaded and compare to its anchor. */
export function verifyPlanHash(plan: EditPlan): boolean {
	if (typeof plan.planHash !== 'string' || plan.planHash === '') return false;
	return computePlanHash(plan) === plan.planHash;
}

export function buildPlan(input: {
	intent: EditIntent;
	ops: readonly EditOp[];
	manifest: Manifest;
	runId?: string;
	now?: string;
}): Result<EditPlan> {
	if (!isValidIntent(input.intent)) {
		return err(syncError('invalid-intent', 'invalid intent: direction must be code-to-figma|figma-to-code|read-only and summary non-empty'));
	}

	const now = input.now ?? new Date().toISOString();
	const runId = input.runId ?? runIdFor(now);
	const manifestHash = hashManifest(input.manifest);

	const safetyRefused = input.ops.some((o) => checkOpSafety(o).refused) || input.ops.length === 0;
	// A refused plan is unusable — every op is flagged, nothing is trusted.
	const ops: PlannedOp[] = input.ops.map((o) =>
		safetyRefused ? { ...o, safetyRefused: true } : { ...o, safetyRefused: checkOpSafety(o).refused },
	);
	const safetyVerdict: 'pass' | 'refused' = safetyRefused ? 'refused' : 'pass';
	const risk = deriveRisk(input.ops);

	const planWithoutHash: Omit<EditPlan, 'planHash'> = {
		version: '1',
		runId,
		manifestHash,
		ops,
		safetyVerdict,
		risk,
		intent: input.intent,
	};
	const plan: EditPlan = { ...planWithoutHash, planHash: computePlanHash(planWithoutHash) };
	return ok(plan);
}
