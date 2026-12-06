/**
 * `sync/domain/safety.ts` — pure safety rules for the sync layer (R-7).
 *
 * No fs, no network, no Figma access. Rules refuse by default; nothing here
 * can decide that an op is safe — it only reports whether the op is refused.
 *
 * Conventions for op payloads: Figma-side ops carry their canonical kind in
 * `details.op` (e.g. `'edit-variant'`). Code-side mechanical ops carry
 * file/line-style details with no kind and are never subject to Figma-side
 * rules (in-place-edits-only, instance-overwrite, token-replacement).
 */

export type SafetyRule =
	| 'no-delete'
	| 'in-place-edits-only'
	| 'no-token-system-replacement'
	| 'no-instance-overwrite'
	| 'confirmation-gate'
	| 'fresh-baseline-required';

export type OpType = 'mechanical' | 'judgment' | 'figma-mutation' | 'manifest-update' | 'audit-only';

export interface EditOp {
	readonly id: string;
	readonly type: OpType;
	readonly component: string;
	readonly description: string;
	readonly details?: Record<string, unknown>;
}

export interface SafetyVerdict {
	readonly refused: boolean;
	readonly rule: SafetyRule | null;
	readonly detail: string;
}

const DELETE_KINDS = new Set(['delete', 'redraw']);
const TOKEN_REPLACEMENT_KINDS = new Set(['replace-token-system']);
const INSTANCE_OVERWRITE_KINDS = new Set(['overwrite-instance', 'set-instance-value']);
const ALLOWED_FIGMA_KINDS = new Set([
	'edit-variant',
	'set-variable',
	'update-variant-metadata',
	'publish-library-update',
	// New tokens aliasing L2/L3 are allowed — extending the system, never rewriting it (R-7).
	'extend-token-system',
]);

function refuse(rule: SafetyRule, detail: string): SafetyVerdict {
	return { refused: true, rule, detail };
}
const PASS: SafetyVerdict = { refused: false, rule: null, detail: '' };

/** Decide whether a single op is allowed by the safety rules. */
export function checkOpSafety(op: EditOp): SafetyVerdict {
	const kind = typeof op.details?.op === 'string' ? op.details.op : undefined;

	if (kind !== undefined) {
		if (DELETE_KINDS.has(kind)) return refuse('no-delete', `op kind "${kind}" is never allowed`);
		if (TOKEN_REPLACEMENT_KINDS.has(kind)) return refuse('no-token-system-replacement', `op kind "${kind}" replaces the token contract`);
		if (INSTANCE_OVERWRITE_KINDS.has(kind)) return refuse('no-instance-overwrite', `op kind "${kind}" overwrites existing instances`);
		if (op.type === 'figma-mutation' && !ALLOWED_FIGMA_KINDS.has(kind)) {
			return refuse('in-place-edits-only', `op kind "${kind}" is not an allowed in-place Figma-side op`);
		}
		return PASS;
	}

	// Figma-side ops must declare a kind — anything undeclared is refused.
	if (op.type === 'figma-mutation') {
		return refuse('in-place-edits-only', 'figma-mutation op must declare details.op (e.g. "edit-variant")');
	}
	return PASS;
}

export interface PlanSafetyVerdict {
	readonly refused: boolean;
	readonly firstRefusedOpId: string | null;
	readonly rule: SafetyRule | null;
	readonly detail: string;
}

/** Whole-plan check: refuses on empty plans, otherwise flags the first refused op. */
export function checkPlanSafety(ops: readonly EditOp[]): PlanSafetyVerdict {
	if (ops.length === 0) {
		return { refused: true, firstRefusedOpId: null, rule: 'in-place-edits-only', detail: 'empty plan' };
	}
	for (const op of ops) {
		const r = checkOpSafety(op);
		if (r.refused) return { refused: true, firstRefusedOpId: op.id, rule: r.rule, detail: r.detail };
	}
	return { refused: false, firstRefusedOpId: null, rule: null, detail: '' };
}

/** Confirmation gate: --confirm must equal the hash of the exact plan on disk. */
export function checkConfirmationGate(confirmHash: string | undefined, expectedHash: string): SafetyVerdict {
	if (confirmHash === undefined || confirmHash === '') {
		return refuse('confirmation-gate', 'missing --confirm <plan-hash>');
	}
	if (confirmHash !== expectedHash) {
		return refuse('confirmation-gate', 'confirmation hash does not match the plan on disk');
	}
	return PASS;
}

/** Fresh-baseline-required: the manifest on disk must match the plan's recorded hash. */
export function checkBaselineFresh(currentManifestHash: string, planManifestHash: string | undefined): SafetyVerdict {
	if (planManifestHash === undefined) {
		return refuse('fresh-baseline-required', 'plan carries no manifestHash');
	}
	if (currentManifestHash !== planManifestHash) {
		return refuse('fresh-baseline-required', 'manifest changed since the plan was computed');
	}
	return PASS;
}

/**
 * Mechanical risk floor from the ops themselves — the layer never downgrades
 * below what the ops warrant: mechanical → low, token extension → medium,
 * any Figma-side in-place edit → high.
 */
export function deriveRisk(ops: readonly EditOp[]): 'low' | 'medium' | 'high' {
	let hasOtherFigma = false;
	let hasTokenExtension = false;
	for (const o of ops) {
		if (o.type !== 'figma-mutation') continue;
		if (o.details?.op === 'extend-token-system') hasTokenExtension = true;
		else hasOtherFigma = true;
	}
	if (hasOtherFigma) return 'high';
	if (hasTokenExtension) return 'medium';
	return 'low';
}
