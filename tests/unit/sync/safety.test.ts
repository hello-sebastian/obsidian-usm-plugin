import { describe, expect, it } from 'vitest';
import {
	checkBaselineFresh,
	checkConfirmationGate,
	checkOpSafety,
	checkPlanSafety,
	deriveRisk,
	type EditOp,
} from '../../../sync/domain/safety.ts';

function op(id: string, details: Record<string, unknown>, type: EditOp['type'] = 'mechanical'): EditOp {
	return { id, type, component: 'story', description: `op ${id}`, details };
}

describe('checkOpSafety — no-delete', () => {
	it('refuses a delete op unconditionally (R-7)', () => {
		const r = checkOpSafety(op('op-1', { op: 'delete' }));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('no-delete');
	});

	it('refuses a redraw op unconditionally (R-7)', () => {
		const r = checkOpSafety(op('op-1', { op: 'redraw' }));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('no-delete');
	});

	it('refuses delete ops even when marked figma-mutation', () => {
		const r = checkOpSafety(op('op-1', { op: 'delete' }, 'figma-mutation'));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('no-delete');
	});
});

describe('checkOpSafety — in-place-edits-only', () => {
	it.each(['edit-variant', 'set-variable', 'update-variant-metadata', 'publish-library-update'])(
		'allows the Figma-side op "%s"',
		(kind) => {
			const r = checkOpSafety(op('op-1', { op: kind }, 'figma-mutation'));
			expect(r.refused).toBe(false);
		},
	);

	it.each(['insert', 'delete-component', 're-create', 'anything-else'])(
		'refuses a non-allowed Figma-side op "%s"',
		(kind) => {
			const r = checkOpSafety(op('op-1', { op: kind }, 'figma-mutation'));
			expect(r.refused).toBe(true);
			expect(r.rule).toBe('in-place-edits-only');
		},
	);

	it('refuses a Figma-side op with no declared kind', () => {
		const r = checkOpSafety(op('op-1', {}, 'figma-mutation'));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('in-place-edits-only');
	});

	it('does not apply in-place-edits-only to code-side mechanical ops', () => {
		const r = checkOpSafety(op('op-1', { file: 'styles.css', line: 12 }, 'mechanical'));
		expect(r.refused).toBe(false);
	});
});

describe('checkOpSafety — no-token-system-replacement', () => {
	it('refuses a Figma op replacing the token contract', () => {
		const r = checkOpSafety(op('op-1', { op: 'replace-token-system' }, 'figma-mutation'));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('no-token-system-replacement');
	});

	it('allows an op extending the token system', () => {
		const r = checkOpSafety(op('op-1', { op: 'extend-token-system' }, 'figma-mutation'));
		expect(r.refused).toBe(false);
	});
});

describe('checkOpSafety — no-instance-overwrite', () => {
	it('refuses ops overwriting existing instances', () => {
		const r = checkOpSafety(op('op-1', { op: 'overwrite-instance' }, 'figma-mutation'));
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('no-instance-overwrite');
	});
});

describe('checkPlanSafety', () => {
	it('refuses an empty plan', () => {
		const r = checkPlanSafety([]);
		expect(r.refused).toBe(true);
	});

	it('refuses the plan and flags every op when any op is refused', () => {
		const ops: EditOp[] = [
			op('op-1', { file: 'styles.css', line: 12 }),
			op('op-2', { op: 'delete' }),
		];
		const r = checkPlanSafety(ops);
		expect(r.refused).toBe(true);
		expect(r.firstRefusedOpId).toBe('op-2');
	});

	it('passes a plan of clean ops', () => {
		const r = checkPlanSafety([op('op-1', { file: 'styles.css' })]);
		expect(r.refused).toBe(false);
		expect(r.firstRefusedOpId).toBeNull();
	});
});

describe('checkConfirmationGate', () => {
	it('refuses when --confirm is missing (E-12)', () => {
		const r = checkConfirmationGate(undefined, 'sha256:abc');
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('confirmation-gate');
	});

	it('refuses when --confirm is empty (E-12)', () => {
		const r = checkConfirmationGate('', 'sha256:abc');
		expect(r.refused).toBe(true);
	});

	it('refuses on hash mismatch (E-13)', () => {
		const r = checkConfirmationGate('sha256:dead', 'sha256:abc');
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('confirmation-gate');
	});

	it('passes on an exact hash match', () => {
		const r = checkConfirmationGate('sha256:abc', 'sha256:abc');
		expect(r.refused).toBe(false);
	});
});

describe('checkBaselineFresh', () => {
	it('refuses when the manifest changed since the plan was computed (E-8)', () => {
		const r = checkBaselineFresh('sha256:new', 'sha256:old');
		expect(r.refused).toBe(true);
		expect(r.rule).toBe('fresh-baseline-required');
	});

	it('refuses when the plan carries no manifestHash', () => {
		const r = checkBaselineFresh('sha256:a', undefined);
		expect(r.refused).toBe(true);
	});

	it('passes when hashes match', () => {
		const r = checkBaselineFresh('sha256:a', 'sha256:a');
		expect(r.refused).toBe(false);
	});
});

describe('deriveRisk', () => {
	it('low for mechanical-only ops', () => {
		expect(deriveRisk([op('op-1', { file: 'styles.css' })])).toBe('low');
	});

	it('medium for token-contract extension', () => {
		expect(deriveRisk([op('op-1', { op: 'extend-token-system' }, 'figma-mutation')])).toBe('medium');
	});

	it('high for any Figma-side in-place edit', () => {
		expect(deriveRisk([op('op-1', { op: 'edit-variant' }, 'figma-mutation')])).toBe('high');
	});

	it('never downgrades below what the ops warrant', () => {
		const ops = [
			op('op-1', { file: 'styles.css' }),
			op('op-2', { op: 'edit-variant' }, 'figma-mutation'),
		];
		expect(deriveRisk(ops)).toBe('high');
	});
});
