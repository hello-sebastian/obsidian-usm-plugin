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
6. The comparison stage derives the component's classes from the rendered markup when the preview renders (root classes only); otherwise from `compareExtractor` (falling back to `extractor`). The per-entry page render also shows:
   - a **nested-elements inventory** (default variant) — the captured structure inside the component (name, kind, depth, captured props), honestly listed. Nested instances/components are recorded as instances with a stop note and never descended. This is NOT a CSS-class mapping.
   - a **per-variant parameter inventory** (component sets) — one `<details>` panel per captured variant holding that variant's captured Figma-side root parameters; the default variant is open. Live preview still renders only the default variant; the panels never imply a fabricated variant render.
   - a **capture note** (`note`) rendered verbatim when the metadata carries one.

7. Build the page (D-3) — a **zero-component manifest produces a valid page** (header + empty entry list + explicit `zero components` marker, exit 0) — write atomically via `sync/lib/io.ts`'s `writeAtomic(path, content)` (temp + rename in the output directory).
8. On write/rename failure or any unrecoverable error → exit non-zero, report, and **do not overwrite an existing good page** (FR-004/FR-059).
9. Print one JSON summary to stdout: `{ status: "ok", out, entries, warnings, staleCount, mismatchCount, unknownCount, previewErrors }`.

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

## Fixture contract (preview stage)

Each entry in the preview map (`sync/scripts/catalog-preview-map.json`) carries:

| Field | Type | Notes |
|---|---|---|
| `module` | string | the component's render site (e.g. `src/ui/board-renderer.ts`) |
| `export` | string | the renderer or factory (e.g. `BoardRenderer`) |
| `fixture` | object | a **checked-in, synthetic, deterministic** fixture: fixed timestamp `2026-01-01T00:00:00Z`, no `Date.now()`, no vault content; the fixture shape is a property of the per-project fixture adapter (`sync/scripts/fixture-adapters.ts`), not of the runner. Absent/invalid fixture → `preview-unavailable` with `reason: "missing-fixture"` |
| `extractor` | string \| null | the selector to extract — the outermost element the user sees (e.g. `.usm-header-cell--activity`), never a contained sub-element. `null` → the entry is a honest `preview-unavailable` (`reason: "no-extractor"`) |
| `compareExtractor` | string \| null | optional — the selector to use for the comparison-stage code-side extraction when the preview is unavailable (markup absent). Falls back to `extractor`; `null` → no code-side comparison rows |
| `variantSelectors` | object | per-variant selectors (default empty — no component exposes a stable recorded variant selector beyond the default render) |
| `inlineCap` | number | ≤ 4 |
| `fallbackReason` | string | reason surfaced when the entry cannot render |

Hard rules:

- The runner (`sync/scripts/catalog-runner.ts`) is **project-agnostic**: it owns render →
  extract → sanitize → honest states, and never imports the project's render code. All
  project knowledge (fixture shape, module, wiring) lives in the fixture adapter(s) — one per
  project, injectable for tests. A second project proves the seam by injecting its own adapters;
  no other fixture is injectable.
- Inert handlers: rendered components carry `onAddStory`/`onAddHierarchy`/`onAddRelease` (and any
  equivalent) as inert callbacks — the buttons render and are visible, never fired.
- Honest icons: `setIcon` renders the matching glyph (lucide-style stroke, same family as
  Obsidian's built-in set) for the icons the plugin uses (`plus`, `chevron-down`,
  `chevron-right`), so the preview shows the real glyph and the CSS sizing rules fire. Icons
  outside that set stay an honest labeled `usm-stub-icon` placeholder — the stub has no icon
  set beyond those, never a fabricated glyph.
- Extraction is whole-cell-context: extract the cell the user sees, with real link context
  (`headerLinks`) so hover/link affordances stay reachable in the preview. The default
  comparison scope is the rendered root element — the component's own declarations; contained
  sub-element classes stay in the live preview.

## Honest markers (defaults, never suppressed)

| Marker | Meaning |
|---|---|
| `preview-unavailable` | the entry cannot render — carries a real reason (`no-extractor`, `missing-fixture`, runtime reason); never a drawn placeholder look-alike |
| `unmapped` | a component absent from the manifest (code-side) — honestly reported, never invented |
| `missing-code-path` | the manifest's declared code path is absent from the working tree |
| `missing-in-figma` | a code-side property Figma does not declare — honest, never matched by guessing |
| `screenshot-missing` | no screenshot captured — honest reason, never a broken `<img>` |

The markers are the contract: a component may degrade to any of them, never to a fabricated
state. `data-status`/`data-verdict` in the output page mirror them verbatim.
