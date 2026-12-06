/**
 * `sync/domain/audit.ts` — pure sync-state + audit-record construction.
 *
 * State construction is the manifest-update side of the apply step (C6 —
 * `design-system.map.json` is written only by apply.ts). Audit records are
 * the append-only evidence trail (E-21 — never overwritten, never merged).
 * No fs, no network, no Figma access; hashing is the confirmation anchor.
 */
import { createHash } from 'node:crypto';
import type { SyncState } from './drift.ts';
import { canonicalJson, hashManifest, type Manifest, type SyncStatus } from './manifest.ts';

// ---------------------------------------------------------------------------
// State construction (overwrite-for-confirmed-apply semantics, E-8)
// ---------------------------------------------------------------------------

/** Manifest entry updates mirror the state: scoped entries in-sync, rest unchanged. */
export function setAppliedInManifest(manifest: Manifest, scope: string[], now: string): Manifest {
	const scoped = new Set(scope);
	return {
		...manifest,
		components: manifest.components.map((c) =>
			scoped.has(c.id) ? { ...c, syncStatus: 'in-sync', lastSyncedAt: now } : c,
		),
	};
}

/** Manifest baseline: every entry back to unknown/null — nothing is in-sync (L3). */
export function setBaselineInManifest(manifest: Manifest): Manifest {
	return {
		...manifest,
		components: manifest.components.map((c) => ({ ...c, syncStatus: 'unknown', lastSyncedAt: null })),
	};
}

/** Fresh baseline state: every component unknown/null; never carries in-sync. */
export function buildBaselineState(manifest: Manifest, runId: string, now: string): SyncState {
	return {
		version: '1',
		lastSyncRunId: runId,
		lastSyncAt: now,
		manifestHash: hashManifest(manifest),
		components: Object.fromEntries(
			manifest.components.map((c) => [c.id, { lastSyncedAt: null, status: 'unknown' }]),
		),
	};
}

/**
 * Confirmed-apply state (E-8): scoped components → in-sync at `now`,
 * unrelated entries preserved verbatim from the previous state (never invented).
 * Components absent from the previous state land as unknown/null.
 */
export function buildState(
	prev: SyncState | null,
	manifest: Manifest,
	runId: string,
	now: string,
	scope: string[],
): SyncState {
	const scoped = new Set(scope);
	const components: Record<string, { lastSyncedAt: string | null; status: SyncStatus }> = {};
	for (const c of manifest.components) {
		if (scoped.has(c.id)) {
			components[c.id] = { lastSyncedAt: now, status: 'in-sync' };
			continue;
		}
		const prevEntry = prev?.components[c.id];
		components[c.id] = prevEntry ? { ...prevEntry } : { lastSyncedAt: null, status: 'unknown' };
	}
	return {
		version: '1',
		lastSyncRunId: runId,
		lastSyncAt: now,
		manifestHash: hashManifest(manifest),
		components,
	};
}

// ---------------------------------------------------------------------------
// Audit records (append-only — see io.ts for the write side, E-21)
// ---------------------------------------------------------------------------

export type AuditRunDirection = 'figma-to-code' | 'code-to-figma' | 'read-only';
export type AuditOutcome = 'applied' | 'pending-user-decision' | 'rejected' | 'failed';
export type AuditDecision = 'confirmed' | 'rejected' | 'pending' | 'not-proposed';
export type AuditOpType = 'mechanical' | 'judgment' | 'figma-mutation' | 'manifest-update' | 'audit-only';

export interface AuditOpInput {
	readonly opId: string;
	readonly type: AuditOpType;
	readonly component: string;
	readonly description: string;
	readonly details?: Record<string, unknown>;
	readonly decision: AuditDecision;
	readonly refusedBySafety: boolean;
}

export interface AuditOp extends AuditOpInput {
	readonly hash: string;
}

export interface AuditRecord {
	readonly version: '1';
	readonly runId: string;
	readonly timestamp: string;
	readonly direction: AuditRunDirection;
	readonly outcome: AuditOutcome;
	readonly scope: readonly string[];
	readonly ops: readonly AuditOp[];
}

/** The confirmation anchor: sha256 of the exact op JSON — the thing the user reviewed. */
export function hashExactOp(op: Record<string, unknown>): string {
	return `sha256:${createHash('sha256').update(canonicalJson(op)).digest('hex')}`;
}

/**
 * Build a run record: every op carries its hash (the confirmation anchor) and
 * is never silently applied — refused-by-safety ops are flagged, never dropped.
 * Hash is computed here, never trusted from input.
 */
export function buildAuditRecord(input: {
	runId: string;
	timestamp: string;
	direction: AuditRunDirection;
	outcome: AuditOutcome;
	scope: readonly string[];
	ops: readonly AuditOpInput[];
}): AuditRecord {
	const ops: AuditOp[] = input.ops.map((op) => {
		const exact: Record<string, unknown> = {
			opId: op.opId,
			type: op.type,
			component: op.component,
			description: op.description,
			decision: op.decision,
			refusedBySafety: op.refusedBySafety,
			...(op.details !== undefined ? { details: op.details } : {}),
		};
		return { ...op, hash: hashExactOp(exact) };
	});
	return {
		version: '1',
		runId: input.runId,
		timestamp: input.timestamp,
		direction: input.direction,
		outcome: input.outcome,
		scope: [...input.scope],
		ops,
	};
}
