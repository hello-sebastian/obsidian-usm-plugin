# Contract: Catalog Script CLI (`sync/scripts/catalog.ts`)

**Version**: 1.0
**Spec ref**: FR-001..064, US 7, SC-005/SC-008/SC-012

## Inputs

| Input | Path / Flag | Required | Notes |
|---|---|---|---|
| Manifest | `--manifest <path>` (default `design-system.map.json`) | yes | must be a valid manifest (004 contract) |
| State | `--state <path>` (default `sync-state.json`) | yes | must be a valid state (004 contract) |
| Figma metadata | `--figma <path>` (optional) | no | session-side JSON; absent → all Figma-side values `unknown` |
| Preview map | `--preview-map <path>` (default `sync/scripts/catalog-preview-map.json`) | yes | catalog-specific config |
| Output dir | `--out <dir>` (default `docs/design-system-catalog`) | no | page written here |

## Behavior

1. Validate inputs; on invalid input (missing file, malformed JSON, invalid manifest, invalid state, invalid preview-map) → exit non-zero with `{ "status": "error", "error": { code, message } }` on stdout and no page write.
2. Read `styles.css` (the only fs read beyond the inputs).
3. Render each component via the preview stage (jsdom harness — `sync/scripts/catalog-runner.ts` bundled by esbuild at generation time, imported dynamically); never fail the page for a single component's preview failure — the entry degrades (`preview-error`/`renders-nothing`/`preview-unavailable`; a missing/undeclared fixture is `preview-unavailable` with `reason: "missing-fixture"`). Recursion: a preview that itself renders a cataloged component is shown as static markup (depth cap 1); nested-component failure is contained per entry.
4. Extract code-side styles for each component (R-4).
5. Compare with Figma-side parameters (R-7) — parameter list = union of code-side and Figma-side, sorted alphabetically by name; `unknown` when metadata is absent or lacks parameters. Recompute drift via the 004 pure `computeDrift` (same inputs the skill passes) — never re-implemented; when metadata is absent, fall back to an honest local rule (`fresh = hashManifest(manifest) === syncState.manifestHash`, per-component status from sync-state.json, `manifest-hash-mismatch` when `!fresh`, Figma side `unknown` with reason "metadata not passed"). Never invent timestamp-based staleness.
6. Build the page (D-3) — a **zero-component manifest produces a valid page** (header + empty entry list + explicit `zero components` marker, exit 0) — write atomically via `sync/lib/io.ts`'s `writeAtomic(path, content)` (temp + rename in the output directory).
7. On write/rename failure or any unrecoverable error → exit non-zero, report, and **do not overwrite an existing good page** (FR-004/FR-059).
8. Print one JSON summary to stdout: `{ status: "ok", out, entries, warnings, staleCount, mismatchCount, unknownCount, previewErrors }`.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Page generated and written |
| 1 | Missing/invalid input (manifest, state, preview-map, styles.css) |
| 2 | Unrecoverable write/rename failure (existing page untouched) |
| 3 | Preview stage crashed to make the page unwritable (existing page untouched) |

## JSON contract

- **stdout**: single JSON object as above (exit 0) or `{ "status": "error", "error": { code, message } }` (non-zero). Never writes partial page content to stdout.
- **stderr**: human-readable errors (progress report only; never required for logic).
- **exit 0**: page exists at `<out>/index.html`; valid JSON summary on stdout.

## Atomicity rules

- Temp file: `<out>/.index.html.<tmp>` written, then renamed to `<out>/index.html`.
- The output directory is created if absent (fresh repo state).
- The rename is the only existence guarantee — an interrupted generation never leaves a partial page.
- No prior page is overwritten on failure; a degraded (but valid) page is only written when its status is `ok` and the page is fully assembled.

## Determinism rules

- Output is byte-identical except the isolated `generated-at` field (FR-003/FR-062/SC-008/SC-013).
- No other time, clock, env, hostname, or absolute paths in the page.
- Manifest order canonical; metadata-only/code-only entries sorted by id.
- `generated-at` is computed once at generation start and embedded only in the clearly-marked header region.
