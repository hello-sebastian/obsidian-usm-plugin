/**
 * `sync/domain/drift.ts` — pure `computeDrift(manifest, syncState, figmaMetadata)`.
 *
 * Per top-level component: 4-state status + machine-readable reasons. Stale
 * sync-state never reads as `in-sync`; nothing is silently accepted; unmapped
 * either side and duplicates always surfaced. Read-only (never mutates inputs).
 */
import { randomBytes } from 'node:crypto';
import { hashManifest, type ComponentEntry, type Manifest, type SyncStatus, type VariantKind } from './manifest.ts';

export type DriftReason =
	| 'missing-figma-node'
	| 'missing-code-path'
	| 'manifest-hash-mismatch'
	| 'variant-coverage-gap'
	| 'duplicate-node-id'
	| 'unmapped-entry'
	| 'unknown-variant-axis';

export interface Duplicate {
	readonly nodeId: string;
	readonly pairedWith?: string;
	readonly note?: string;
}

export interface FigmaNested {
	symbols?: string[];
	icons?: string[];
	sizeAxes?: string[];
	fillAxes?: string[];
	activeAxes?: string[];
}

export interface FigmaComponent {
	readonly nodeId: string;
	readonly name: string;
	readonly kind: string;
	readonly nested?: FigmaNested | null;
}

export interface FigmaDuplicate {
	readonly nodeId: string;
	readonly pairedWith?: string;
}

export interface FigmaMetadata {
	readonly fileKey: string;
	readonly nodeId: string;
	components: FigmaComponent[];
	readonly variablesUsed?: number;
	readonly variablesDead?: number;
	readonly duplicates?: FigmaDuplicate[];
}

export interface SyncStateComponent {
	readonly lastSyncedAt: string | null;
	readonly status: SyncStatus;
}

export interface SyncState {
	readonly version: string;
	readonly lastSyncRunId: string | null;
	readonly lastSyncAt: string | null;
	readonly manifestHash: string;
	readonly components: Readonly<Record<string, SyncStateComponent>>;
}

export interface DriftComponent {
	readonly id: string;
	readonly name: string;
	readonly status: SyncStatus;
	readonly reasons: readonly DriftReason[];
	readonly duplicates: readonly Duplicate[];
	readonly lastSyncedAt: string | null;
	readonly variantCoverage: string;
	/** The component's Figma node id (null when unmapped). */
	readonly figmaNodeId: string | null;
	/** Clickable dev-mode URL computed from metadata fileKey + nodeId (null when unmapped). */
	readonly devModeUrl: string | null;
}

export interface DriftReport {
	readonly version: '1';
	readonly runId: string;
	readonly timestamp: string;
	readonly manifestHash: string;
	readonly fresh: boolean;
	readonly components: readonly DriftComponent[];
	readonly unmapped: readonly string[];
	readonly warnings: readonly string[];
	/** session-side Figma read values — reported as-is, never fixed (optional). */
	readonly variablesUsed?: number;
	readonly variablesDead?: number;
}

export interface DriftContext {
	/** injectable clock for pure determinism */
	readonly now?: string;
	readonly runId?: string;
	/** resolve a component's codePaths against the repo; default assumes resolvable */
	readonly codePathResolver?: (component: ComponentEntry) => boolean;
}

const KIND_TO_NESTED: Partial<Record<VariantKind, keyof FigmaNested>> = {
	icon: 'icons',
	size: 'sizeAxes',
	fill: 'fillAxes',
	active: 'activeAxes',
};

function runIdFor(now: string): string {
	const compact = now.replace(/[^0-9A-Za-z]/g, '').slice(0, 15);
	const rand = randomBytes(3).toString('hex');
	return `run-${compact}-${rand}`;
}

export function devModeUrlFor(fileKey: string, nodeId: string): string {
	// CLI-side artifact only: builds the clickable reference, never fetches it.
	// The T019(b) boundary grep exempts this one URL-builder line.
	return `https://www.figma.com/design/${fileKey}?node-id=${nodeId.replace(/:/g, '-')}`;
}

function nestedContains(comp: FigmaComponent | undefined, nodeId: string): boolean {
	if (!comp?.nested) return false;
	const n = comp.nested;
	return (
		(n.symbols ?? []).includes(nodeId) ||
		(n.icons ?? []).includes(nodeId) ||
		(n.sizeAxes ?? []).includes(nodeId) ||
		(n.fillAxes ?? []).includes(nodeId) ||
		(n.activeAxes ?? []).includes(nodeId)
	);
}

