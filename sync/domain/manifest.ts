/**
 * `sync/domain/manifest.ts` — pure schema validation, normalization, glob
 * resolution, and hashing for `design-system.map.json`.
 *
 * No fs / no network: the caller (io layer) supplies the repo file list.
 * Identity is keyed by stable `id`, never Figma node id (E-17); `figmaNodeId`
 * non-empty string or `null` (Button, SC-003); unknown `version` refuses with
 * a migration message (E-22); duplicates reported, never merged (E-7).
 */
import { createHash } from 'node:crypto';
import { syncError, type SyncError } from './errors.ts';

export const MANIFEST_VERSION = '1';
export type SyncStatus = 'in-sync' | 'out-of-date' | 'unmapped' | 'unknown';
export type VariantKind = 'icon' | 'size' | 'fill' | 'active' | 'state';
export type VariantCoverage = 'full' | 'partial' | 'none';

const SYNC_STATUSES: readonly SyncStatus[] = ['in-sync', 'out-of-date', 'unmapped', 'unknown'];
const VARIANT_KINDS: readonly VariantKind[] = ['icon', 'size', 'fill', 'active', 'state'];
const VARIANT_COVERAGES: readonly VariantCoverage[] = ['full', 'partial', 'none'];

export interface VariantAxis {
	readonly kind: VariantKind;
	readonly axis: string;
	readonly values: readonly string[];
	readonly figmaAxisIds: readonly string[];
	readonly codeRepresentation: string;
}

export interface Duplicate {
	readonly nodeId: string;
	readonly pairedWith?: string;
	readonly note?: string;
}

export interface ComponentEntry {
	readonly id: string;
	readonly name: string;
	readonly figmaNodeId: string | null;
	readonly codePaths: readonly string[];
	readonly variants: readonly VariantAxis[];
	readonly variantCoverage: VariantCoverage;
	readonly syncStatus: SyncStatus;
	readonly lastSyncedAt: string | null;
	readonly duplicates?: readonly Duplicate[];
	readonly notes?: string | null;
}

export interface Manifest {
	readonly version: string;
	readonly updatedAt: string;
	readonly components: readonly ComponentEntry[];
}

export interface ManifestValidation {
	readonly ok: boolean;
	readonly manifest?: Manifest;
	readonly errors: readonly SyncError[];
	/** Non-fatal findings (e.g. `missing-code-path`, `duplicate-node-id`); never silently accepted. */
	readonly findings: readonly SyncError[];
}

export interface ValidateOptions {
	/** repo root the globs resolve against (informational; listing is done by caller). */
	readonly repoRoot?: string;
	/** repo-relative file list to resolve globs against; omit to skip resolution checks. */
	readonly existingFiles?: readonly string[];
}

export function isSyncStatus(v: unknown): v is SyncStatus {
	return typeof v === 'string' && (SYNC_STATUSES as readonly string[]).includes(v);
}

export function isIso8601(v: unknown): v is string {
	if (typeof v !== 'string' || v.trim() === '') return false;
	// strict ISO-8601 datetime (or date); reject loose forms
	if (!/^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?([Zz]|[+-]\d{2}:?\d{2})?)?$/.test(v)) return false;
	return !Number.isNaN(Date.parse(v));
}

function isNonEmptyString(v: unknown): v is string {
	return typeof v === 'string' && v.trim() !== '';
}

/** Convert a glob to a RegExp. Supports `**`, `*`, `?`. */
export function globToRegExp(glob: string): RegExp {
	let re = '';
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === '*') {
			if (glob[i + 1] === '*') {
				// `**` (optionally followed by `/`) matches any number of path segments
				while (glob[i + 1] === '*') i++;
				if (glob[i + 1] === '/') {
					i++;
					re += '(?:.*/)?';
				} else {
					re += '.*';
				}
			} else {
				re += '[^/]*';
			}
		} else if (c === '?') {
			re += '[^/]';
		} else if ('.+^${}()|[]\\'.includes(c ?? '')) {
			re += `\\${c}`;
		} else {
			re += c;
		}
	}
	return new RegExp(`^${re}$`);
}

export function matchGlob(glob: string, filePath: string): boolean {
	return globToRegExp(glob).test(filePath);
}

/** Pure resolution of globs against a provided repo-relative file list. */
export function resolveCodePaths(globs: readonly string[], files: readonly string[]): string[] {
	const matches = new Set<string>();
	for (const glob of globs) {
		for (const f of files) {
			if (matchGlob(glob, f)) matches.add(f);
		}
	}
	return [...matches].sort();
}

