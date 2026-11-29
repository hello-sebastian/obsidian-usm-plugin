#!/usr/bin/env node
/**
 * `sync/scripts/report.ts` — deterministic drift report CLI (US1, FR-013).
 *
 *   node sync/scripts/report.ts --manifest <path> --state <path> --figma <file>
 *
 * Prints contract stdout drift report. READ-ONLY (never writes manifest/state).
 * stdout only; logs → stderr. NEVER reads Figma itself — metadata enters as a
 * JSON file produced session-side. exit 0 valid report (incl. fresh:false) /
 * 1 validation / 2 missing-or-malformed input (E-18) / 3 unexpected. `--help`.
 */
import { computeDrift, type FigmaMetadata, type SyncState } from '../domain/drift.ts';
import { isErr, syncError } from '../domain/errors.ts';
import { resolveCodePaths, validateManifest, type Manifest } from '../domain/manifest.ts';
import { listFiles, loadJsonFile, resolveRepoRoot } from '../lib/io.ts';

function usage(): string {
	return 'usage: node sync/scripts/report.ts --manifest <path> --state <path> --figma <file>';
}

function parseArgs(argv: string[]): { manifest?: string; state?: string; figma?: string; help: boolean } {
	const out: { manifest?: string; state?: string; figma?: string; help: boolean } = { help: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--help' || a === '-h') out.help = true;
		else if (a === '--manifest') out.manifest = argv[++i];
		else if (a === '--state') out.state = argv[++i];
		else if (a === '--figma') out.figma = argv[++i];
	}
	return out;
}

function emit(obj: unknown): void {
	process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function failInput(detail: string): number {
	emit({ ok: false, error: syncError('missing-input', detail) });
	return 2;
}

function validateSyncState(raw: unknown): SyncState | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const s = raw as Record<string, unknown>;
	if (s.version !== '1') return null;
	if (s.lastSyncRunId !== null && typeof s.lastSyncRunId !== 'string') return null;
	if (s.lastSyncAt !== null && typeof s.lastSyncAt !== 'string') return null;
	if (typeof s.manifestHash !== 'string') return null;
	if (typeof s.components !== 'object' || s.components === null || Array.isArray(s.components)) return null;
	return raw as SyncState;
}

function validateFigmaMetadata(raw: unknown): FigmaMetadata | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const m = raw as Record<string, unknown>;
	if (typeof m.fileKey !== 'string' || typeof m.nodeId !== 'string') return null;
	if (!Array.isArray(m.components) || m.components.length === 0) return null; // E-18
	for (const c of m.components) {
		if (typeof c !== 'object' || c === null) return null;
		const comp = c as Record<string, unknown>;
		if (typeof comp.nodeId !== 'string' || comp.nodeId === '') return null;
		if (typeof comp.name !== 'string') return null;
	}
	return raw as FigmaMetadata;
}

function main(): number {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (!args.manifest || !args.state || !args.figma) {
		return failInput(usage()); // missing required argument (incl. E-18 no metadata)
	}

	const repoRoot = resolveRepoRoot(undefined);

	// manifest
	const manifestInput = loadJsonFile(args.manifest);
	if (isErr(manifestInput)) return failInput(manifestInput.error.detail);
	const existingFiles = listFiles(repoRoot);
	const mv = validateManifest(manifestInput.value, { repoRoot, existingFiles });
	if (!mv.ok || !mv.manifest) {
		return failInput(`invalid manifest: ${mv.errors.map((e) => e.detail).join('; ')}`);
	}
	const manifest: Manifest = mv.manifest;

	// sync-state
	const stateInput = loadJsonFile(args.state);
	if (isErr(stateInput)) return failInput(stateInput.error.detail);
	const syncState = validateSyncState(stateInput.value);
	if (!syncState) return failInput(`invalid sync-state (invalid-state): ${args.state}`);

	// Figma metadata (session-supplied file; E-18)
	const figmaInput = loadJsonFile(args.figma);
	if (isErr(figmaInput)) return failInput(figmaInput.error.detail);
	const figmaMetadata = validateFigmaMetadata(figmaInput.value);
	if (!figmaMetadata) return failInput(`missing/empty Figma metadata (missing-metadata E-18): ${args.figma}`);

	const report = computeDrift(manifest, syncState, figmaMetadata, {
		codePathResolver: (c) => resolveCodePaths(c.codePaths, existingFiles).length > 0,
	});

	emit(report);
	return 0;
}

try {
	process.exit(main());
} catch (e) {
	const msg = e instanceof Error ? e.message : 'unexpected error';
	process.stderr.write(`${msg}\n`);
	emit({ ok: false, error: { code: 'internal', detail: 'unexpected error' } });
	process.exit(3);
}