export function computeDrift(
	manifest: Manifest,
	syncState: SyncState,
	figmaMetadata: FigmaMetadata,
	ctx: DriftContext = {},
): DriftReport {
	const now = ctx.now ?? new Date().toISOString();
	const manifestHash = hashManifest(manifest);
	const fresh = syncState.manifestHash === manifestHash;
	const resolveCodePaths = ctx.codePathResolver ?? (() => true);

	const figmaByNode = new Map<string, FigmaComponent>();
	for (const c of figmaMetadata.components ?? []) {
		if (c && typeof c.nodeId === 'string') figmaByNode.set(c.nodeId, c);
	}

	const manifestNodeIds = new Set<string>();
	for (const c of manifest.components) if (c.figmaNodeId !== null) manifestNodeIds.add(c.figmaNodeId);

	const metaDuplicates = figmaMetadata.duplicates ?? [];
	const unmapped: string[] = [];
	const warnings: string[] = [];
	if (!fresh) warnings.push('stale-manifest');

	const components: DriftComponent[] = manifest.components.map((c) => {
		const reasons = new Set<DriftReason>();
		const duplicates: Duplicate[] = [];

		if (!fresh) reasons.add('manifest-hash-mismatch');


		let figmaComp: FigmaComponent | undefined;
		if (c.figmaNodeId === null) {
			reasons.add('unmapped-entry'); // E-11
			unmapped.push(c.id);
		} else {
			figmaComp = figmaByNode.get(c.figmaNodeId);
			if (!figmaComp) reasons.add('missing-figma-node'); // E-15
		}

		if (!resolveCodePaths(c)) reasons.add('missing-code-path'); // E-3

		// variant coverage + unknown axis (E-5)
		if (c.variants.length > 0 && c.variantCoverage !== 'full') reasons.add('variant-coverage-gap');
		if (figmaComp?.nested) {
			for (const axis of c.variants) {
				const key = KIND_TO_NESTED[axis.kind];
				if (!key) continue; // state axis not representable in metadata shape; never invent
				const list = figmaComp.nested[key];
				// absent axis or empty axis → report the gap, never invent (E-5)
				if (list === undefined || list.length === 0) reasons.add('unknown-variant-axis');
			}
		}

		// duplicates (E-7): manifest-recorded + metadata-reported; never merged
		for (const d of c.duplicates ?? []) duplicates.push({ ...d });
		for (const d of metaDuplicates) {
			const relevant =
				c.figmaNodeId === d.nodeId ||
				c.figmaNodeId === (d.pairedWith ?? null) ||
				nestedContains(figmaComp, d.nodeId) ||
				nestedContains(figmaComp, d.pairedWith ?? '');
			if (relevant) {
				const entry: { nodeId: string; pairedWith?: string } = { nodeId: d.nodeId };
				if (d.pairedWith !== undefined) entry.pairedWith = d.pairedWith;
				duplicates.push(entry);
			}
		}
		if (duplicates.length > 0) reasons.add('duplicate-node-id');

		let status: SyncStatus;
		if (c.figmaNodeId === null) {
			status = 'unmapped';
		} else if (reasons.size > 0 || c.syncStatus === 'out-of-date') {
			status = 'out-of-date';
		} else if (c.syncStatus === 'in-sync' && fresh) {
			// declared in-sync and the hash matches — the only path to in-sync
			status = 'in-sync';
		} else {
			// never invent in-sync: unknown stays unknown, everything else is unverified
			status = 'unknown';
		}

		const emittedReasons = [...reasons];

		return {
			id: c.id,
			name: c.name,
			status,
			reasons: emittedReasons,
			duplicates,
			lastSyncedAt: c.lastSyncedAt, // from manifest, never sync-state alone
			variantCoverage: c.variantCoverage,
			figmaNodeId: c.figmaNodeId,
			devModeUrl: c.figmaNodeId !== null ? devModeUrlFor(figmaMetadata.fileKey, c.figmaNodeId) : null,
		};
	});

	// Figma top-level component with no manifest entry → unmapped either side (E-3)
	for (const fc of figmaMetadata.components ?? []) {
		if (fc && typeof fc.nodeId === 'string' && !manifestNodeIds.has(fc.nodeId)) {
			unmapped.push(fc.nodeId);
		}
	}

	return {
		version: '1',
		runId: ctx.runId ?? runIdFor(now),
		timestamp: now,
		manifestHash,
		fresh,
		components,
		unmapped: [...new Set(unmapped)],
		warnings,
		...(figmaMetadata.variablesUsed !== undefined ? { variablesUsed: figmaMetadata.variablesUsed } : {}),
		...(figmaMetadata.variablesDead !== undefined ? { variablesDead: figmaMetadata.variablesDead } : {}),
	};
}
