import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	hashManifest,
	matchGlob,
	resolveCodePaths,
	validateManifest,
	type Manifest,
} from '../../../sync/domain/manifest.ts';

const REPO_ROOT = process.cwd();
const FIXTURE = join(REPO_ROOT, 'tests/helpers/sync/manifest-valid.json');
const validRaw = (): unknown => JSON.parse(readFileSync(FIXTURE, 'utf8'));

function component(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		id: 'x',
		name: 'X',
		figmaNodeId: '1:1',
		codePaths: ['src/ui/story-card.ts'],
		variants: [{ kind: 'state', axis: 'State', values: ['A'], figmaAxisIds: [], codeRepresentation: 'class' }],
		variantCoverage: 'partial',
		syncStatus: 'unknown',
		lastSyncedAt: null,
		...overrides,
	};
}

const existingFiles = ['src/ui/story-card.ts', 'src/ui/board-renderer.ts', 'src/domain/types.ts', 'styles.css'];

describe('validateManifest', () => {
	it('accepts the valid 8-entry fixture', () => {
		const r = validateManifest(validRaw(), { repoRoot: REPO_ROOT });
		expect(r.ok).toBe(true);
		expect(r.manifest?.components).toHaveLength(8);
	});

	it('refuses unknown version with a migration message (E-22)', () => {
		const raw = validRaw() as { version: string };
		raw.version = '2';
		const r = validateManifest(raw, { repoRoot: REPO_ROOT });
		expect(r.ok).toBe(false);
		expect(r.errors.some((e) => e.code === 'invalid-manifest' && /migrat/i.test(e.detail))).toBe(true);
	});

	it('refuses missing version', () => {
		const raw = validRaw() as Record<string, unknown>;
		delete raw.version;
		expect(validateManifest(raw, { repoRoot: REPO_ROOT }).ok).toBe(false);
	});

	it('requires updatedAt ISO-8601', () => {
		const raw = validRaw() as { updatedAt: string };
		raw.updatedAt = 'not-a-date';
		expect(validateManifest(raw, { repoRoot: REPO_ROOT }).ok).toBe(false);
	});

	it('requires non-empty components array', () => {
		const raw = validRaw() as { components: unknown[] };
		raw.components = [];
		expect(validateManifest(raw, { repoRoot: REPO_ROOT }).ok).toBe(false);
	});

	it('id must be unique + non-empty (E-17 identity survives Figma renames; id is never a node id key)', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: 'a' }), component({ id: 'a' })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.ok).toBe(false);
		expect(r.errors.some((e) => /duplicate|unique/i.test(e.detail))).toBe(true);

		const empty = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: '' })] };
		expect(validateManifest(empty, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);
	});

	it('figmaNodeId is a non-empty string or null; null (Button) is valid, never an error', () => {
		const okNull = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: 'button', figmaNodeId: null, syncStatus: 'unmapped', variantCoverage: 'none', variants: [] })] };
		expect(validateManifest(okNull, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(true);

		const empty = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ figmaNodeId: '' })] };
		expect(validateManifest(empty, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);
	});

	it('invalid schema → ok:false, findings stay consistent, manifest is undefined (never a broken manifest)', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: 'x', syncStatus: 'great' })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.ok).toBe(false);
		expect(r.manifest).toBeUndefined();
	});

	it('codePaths required non-empty; zero glob matches → missing-code-path finding, never an invented path', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ codePaths: ['src/nope/**/*.ts'] })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.findings.some((f) => f.code === 'missing-code-path')).toBe(true);
		// schema itself is not broken by an unresolved glob
		expect(r.manifest).toBeDefined();

		const emptyPaths = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ codePaths: [] })] };
		expect(validateManifest(emptyPaths, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);
	});

	it('variant kind/axis/values validation; values non-empty; kind ∈ icon|size|fill|active|state', () => {
		const badKind = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ variants: [{ kind: 'weird', axis: 'X', values: ['a'], figmaAxisIds: [], codeRepresentation: 'x' }] })] };
		expect(validateManifest(badKind, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);

		const emptyValues = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ variants: [{ kind: 'size', axis: 'Size', values: [], figmaAxisIds: [], codeRepresentation: 'x' }] })] };
		expect(validateManifest(emptyValues, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);
	});

	it('syncStatus enum + lastSyncedAt ISO-8601-or-null', () => {
		const badStatus = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ syncStatus: 'great' })] };
		expect(validateManifest(badStatus, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);

		const badTs = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ lastSyncedAt: 'yesterday' })] };
		expect(validateManifest(badTs, { repoRoot: REPO_ROOT, existingFiles }).ok).toBe(false);
	});

	it('duplicate figmaNodeId across components → duplicate-node-id finding (unless noted in duplicates[]); never silently accepted (E-7)', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: 'a', figmaNodeId: '1:1' }), component({ id: 'b', figmaNodeId: '1:1' })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.findings.some((f) => f.code === 'duplicate-node-id')).toBe(true);
	});

	it('duplicate-node-id across components suppressed when the sharing is noted in duplicates[]', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ id: 'a', figmaNodeId: '1:1', duplicates: [{ nodeId: '1:1', note: 'intentional' }] }), component({ id: 'b', figmaNodeId: '1:1' })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.findings.some((f) => f.code === 'duplicate-node-id')).toBe(false);
	});

	it('duplicates[] entries reported, never merged or renamed', () => {
		const raw = { version: '1', updatedAt: '2026-11-28T21:05:12Z', components: [component({ duplicates: [{ nodeId: '25:2036', note: 'dup' }] })] };
		const r = validateManifest(raw, { repoRoot: REPO_ROOT, existingFiles });
		expect(r.ok).toBe(true);
		expect(r.manifest?.components[0]?.duplicates).toEqual([{ nodeId: '25:2036', note: 'dup' }]);
	});
});

describe('matchGlob', () => {
	it('exact match', () => expect(matchGlob('styles.css', 'styles.css')).toBe(true));
	it('single star', () => {
		expect(matchGlob('src/ui/*.ts', 'src/ui/story-card.ts')).toBe(true);
		expect(matchGlob('src/ui/*.ts', 'src/ui/sub/x.ts')).toBe(false);
	});
	it('double star', () => {
		expect(matchGlob('src/**/*.ts', 'src/domain/types.ts')).toBe(true);
		expect(matchGlob('src/**', 'src/domain/types.ts')).toBe(true);
		expect(matchGlob('src/**/*.ts', 'other/types.ts')).toBe(false);
	});
	it('question mark', () => expect(matchGlob('src/ui/?.ts', 'src/ui/a.ts')).toBe(true));
});

describe('resolveCodePaths', () => {
	it('resolves globs against the repo root; zero matches → empty', () => {
		expect(resolveCodePaths(['src/ui/*.ts'], existingFiles)).toContain('src/ui/story-card.ts');
		expect(resolveCodePaths(['nope/**'], existingFiles)).toEqual([]);
	});
});

describe('hashManifest', () => {
	it('stable sha256 over canonical JSON; changes when any field changes', () => {
		const m = validateManifest(validRaw(), { repoRoot: REPO_ROOT }).manifest as Manifest;
		const h1 = hashManifest(m);
		const h2 = hashManifest(m);
		expect(h1).toBe(h2);
		expect(h1).toMatch(/^sha256:[0-9a-f]{64}$/);
		const changed = { ...m, updatedAt: '2026-11-29T00:00:00Z' };
		expect(hashManifest(changed)).not.toBe(h1);
	});
});
