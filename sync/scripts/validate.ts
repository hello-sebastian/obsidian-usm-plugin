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
import { emitJson, parseCliArgs } from '../lib/cli.ts';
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

function main(): number {
	const { values, help } = parseCliArgs(process.argv.slice(2), ['--manifest', '--styles']);
	if (help) {
		process.stdout.write(`${usage()}\n`);
		return 0;
	}
	if (!values.manifest || !values.styles) {
		emitJson({ version: '1', ok: false, errors: [{ kind: 'missing-input', detail: usage() }], warnings: [], manifestValid: false, stylesOk: false });
		return 2;
	}

	const repoRoot = resolveRepoRoot(undefined);

	// --- manifest ---
	const manifestInput = loadJsonFile(values.manifest);
	if (isErr(manifestInput)) {
		emitJson({ version: '1', ok: false, errors: [{ file: values.manifest, kind: manifestInput.error.code, detail: manifestInput.error.detail }], warnings: [], manifestValid: false, stylesOk: false });
		return 2;
	}

	const existingFiles = listFiles(repoRoot);
	const mv = validateManifest(manifestInput.value, { repoRoot, existingFiles });
	const manifestErrors = mv.errors.map((e) => ({ file: values.manifest, kind: 'invalid-manifest', detail: e.detail }));
	// findings (missing-code-path, duplicate-node-id) never break the schema — they surface as warnings
	const manifestFindings = mv.findings.map((e) => ({ file: values.manifest, kind: e.code, detail: e.detail }));

	// --- styles ---
	const stylesInput = readTextFile(values.styles);
	if (isErr(stylesInput)) {
		emitJson({ version: '1', ok: false, errors: [{ file: values.styles, kind: stylesInput.error.code, detail: stylesInput.error.detail }], warnings: manifestFindings, manifestValid: mv.ok, stylesOk: false });
		return 2;
	}
	const styleViolations: TokenViolation[] = checkStylesCss(stylesInput.value, { file: values.styles });

	const errors: unknown[] = [...manifestErrors, ...styleViolations];
	const stylesOk = styleViolations.length === 0;
	// zero-matching code-path globs are blocking (quickstart Scenario 1); duplicates are informational-only
	const blocking = mv.findings.some((e) => e.code === 'missing-code-path');
	const ok = mv.ok && stylesOk && !blocking;

	emitJson({ version: '1', ok, errors, warnings: manifestFindings, manifestValid: mv.ok, stylesOk });
	return ok ? 0 : 1;
}

try {
	process.exit(main());
} catch (e) {
	const msg = e instanceof Error ? e.message : 'unexpected error';
	process.stderr.write(`${msg}\n`);
	emitJson({ version: '1', ok: false, errors: [{ kind: 'internal', detail: 'unexpected error' }], warnings: [], manifestValid: false, stylesOk: false });
	process.exit(3);
}