function normalizeDuplicates(raw: unknown): Duplicate[] | undefined {
	if (raw === undefined) return undefined;
	if (!Array.isArray(raw)) return undefined;
	const out: Duplicate[] = [];
	for (const d of raw) {
		if (typeof d !== 'object' || d === null) continue;
		const nodeId = (d as { nodeId?: unknown }).nodeId;
		if (!isNonEmptyString(nodeId)) continue;
		const entry: { nodeId: string; pairedWith?: string; note?: string } = { nodeId };
		const pairedWith = (d as { pairedWith?: unknown }).pairedWith;
		const note = (d as { note?: unknown }).note;
		if (isNonEmptyString(pairedWith)) entry.pairedWith = pairedWith;
		if (isNonEmptyString(note)) entry.note = note;
		out.push(entry);
	}
	return out;
}

export function validateManifest(raw: unknown, opts: ValidateOptions = {}): ManifestValidation {
	const errors: SyncError[] = [];
	const findings: SyncError[] = [];

	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
		return { ok: false, errors: [syncError('invalid-manifest', 'manifest must be a JSON object')], findings };
	}
	const obj = raw as Record<string, unknown>;

	if (obj.version !== MANIFEST_VERSION) {
		const v = obj.version;
		errors.push(
			syncError(
				'invalid-manifest',
				v === undefined
					? `missing "version"; expected "${MANIFEST_VERSION}"`
					: `unknown manifest version ${JSON.stringify(v)}; refusing — a migration is required (expected "${MANIFEST_VERSION}")`, // E-22
			),
		);
	}

	if (!isIso8601(obj.updatedAt)) {
		errors.push(syncError('invalid-manifest', '"updatedAt" must be ISO-8601'));
	}

	if (!Array.isArray(obj.components) || obj.components.length === 0) {
		errors.push(syncError('invalid-manifest', '"components" must be a non-empty array'));
		return { ok: false, errors, findings };
	}

	const components: ComponentEntry[] = [];
	const ids = new Set<string>();
	const nodeIdOwners = new Map<string, string[]>();

	(obj.components as unknown[]).forEach((cRaw, index) => {
		const where = `components[${index}]`;
		if (typeof cRaw !== 'object' || cRaw === null || Array.isArray(cRaw)) {
			errors.push(syncError('invalid-manifest', `${where} must be an object`));
			return;
		}
		const c = cRaw as Record<string, unknown>;

		const id = c.id;
		if (!isNonEmptyString(id)) {
			errors.push(syncError('invalid-manifest', `${where}.id must be a non-empty string`));
		} else if (ids.has(id)) {
			errors.push(syncError('invalid-manifest', `duplicate component id "${id}"; ids must be unique (E-17)`));
		} else {
			ids.add(id);
		}
		const compId = isNonEmptyString(id) ? id : `${where}`;

		if (!isNonEmptyString(c.name)) {
			errors.push(syncError('invalid-manifest', `${where}.name must be a non-empty string`));
		}

		let figmaNodeId: string | null = null;
		if (c.figmaNodeId === null) {
			figmaNodeId = null;
		} else if (isNonEmptyString(c.figmaNodeId)) {
			figmaNodeId = c.figmaNodeId;
		} else {
			errors.push(syncError('invalid-manifest', `${where}.figmaNodeId must be a non-empty string or null`));
		}
		if (figmaNodeId !== null) {
			nodeIdOwners.set(figmaNodeId, [...(nodeIdOwners.get(figmaNodeId) ?? []), compId]);
		}

		const codePathsRaw = c.codePaths;
		let codePaths: string[] = [];
		if (!Array.isArray(codePathsRaw) || codePathsRaw.length === 0 || !codePathsRaw.every(isNonEmptyString)) {
			errors.push(syncError('invalid-manifest', `${where}.codePaths must be a non-empty array of globs`));
		} else {
			codePaths = codePathsRaw;
			if (opts.existingFiles) {
				const resolved = resolveCodePaths(codePaths, opts.existingFiles);
				if (resolved.length === 0) {
					findings.push(syncError('missing-code-path', `${where}: no codePaths glob resolves to a real file (${codePaths.join(', ')}); out-of-date, never an invented path`)); // E-3
				}
			}
		}

		const variantCoverage = c.variantCoverage;
		if (!VARIANT_COVERAGES.includes(variantCoverage as VariantCoverage)) {
			errors.push(syncError('invalid-manifest', `${where}.variantCoverage must be full|partial|none`));
		}

		const variantsRaw = c.variants;
		const variants: VariantAxis[] = [];
		if (!Array.isArray(variantsRaw)) {
			errors.push(syncError('invalid-manifest', `${where}.variants must be an array`));
		} else {
			variantsRaw.forEach((vRaw, vi) => {
				const vwhere = `${where}.variants[${vi}]`;
				if (typeof vRaw !== 'object' || vRaw === null) {
					errors.push(syncError('invalid-manifest', `${vwhere} must be an object`));
					return;
				}
				const v = vRaw as Record<string, unknown>;
				if (!VARIANT_KINDS.includes(v.kind as VariantKind)) {
					errors.push(syncError('invalid-manifest', `${vwhere}.kind must be one of ${VARIANT_KINDS.join('|')}`));
				}
				if (!isNonEmptyString(v.axis)) {
					errors.push(syncError('invalid-manifest', `${vwhere}.axis must be a non-empty string`));
				}
				const values = v.values;
				if (!Array.isArray(values) || values.length === 0 || !values.every(isNonEmptyString)) {
					errors.push(syncError('invalid-manifest', `${vwhere}.values must be a non-empty array of strings`));
				}
				const figmaAxisIds = v.figmaAxisIds;
				if (!Array.isArray(figmaAxisIds) || !figmaAxisIds.every((x) => typeof x === 'string')) {
					errors.push(syncError('invalid-manifest', `${vwhere}.figmaAxisIds must be an array (may be [])`));
				}
				if (!isNonEmptyString(v.codeRepresentation)) {
					errors.push(syncError('invalid-manifest', `${vwhere}.codeRepresentation must be a non-empty string`));
				}
				variants.push({
					kind: v.kind as VariantKind,
					axis: (v.axis as string) ?? '',
					values: (Array.isArray(values) ? values.filter(isNonEmptyString) : []),
					figmaAxisIds: (Array.isArray(figmaAxisIds) ? figmaAxisIds.filter((x): x is string => typeof x === 'string') : []),
					codeRepresentation: (v.codeRepresentation as string) ?? '',
				});
			});
			// variants[] non-empty unless coverage is "none"
			if (variantsRaw.length === 0 && variantCoverage !== 'none') {
				errors.push(syncError('invalid-manifest', `${where}.variants must be non-empty unless variantCoverage is "none"`));
			}
		}

		if (!isSyncStatus(c.syncStatus)) {
			errors.push(syncError('invalid-manifest', `${where}.syncStatus must be in-sync|out-of-date|unmapped|unknown`));
		}

		let lastSyncedAt: string | null = null;
		if (c.lastSyncedAt === null) {
			lastSyncedAt = null;
		} else if (isIso8601(c.lastSyncedAt)) {
			lastSyncedAt = c.lastSyncedAt;
		} else {
			errors.push(syncError('invalid-manifest', `${where}.lastSyncedAt must be ISO-8601 or null`));
		}

		const duplicates = normalizeDuplicates(c.duplicates);

		components.push({
			id: isNonEmptyString(id) ? id : '',
			name: isNonEmptyString(c.name) ? c.name : '',
			figmaNodeId,
			codePaths,
			variants,
			variantCoverage: (VARIANT_COVERAGES.includes(variantCoverage as VariantCoverage) ? variantCoverage : 'none') as VariantCoverage,
			syncStatus: (isSyncStatus(c.syncStatus) ? c.syncStatus : 'unknown'),
			lastSyncedAt,
			...(duplicates !== undefined ? { duplicates } : {}),
			...(c.notes !== undefined ? { notes: (c.notes as string | null) ?? null } : {}),
		});
	});

	// duplicate figmaNodeId across components → finding, unless noted in duplicates[] (E-7)
	const notedDuplicateNodes = new Set<string>();
	for (const c of components) for (const d of c.duplicates ?? []) notedDuplicateNodes.add(d.nodeId);
	for (const [nodeId, owners] of nodeIdOwners) {
		if (owners.length > 1 && !notedDuplicateNodes.has(nodeId)) {
			findings.push(syncError('duplicate-node-id', `figmaNodeId "${nodeId}" shared by ${owners.join(', ')}; reported, never merged (E-7)`));
		}
	}

	const manifest: Manifest = { version: obj.version as string, updatedAt: obj.updatedAt as string, components };
	return { ok: errors.length === 0, manifest: errors.length === 0 ? manifest : undefined, errors, findings };
}

/** sha256 over canonical JSON (sorted keys), `sha256:`-prefixed. Stable across formatting. */
export function hashManifest(manifest: Manifest): string {
	return `sha256:${createHash('sha256').update(canonicalJson(manifest)).digest('hex')}`;
}

export function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`);
	return `{${entries.join(',')}}`;
}
