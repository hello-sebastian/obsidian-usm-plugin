#!/usr/bin/env node
/**
 * `sync/scripts/validate.ts` — deterministic validation CLI (US1, FR-013).
 *
 *   node sync/scripts/validate.ts --manifest <path> --styles <path>
 *
 * Prints contract stdout JSON `{ ok, errors[], warnings[], manifestValid, stylesOk }`.
 * stdout only; logs → stderr. NEVER reads Figma. exit 0 clean / 1 validation /
 * 2 missing-or-malformed input / 3 unexpected. `--help`.
 */
import { isErr } from '../domain/errors.ts';
import { validateManifest } from '../domain/manifest.ts';
import { checkStylesCss, type TokenViolation } from '../domain/tokens.ts';
import { listFiles, loadJsonFile, readTextFile, resolveRepoRoot } from '../lib/io.ts';

interface ValidationOutput {
	version: '1';
	ok: boolean;
	errors: unknown[];
	warnings: unknown[];
	manifestValid: boolean;
	stylesOk: boolean;
}

function usage(): string {
	return 'usage: node sync/scripts/validate.ts --manifest <path> --styles <path>';
}

function parseArgs(argv: string[]): { manifest?: string; styles?: string; help: boolean } {
	const out: { manifest?: string; styles?: string; help: boolean } = { help: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--help' || a === '-h') out.help = true;
		else if (a === '--manifest') out.manifest = argv[++i];
		else if (a === '--styles') out.styles = argv[++i];
	}
	return out;
}

function emit(out: ValidationOutput): void {
	process.stdout.write(`${JSON.stringify(out)}\n`);
}

function main(): number {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (!args.manifest || !args.styles) {
		emit({ version: '1', ok: false, errors: [{ kind: 'missing-input', detail: usage() }], warnings: [], manifestValid: false, stylesOk: false });
		return 2;
	}

	const repoRoot = resolveRepoRoot(undefined);

	// --- manifest ---
	const manifestInput = loadJsonFile(args.manifest);
	if (isErr(manifestInput)) {
		emit({ version: '1', ok: false, errors: [{ file: args.manifest, kind: manifestInput.error.code, detail: manifestInput.error.detail }], warnings: [], manifestValid: false, stylesOk: false });
		return 2;
	}

	const existingFiles = listFiles(repoRoot);
	const mv = validateManifest(manifestInput.value, { repoRoot, existingFiles });
	const manifestErrors = mv.errors.map((e) => ({ file: args.manifest, kind: 'invalid-manifest', detail: e.detail }));
	// findings (missing-code-path, duplicate-node-id) never break the schema — they surface as warnings
	const manifestFindings = mv.findings.map((e) => ({ file: args.manifest, kind: e.code, detail: e.detail }));

	// --- styles ---
	const stylesInput = readTextFile(args.styles);
	if (isErr(stylesInput)) {
		emit({ version: '1', ok: false, errors: [{ file: args.styles, kind: stylesInput.error.code, detail: stylesInput.error.detail }], warnings: manifestFindings, manifestValid: mv.ok, stylesOk: false });
		return 2;
	}
	const styleViolations: TokenViolation[] = checkStylesCss(stylesInput.value, { file: args.styles });

	const errors: unknown[] = [...manifestErrors, ...styleViolations];
	const stylesOk = styleViolations.length === 0;
	// zero-matching code-path globs are blocking (quickstart Scenario 1); duplicates are informational-only
	const blocking = mv.findings.some((e) => e.code === 'missing-code-path');
	const ok = mv.ok && stylesOk && !blocking;

	emit({ version: '1', ok, errors, warnings: manifestFindings, manifestValid: mv.ok, stylesOk });
	return ok ? 0 : 1;
}

try {
	process.exit(main());
} catch (e) {
	const msg = e instanceof Error ? e.message : 'unexpected error';
	process.stderr.write(`${msg}\n`);
	emit({ version: '1', ok: false, errors: [{ kind: 'internal', detail: 'unexpected error' }], warnings: [], manifestValid: false, stylesOk: false });
	process.exit(3);
}

