# Tasks: Design System Catalog

**Input**: Design documents from `/specs/005-design-system-catalog/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Requested — spec FR-001..FR-064 + Constitution (TDD Red-Green-Refactor). Every `sync/domain/` module and every `sync/scripts/` CLI gets a failing-first unit or integration test. Tests are written and FAIL before the implementation exists — never in the same breath as the implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (e.g. US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- Repo-side tooling (not the plugin): `sync/` at the repository root, parallel to the 004 scripts
- Plugin (`src/`) is never imported by `sync/` and never references the catalog
- Tests: `tests/unit/sync/*.test.ts` (pure domain), `tests/integration/sync/*.test.ts` (script CLIs)
- Fixtures: `tests/helpers/sync/` (never the real repo state; never vault content)
- Output: `docs/design-system-catalog/` (git-tracked, dev artifact)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the toolchain and conventions the catalog will live in. Nothing new is scaffolded — the 004 layer already provides it.

- [X] T001 Verify the 005 toolchain and conventions cover the new layer — do NOT scaffold anything new. Scope discipline (FR-010): this layer adds no new catalog features beyond FR-001..FR-064 — no search UI, no multi-page nav, no editing, no versioning UI. Verify: `tsconfig.json` covers `sync/**` (`noEmit: true` + `allowImportingTsExtensions: true`); `vitest.config.ts` `include: ['tests/**/*.test.ts']` picks up the new `tests/unit/sync/catalog*.test.ts` and `tests/integration/sync/catalog.test.ts`; `node --version` is 26.x; no new dependencies are needed (Node built-ins + the already-present `esbuild`/`jsdom`/`vitest`); `.cache/` is already gitignored (004 T001); `docs/design-system-catalog/` is a new git-tracked output directory (created by the generator at run time — no placeholder needed in the repo until first generation). `tsc -noEmit` still passes (nothing to compile yet). Per plan.md "Project Structure" + "Technical Context".

---

## Phase 2: Foundational (Blocking Prerequisites for ALL user stories)

**Purpose**: Shared infrastructure every story depends on. MUST complete before any story work begins.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 [P] Add `writeAtomic(path, content)` to `sync/lib/io.ts` — the only fs boundary. Atomic temp-then-rename: write to a temp file in the SAME directory (e.g. `<file>.<tmp>`), then `renameSync` to the target; a failure (write or rename) returns an `errors.ts`-style `Result` failure, never a throw; the temp file is removed on any failure; a pre-existing file at the target is NEVER truncated or overwritten on failure (an interrupted generation must never leave a partial page or a corrupt page — FR-004/FR-059). Do NOT touch the read side of `io.ts`. Unit tests in `tests/unit/sync/io.test.ts`: successful write+rename; rename failure (e.g. existing target not overwritten + temp removed); write failure (disk error simulated); an absent destination directory is created by the caller, not by this helper. Per plan.md D-3/R-8 + contracts/catalog-cli.md "Atomicity rules". TDD: test file written first, fails, then implementation.

  - Cites: data-model.md E-9 (`entries`/`header` — the atomic-write path that delivers `CatalogPage` to `disk`).
- [X] T003 [P] Create `sync/scripts/catalog-preview-map.json` — the checked-in, explicit, reviewable preview config (the ONLY new catalog-specific input file — research R-2/R-3). Content: map-level `defaultInlineCap` (default `4`) + `fallbackReason` (default reason when a target cannot render), then `components` keyed by the 9 manifest ids from `design-system.map.json` (`story`, `chips`, `top-instance`, `task-column`, `icon-frame`, `release-header`, `release`, `add-button`, `button`); each entry: `module` (real source under `src/ui/` — e.g. `src/ui/story-card.ts` for story/chips, `src/ui/board-renderer.ts` for the header/release/column/button ids), `export` (e.g. `createStoryCard` for story/chips), `fixture` (a checked-in, synthetic, deterministic fixture per data-model E-11: a fixed `GridModel`/`StoryEntry`/variant context with a fixed timestamp `2026-01-01T00:00:00Z`, no `Date.now()`, no vault content), `extractor` (selector, e.g. `.usm-story-card`, `.usm-story-card-chips`), `variantSelectors` (per-variant selectors, e.g. `.usm-release-header--open`), `inlineCap` (≤ 4, default 4), and `fallbackReason` (used when the target cannot render — e.g. the `button` id, which is dialogs-based and requires the Obsidian `Modal` runtime → `preview-unavailable` with that reason, NEVER a look-alike or a silently substituted component). The exact `(module, selector)` pairing is a provisional plan-time target — implementation verifies it (T010); anything that fails to verify shows the honest `preview-unavailable` fallback, never a replacement. Per research.md R-2/R-3 + data-model.md E-10/E-11.

  - Cites: data-model.md E-10 (`components`/`defaultInlineCap`/`fallbackReason`) + E-11 (`module`/`export`/`fixture`/`extractor`/`variantSelectors`/`inlineCap`/`fallbackReason`).
- [X] T004 [P] Create the 005 fixture suite in `tests/helpers/sync/` — realistic, only-as-big-as-needed fixtures for the catalog (never the real repo state; never vault content):
  - `catalog-manifest.json` — the real 9-component manifest shape: `version`/`updatedAt`, `components[9]` (`story`, `chips`, `top-instance`, `task-column`, `icon-frame`, `release-header`, `release`, `add-button`, `button`); every entry has a unique non-empty `id`, a display `name`, `figmaNodeId` (string, `null` only when unmapped — never the real `204:462` body duplicated), `codePaths[]` globs resolving to ≥ 1 real repo file, `variants[]` (per-axis shape from `design-system.map.json` — e.g. icon-frame `icon` 20 values + `size`/`fill`/`active` at 2 values each, release-header/release/button `state` 2 values), `variantCoverage`, `syncStatus`, `lastSyncedAt`, `duplicates[]` (icon-frame's Chevron Backward `25:2036`/`25:2040` pair), `notes`/`duplicates` when present.
  - `catalog-state.json` — a fresh `sync-state.json` variant matching E-3 and the 004 contract exactly (`version` `"1"`, `lastSyncRunId` `string | null`, `lastSyncAt` `string | null` — NOT `lastUpdated`, which does not exist — `manifestHash: <sha256 of catalog-manifest.json at test time — the test computes it via `hashManifest` from `sync/domain/manifest.ts`, never by hand-copying from a real state file>`, `components{}` with per-component `{ status, lastSyncedAt }`).
  - `catalog-metadata.json` — session-side Figma metadata (E-4 shape): `{ fileKey, nodeId, components: [...] }` for at least the `story`, `chips` and `icon-frame` entries — each carrying `nodeId`/`name`/`kind`/`nested`, plus `parameters[]` (e.g. `{ name: "State", value: "default", mode: "default", provenance: "figma" }`, and a token-bound parameter `{ name: "color", value: "var(--text-normal)", token: "--text-normal", resolvedValue: "#111111" }`), `screenshot: { src: "screenshots/story.png", capturedAt, scale, size, variant, mode, hiddenLayers }`, and `devModeUrl`. The `button` entry carries `nodeId`/`name`/`kind`/`nested` ONLY — no `parameters`, no `screenshot`, no `devModeUrl` — the honest missing-metadata case (mirrors the real 004 fixture, whose 8 components carry none of these).
  - `styles-catalog.css` — a realistic styles.css sample for the catalog: `:root` custom-prop definitions (e.g. `--text-normal: #111111;`), class selectors matching the preview-map classes (`.usm-story-card`, `.usm-story-card-chips`, `.usm-header-inner`, `.usm-epic-column`, `.usm-release-header`, `.usm-release`, `.usm-add-btn`) with a mix of hex literals, `var(--…)` references, shorthand and longhand declarations, and one deliberately unparsed/unknown rule (an `@media` block containing a selector the parser will not understand — verifies the "unparsed rule listed, never dropped" behavior).
  All fixtures are committed (they are test evidence). No code may reference fixture contents beyond the contract shape; tests may not read the real 9-component repo state. Per contracts/catalog-cli.md + contracts/manifest.md + data-model.md E-1/E-3/E-4.

  - Cites: data-model.md E-1 (`id`/`name`/`figmaNodeId`/`codePaths[]`/`variants[]`/`variantCoverage`/`syncStatus`/`lastSyncedAt`/`duplicates[]`) + E-3 (`version`/`lastSyncRunId`/`lastSyncAt`/`manifestHash`/`components{}` status/lastSyncedAt) + E-4 (`parameters[]`/`screenshot`/`hiddenLayers`/`devModeUrl`) + research.md R-5 (session-side metadata: parameters[]/screenshot/devModeUrl — the Button deviation carries none).
**Checkpoint**: Foundation ready — user story implementation can now begin.

---

## Phase 3: User Story 1 - One-page complete catalog of the coded design system (Priority: P1) 🎯 MVP

**Goal**: A single generated page listing every top-level component exactly once, in a stable order, with stable anchors, one consistent entry template, explicit markers for every missing/unknown datum, and atomic regeneration.

**Independent Test**: Generate the page from a known component set; assert the set of listed component identities equals the set of components in the manifest; assert each appears once; assert a fixed component order across regenerations; assert output is one HTML file (plus referenced screenshot assets) — zero components silently omitted, zero duplicate entries (SC-001).

**FR coverage**: FR-001 (one page) · FR-005 (self-describing header) · FR-006 (template/anchors/markers) · FR-011 (every component once, stable order) · FR-012 (stable identity + collisions) · FR-013 (metadata: name/id/code location/Figma ref/variants/status) · FR-063 (machine-readable attributes) · FR-062 (canonical ordering) · SC-001/SC-006.

- [X] T005 [US1] Create `sync/domain/catalog.ts` — the pure page-model layer (zero fs/network — the catalog's only domain module): manifest order canonical (components in `design-system.map.json` order; code-only and metadata-only entries appended after manifest entries **sorted by id**, each labeled with its discovered status — FR-011/FR-062); stable identity (`id` from manifest, never derived from `name`); stable anchors (`id="component-<id>"` + `data-component-id="<id>"` — FR-012/FR-063); name-collision detection (display names that collide are reported as warnings, never merged); self-describing `<header>` object (what the page is, when generated — isolated `generatedAt`, what it is generated from — manifest/state/metadata provenance, the comparison/marker vocabulary, what is NOT verified); `CatalogEntry` building (E-1/E-5: `id`, `name`, `codeLocation` = verbatim `codePaths`, `productStatus` = `unknown` honestly (no such field exists), `variantCoverage` (`full`/`partial`/`none`) passed through verbatim and shown in the entry header/warnings (FR-014/R-14), `figmaReference` = `{ source/file, node/component id, authoritativeSide?, devModeUrl? }` or explicit `missing-figma-node`/`unmapped`, `warnings[]`, `order`); a `CatalogPage` model (E-9: `generatedAt`, `entries[]`, `warnings[]`, `header`); zero-component page model (valid page: header + empty entry list + explicit `zero components` marker). Unit tests in `tests/unit/sync/catalog.test.ts`: ordering (manifest order then id-sorted appended), name-collision warning, stable anchors, zero-component model valid, generated-at isolated to the header region (never in per-component content). Per plan.md D-3/D-4 + data-model.md E-5/E-9 + research.md R-11. TDD: failing test first.

  - Cites: data-model.md E-1 (`id`/`name`/`figmaNodeId`/`codePaths[]`/`variants[]`/`variantCoverage`/`syncStatus`/`lastSyncedAt`/`duplicates[]`/`notes`) + E-5 (`codeLocation`/`productStatus`/`figmaReference`/`order`/`warnings[]`) + E-9 (`generatedAt`/`entries[]`/`warnings[]`/`header`).
- [X] T006 [US1] HTML generation in `sync/domain/catalog.ts` (same file): the single self-contained page template — `<header>` (self-describing: what, when, from what, vocabulary, not-verified), `<nav aria-label="Components">` (stable anchor list), `<main>` with one `<section id="component-<id>" data-anchor="component-<id>" data-component-id="<id>" data-status="..." data-verdict="...">` per entry in fixed order; one consistent entry template (header / preview / comparison / screenshot / sync date+status / warnings — each region a placeholder region at this stage, filled by later stories); markers for missing/unknown/not-applicable cells (never blank cells); UTF-8, `\n` line endings, trailing newline, no absolute paths, no hostnames, no external network assets; byte-identical except the single isolated `generated-at` field (FR-003/FR-062/SC-008/SC-013); XSS safety — every component/note-derived string inserted as a text node (escaped), only generator-owned markup embedded; the page may contain the generator-owned chrome `<style>` block + the inlined plugin `styles.css` (R-10, the only permitted `<style>`), no `<script>`/`<iframe>`/event-handler attributes/`javascript:` URLs anywhere (FR-009); extracted preview sub-trees are sanitized first (catalog-output.md XSS section). Unit tests: markup-escaping test (a component name containing `<script>`/`&quot;` → escaped text node); no `<script>`/`<iframe>`/`on*=`/`javascript:` anywhere in the output (grep); page embeds only the chrome `<style>` + inlined `styles.css` (grep — no `<style>` from anywhere else); key section attributes present (`id`/`data-anchor`/`data-component-id`/`data-status`/`data-verdict`); zero-component marker present; two builds with identical inputs produce identical output except the isolated generated-at region; no absolute paths/hostnames/external references. Per plan.md D-3 + contracts/catalog-output.md + research.md R-13. TDD: failing test first.

  - Cites: data-model.md E-9 (`generatedAt`/`entries[]`/`warnings[]`/`header` — the byte-determinism contract) + catalog-output.md "Structure"/"Determinism"/"XSS".
- [X] T007 [US1] Create `sync/scripts/catalog.ts` — the thin CLI entry point (invoked only by the `usm-figma-sync` skill — never by `npm run`, never by the plugin): parse args (`--manifest <path>` default `design-system.map.json`, `--state <path>` default `sync-state.json`, `--figma <path>` optional, `--preview-map <path>` default `sync/scripts/catalog-preview-map.json`, `--out <dir>` default `docs/design-system-catalog`); load + validate inputs — manifest via the 004 `validateManifest()` (invalid → exit 1, no page write); sync-state via the 004 `validateSyncState()` shape (invalid → exit 1, no page write); preview-map schema (missing/malformed → exit 1); `styles.css` readable (missing → exit 1); never read Figma directly; never write any source file; assemble the page via `sync/domain/catalog.ts`; write atomically via `writeAtomic()` (failure → exit 2, existing good page untouched); an unrecoverable preview-stage failure (the runner bundle could not even build/import — distinct from per-entry `preview-error`, which degrades) → exit 3, existing good page untouched (catalog-cli.md exit codes); print one stdout JSON summary `{ status: "ok", out, entries, warnings, staleCount, mismatchCount, unknownCount, previewErrors }` — `staleCount`/`mismatchCount`/`unknownCount`/`previewErrors` are 0 until their stories wire them; zero-component manifest → valid page (header + empty list + `zero components` marker), exit 0; never writes partial page content to stdout. Integration tests in `tests/integration/sync/catalog.test.ts` (temp dir, NEVER the real repo): exit 0 happy path + stdout JSON shape + exactly one page + anchors; bad manifest → exit 1 + no new page + prior good page intact; invalid preview-map → exit 1; missing styles.css → exit 1; write failure (e.g. unwritable output dir) → exit 2 + existing page untouched; runner-bundle build failure → exit 3 + prior good page intact (no partial page); zero-component manifest → exit 0 + valid page. Per contracts/catalog-cli.md + plan.md D-3. TDD: integration test first.

  - Cites: contracts/catalog-cli.md "Behavior" steps 1–8 + data-model.md E-9 (`generatedAt`/`entries[]` — the written page).
**Checkpoint**: At this point, User Story 1 should be fully functional and independently testable — the one-page catalog skeleton (every component listed once, in order, with stable anchors, atomic write, zero-component handling, determinism).

---

## Phase 4: User Story 2 - Visual preview of the coded component (Priority: P1)

**Goal**: Every renderable entry shows a live visual preview of the real coded component, rendered in isolation, with honest per-entry fallbacks, in an XSS-safe sandbox, never re-rendered recursively.

**Independent Test**: For a known component, assert the preview region contains the rendered component output produced by the component itself; change a style in code, regenerate, assert the preview changes accordingly; assert the preview is not the Figma screenshot and not the Figma-side rendering (SC-002/SC-014).

**FR coverage**: FR-015 (nesting/recursion guard) · FR-016 (variants enumerated) · FR-017 (live preview from real coded component, labeled context) · FR-018 (every variant/state previewed or labeled equivalent, cap + "+N more" marker) · FR-019 (honest degradation, contained errors, `preview-unavailable`/`preview-error`/`renders-nothing`) · FR-020 (no mutation/sync/side effects, sandboxed read-only) · FR-021 (real applied styling, explicit theme/locale/reduced-motion, nondeterminism marked) · FR-022 (never evidence of match, not screenshot) · FR-061 (live from real coded component) · SC-002/SC-014.

- [X] T008 [US2] Create `sync/scripts/catalog-runner.ts` — the real-render preview runner (a NEW source file that the generator never imports directly — it is bundled by esbuild at generation time and imported dynamically): imports the real `src/ui/` render entry for the target components (e.g. `createStoryCard` from `src/ui/story-card.ts`); aliased onto the existing test stubs (`obsidian` → `tests/helpers/obsidian-stub.ts`, `tests/helpers/dom-patch.ts` patched onto jsdom's `HTMLElement.prototype` — the exact harness the integration tests use); bundled in-process via the esbuild JS API (`alias: { obsidian: 'tests/helpers/obsidian-stub.ts' }`), temp bundle written outside the repo (`os.tmpdir()`), imported dynamically, and deleted on exit (success or failure — never committed, never in `src/`). The runner renders the component with its recorded fixture (E-11) using a fixed fixture clock (`2026-01-01T00:00:00Z`) and no `Date.now()`/randomness anywhere; any component that still renders nondeterministically is flagged with a `nondeterministic` boolean — never claimed reproducible. Extract the component sub-tree by the recorded selector(s), sanitize before embedding (strip `<script>`/`<style>`/`<iframe>`/event-handler attributes/`javascript:` URLs), and return a `PreviewResult` (E-6: `state` = `rendered`/`preview-unavailable`/`preview-error`/`renders-nothing`, `nondeterministic`, `markup`, `reason`, `error`, `context`, `variants[]`) — a missing/undeclared fixture is `preview-unavailable` with `reason: "missing-fixture"` (never a fabricated preview). Recursion guard: a preview that itself renders a cataloged component is shown as static markup — max depth 1; a nested-component failure is contained per entry (cannot take down the outer entry or its siblings). NEVER executes on the plugin build; never imports the plugin's own build path. Unit tests in `tests/unit/sync/catalog-preview.test.ts` (jsdom): real render of a story-card fixture (markup non-empty + class present); sanitization (embedded `<script>`/`onclick=` stripped); recursion guard (nested cataloged component → static markup, not re-rendered); fallback chain (throwing renderer → `preview-error` contained; empty output → `renders-nothing`; no fixture → `preview-unavailable` with `reason: "missing-fixture"`; Button-style Modal-requiring component → `preview-unavailable`); nondeterministic component → `nondeterministic` flag set. Per plan.md D-2 + research.md R-1/R-3. TDD: failing test first.

  - Cites: data-model.md E-6 (`state`/`nondeterministic`/`markup`/`reason`/`error`/`context`/`variants[]`) + E-11 (`module`/`export`/`fixture`/`extractor`).
- [X] T009 [US2] Wire the preview stage into the page (inside `sync/scripts/catalog.ts`, consuming `sync/domain/catalog.ts`): for each entry, resolve the preview target from `sync/scripts/catalog-preview-map.json` (E-10) → bundle the runner (esbuild) → import → render the recorded fixture → extract the sub-tree → sanitize → embed the preview region (≤ 4 inline variants, default variant included, each labeled with its context; further variants enumerated in the comparison table with a `+N more` marker) or render the honest fallback marker (`preview-unavailable`/`preview-error`/`renders-nothing` with reason). Containment: a per-entry preview failure (throwing renderer, empty output, missing fixture) never aborts the other entries and never takes down generation (FR-019/FR-053); an unrecoverable runner/bundle failure is NOT contained — it aborts generation with exit 3 (existing good page untouched); `nondeterministic` renders carry a marker, never a reproducibility claim. Integration + unit tests: a renderable component (story/chips) shows real extracted markup with a `<figure>` + `<figcaption>` + alt-label context; Button shows `preview-unavailable` with the Modal reason; > 4 variants → cap + `+N more` marker; a throwing entry does not stop siblings; a component requiring Obsidian runtime → `preview-unavailable`; a runner-bundle build failure → exit 3 + prior page intact. Per plan.md D-2 + contracts/catalog-output.md "Preview rules" + quickstart.md Scenario C. TDD: failing test first.

  - Cites: data-model.md E-5 (`preview` = PreviewResult) + E-6 (`state`/`nondeterministic`/`context`/`variants[]`) + E-11 (`variantSelectors`/`inlineCap`).
- [X] T010 [US2] Verify + finalize `sync/scripts/catalog-preview-map.json` against the real repo (the provisional plan-time targets, R-2/R-3): run the runner against every one of the 9 components (story, chips, top-instance, task-column, icon-frame, release-header, release, add-button, button); adjust `module`/`export`/`extractor`/`variantSelectors`/`fixture` wherever the plan-time target does not render; for any component that cannot render (e.g. the Button — dialogs-based, requires the Obsidian `Modal` runtime), record the honest `fallbackReason`; for components that render nondeterministically, expect the `nondeterministic` marker and record it; for components whose `(module, selector)` pair genuinely cannot verify, record `preview-unavailable` with that reason — NEVER silently substitute another component or fabricate a preview. Update the page/tests so no fabricated preview can appear. Per research.md R-2 + R-3 + data-model.md E-11 (implementation-time verification).

  - Cites: data-model.md E-11 (`module`/`export`/`fixture`/`extractor`/`variantSelectors`/`inlineCap`/`fallbackReason`) + R-2/R-3.
**Checkpoint**: At this point, User Story 2 should be fully functional — every renderable entry has a live preview; every unrenderable entry has an explicit labeled fallback; nothing fabricated.

---

## Phase 5: User Story 3 - Code styles shown against Figma parameters, precisely (Priority: P1)

**Goal**: Every entry shows the applied code styles from `styles.css` side by side with the corresponding Figma-side parameters, parameter by parameter, with an explicit verdict per parameter and a component-level verdict, with every parameter on either side represented.

**Independent Test**: For a known component, produce the comparison; assert the union of code-side and Figma-side parameters is fully represented; assert no parameter present on either side is omitted; assert each row's verdict follows the documented comparison rules; assert a known mismatch is reported `mismatch`, not `match`, and a missing side is not reported `match` (SC-003).

**FR coverage**: FR-023 (style code + Figma params side by side) · FR-024 (union of params, complete, empty side explicit) · FR-025 (exhaustive verdict vocabulary) · FR-026 (documented comparison semantics) · FR-027 (numeric equality rules) · FR-028 (color equality rules) · FR-029 (string equality rules) · FR-030 (typography comparison) · FR-031 (box/layout/spacing/effects comparison) · FR-032 (per-parameter provenance) · FR-033 (per-context/per-variant values) · FR-034 (Figma-only/code-only reported, not-applicable) · FR-035 (token contract) · FR-036 (component-level aggregation) · FR-037 (conflicting sources reported, no winner) · FR-038 (real applied code, never paraphrased) · SC-003.

- [X] T011 [US3] Code-side style extraction in `sync/domain/catalog.ts`: parse `styles.css` with the same light-weight, regex-based comment-stripping + declaration parsing approach the 004 token guard uses (`sync/domain/tokens.ts`) — NOT a new CSS parser; collect declarations whose selectors match the component's classes (per the preview-map selectors); group by property (each declaring selector + line retained as provenance); resolve `var(--…)` references via the `:root` custom-prop definitions → `{ token, resolvedValue }` (a broken/missing/cyclic token → `unknown`/`mismatch`, NEVER `match`; an unresolved alias is shown literally — never reinterpreted into an invented value); show source declarations with provenance (selector + line + source-vs-applied distinction, inherited vs explicit when determinable); unparsed rules (e.g. a selector inside an `@media` block) are listed in a clearly marked "unparsed rule" list for that component, never dropped and never fabricated. Unit tests in `tests/unit/sync/catalog.test.ts`: hex/token/shorthand/longhand declarations captured; broken/unknown token → `unknown`, never `match`; unparsed rule present in the unparsed list; `@media` edge case. Per plan.md D-4 + research.md R-4 + data-model.md E-7 (`codeValue`/`codeToken`/`codeResolvedValue`/`codeSource`). TDD: failing test first.

  - Cites: data-model.md E-7 (`codeValue`/`codeToken`/`codeResolvedValue`/`codeSource`) + E-10 (`extractor` selectors) + research.md R-4.
- [X] T012 [US3] The comparison engine in `sync/domain/catalog.ts`: parameter list = the union of code-side and Figma-side parameters, **sorted alphabetically by parameter name** (deterministic, locale-independent — the same key for every entry); per-side values shown (both raw values); `required` = every parameter present on either side (excluding rows whose `not-applicable` is the whole basis of that row); per-parameter verdicts computed ONLY by the documented normalization set (research R-7 — every absence/empty/token/numeric/color/string/typography/box-layout/per-context/conflict rule there is binding, not illustrative): value/equality vs token-bound vs raw reported separately; hex short↔long only when exactly convertible; `0` ↔ `0px`; `0%` ≠ `0`; NaN/±Infinity never `match`; no forced rounding; `transparent` ↔ `rgba(0,0,0,0)`; `currentColor` shown literally; defaults vs explicitly-set-equal with both values shown + provenance note; inherited/unset keywords (`inherit`/`initial`/`unset`/`revert`/`auto`/`none`/`normal`) shown literally, never equated; absence/empty/not-set distinct, never coerced to `0`/`none`/`transparent`/`now`; typography/box-layout rules per R-7 (font-family + fallback chain sensitive, weight/size/line-height/letter-spacing/word-spacing/… literal, padding/margin/gap shorthand vs longhand, border/width/style/color/radius, shadow/effect list per-parameter ordering-sensitivity, opacity/blend/clipping/sizing/alignment/transform (`none` vs identity NOT equated), aspect-ratio/object-fit/visibility vs display vs opacity/box-sizing/cursor/pointer-events/transition/reduced-motion); per-context (mode/state/variant/theme/breakpoint/locale) values shown per context with the default context for the headline; conflicting code-vs-Figma-vs-state sources reported per parameter (FR-037 — no automatic winner; which side is authoritative per parameter stated — code for applied style, Figma for Figma-side parameters, sync-state for staleness; no silent resolution; no silent re-fetch/mutation); variant-axis default mismatch reported per axis (FR-016 — `unknown-variant-axis`); preview/screenshot are NEVER evidence of `match` (FR-022/FR-041). Component-level verdict = conjunction rule: `match` only if every required parameter is `match`; any `mismatch`/`unknown`/`missing-*`/`not-comparable`-where-required → not `match`; `unknown` when nothing verifiable. Unit tests: match/mismatch/unknown/not-applicable/missing-in-code/missing-in-figma/not-comparable; token-bound vs raw separately; default-vs-explicit-equal with provenance note; conflicting sources reported per parameter; per-context mismatch reported; preview ≠ match. Per plan.md D-4 + research.md R-7 + data-model.md E-7 (`verdict`). TDD: failing test first.

  - Cites: data-model.md E-7 (`name`/`codeValue`/`codeToken`/`codeResolvedValue`/`figmaValue`/`figmaToken`/`figmaResolvedValue`/`codeSource`/`figmaProvenance`/`verdict`/`provenanceNote`) + E-2 (`name`/`values[]` — variant axes enumerated per component, default-axis comparison) + E-4 (`parameters[]`) + research.md R-7.
- [X] T013 [US3] The comparison page region in `sync/domain/catalog.ts` (entry template): per-entry parameter table — union of parameters sorted alphabetically by name; both sides' raw values shown (code: value + token + resolvedValue + source; Figma: value + token + resolvedValue + provenance); verdict column; provenance note (default-vs-explicit, conflict, per-context differ); per-variant/per-state rows in the table (default variant in the headline); no parameter omitted; empty side shows `missing-in-*` explicitly; per-context values shown; `unknown`/`missing`/`not-applicable` never rendered as `match` (FR-025/FR-036/FR-037). Integration tests in `tests/integration/sync/catalog.test.ts`: table present for each entry; verdicts honest with metadata absent (all parameters `unknown` + reason "metadata not passed"); a known mismatch row → `mismatch` (never `match`); conflicting sources → conflict note present. Per plan.md D-4 + contracts/catalog-output.md + quickstart.md Scenario C/D. TDD: failing test first.

  - Cites: data-model.md E-5 (`comparison` = ParameterVerdict[]) + E-7 (`verdict`/`provenanceNote`) + contracts/catalog-output.md.
**Checkpoint**: At this point, User Story 3 should be fully functional — every entry shows the full union of code-side and Figma-side parameters with explicit verdicts and provenance.

---

## Phase 6: User Story 4 - Figma screenshot reference (Priority: P1)

**Goal**: Each Figma-linked entry shows a Figma screenshot with provenance, distinguished from the live preview, honestly degrading when the screenshot is missing/corrupt/unavailable.

**Independent Test**: For a Figma-linked component, assert a screenshot region exists; assert provenance fields are present; assert provenance does not claim match; assert a component with no screenshot shows an explicit `screenshot-missing`/`screenshot-failed` state, not a blank or fabricated image (SC-004).

**FR coverage**: FR-039 (screenshot reference + honest states) · FR-040 (provenance) · FR-041 (never evidence of match) · FR-042 (edge handling) · FR-043 (page still valid) · SC-004.

- [X] T014 [US4] The screenshot region in `sync/domain/catalog.ts`: for each entry with a Figma counterpart, resolve the relative asset path `screenshots/<component-id>.png` (component-id naming, never node-id — FR-039/D-5) against the page directory; validate existence + zero-byte + PNG decode check (magic bytes) read-only; presence → shown as a referenced `<img src="screenshots/<id>.png" alt="...">` with provenance (source/file, node, variant/state, mode, capture scale/size, captured-at, relationship-to-sync — from session metadata E-4); missing/corrupt/zero-byte/undecodable → `screenshot-unavailable`/`screenshot-missing`/`screenshot-failed` with reason (never a broken `<img>` presented as a screenshot); no Figma counterpart → `not-applicable` (distinct from `missing`); stale labeled separately from stale sync; hidden-layer caveats shown as notes (never claims clean visual verification); `alt` text always present; never embedded base64; never evidence of `match`; wrong-variant/mode mismatch vs preview reported as a stated mismatch (not apples-to-apples). Unit + integration tests: present + valid screenshot shows provenance + alt; missing → `screenshot-unavailable` + reason; zero-byte/corrupt → `screenshot-unavailable` (never a broken image); not-applicable for code-only components; hidden-layer caveat recorded. Per plan.md D-5 + research.md R-6 + data-model.md E-8. TDD: failing test first.

  - Cites: data-model.md E-8 (`src`/`state`/`reason`/`provenance`/`relationshipToSync`) + E-4 (`screenshot`/`hiddenLayers`) + contracts/catalog-output.md "Screenshot rules".
**Checkpoint**: At this point, User Story 4 should be fully functional — every Figma-linked entry shows a screenshot with provenance, or an explicit labeled fallback; nothing fabricated.

---

## Phase 7: User Story 5 - Synchronization date, honestly (Priority: P1)

**Goal**: Every entry shows the per-component last-successful-synchronization timestamp (normalized, timezone-explicit, origin retained) plus the sync status — honestly distinguishing `never`/`unknown`/`not-applicable`/`invalid`/`stale`/`in-sync`/`out-of-date`/`syncing`/`partial`/`failed`.

**Independent Test**: For a component with a known sync time, assert the displayed date matches the recorded value in normalized UTC form; for a never-synced component assert `never`, not epoch `0`, not blank, not "now"; assert generated-at differs from last-synced-at; assert an invalid stored value renders `invalid`, not silently corrected (SC-005).

**FR coverage**: FR-044 (sync date normalized UTC, separate from generated-at) · FR-045 (exhaustive marker semantics: never/unknown/invalid/stale/in-sync/syncing/partial/failed) · FR-046 (last successful sync, explicit rule, per-parameter provenance) · FR-047 (status separate from date) · FR-048 (stale computed only via defined rules + reference clock) · FR-049 (date separate from generated-at) · FR-050 (read-only, nothing fabricated) · SC-005.

- [X] T015 [US5] The sync date/status region in `sync/domain/catalog.ts`: manifest `lastSyncedAt` (last **successful** sync — never the last attempt, never `now`, never epoch 0) normalized to UTC ISO-8601 with the original retained; per-entry marker semantics exhaustive: `never` (never synced) ≠ `unknown` (no value) ≠ `not-applicable` (no Figma link) ≠ `invalid` (unparsable/null/out-of-range/wrong-type — invalid raw preserved + flagged, never corrected) ≠ `stale`/`out-of-date` (drift-state-driven only, never a timestamp alone) ≠ `in-sync` (recorded state says in-sync) ≠ `unknown-sync-time` (recorded but unrecognizable) ≠ `syncing`/`partial`/`failed` (recorded per status); future timestamps flagged as future, never corrected; generated-at (isolated header field) kept separate from per-component sync date in separate regions; per-parameter sync provenance explicitly `unknown` (data never available — never invented); conflicting per-side dates reported per entry (manifest `lastSyncedAt` vs sync-state per-component `lastSyncedAt` disagree → the conflict is shown, never merged, never silently resolved); sync status shown separately from sync date (a fresh date does not imply `in-sync`; `in-sync` does not imply a recent date). Unit tests: never-synced → `never`; null/absent → `unknown`; invalid raw → `invalid` + raw preserved; future timestamp → flagged; no Figma link → `not-applicable`; status recorded outside the known enum → `unknown` with raw value preserved; generated-at ≠ sync date. Per plan.md D-5 + research.md R-12 + data-model.md E-5 (`syncDate`/`stale`). TDD: failing test first.

  - Cites: data-model.md E-5 (`syncDate`/`stale`) + E-1 (`lastSyncedAt`) + E-3 (`components{}` status/lastSyncedAt) + research.md R-12.
- [X] T016 [US5] The stale rule wiring in `sync/scripts/catalog.ts`: re-run the 004 pure `computeDrift()` (imported from `sync/domain/drift.ts` — never re-implemented, never re-derived) with the same inputs the skill passes (manifest + state + optional session metadata); inject a fixed `now`/`runId` (never embedded in the page — the page shows only per-entry `status`/`reasons`/`duplicates`/`fresh`, never `runId` or a timestamp); metadata absent (degraded run) → do NOT run `computeDrift` with an empty metadata object (that would fabricate `missing-figma-node` for every component) — instead the honest local fallback: `fresh = hashManifest(manifest) === syncState.manifestHash`; per-component status = sync-state.json's per-component status (unknown stays unknown); reasons = `manifest-hash-mismatch` when `!fresh`; no Figma-derived reasons or statuses claimed; the Figma side shows `unknown` with the reason "metadata not passed"; duplicates surfaced per-entry — manifest `duplicates[]` AND drift-report `duplicate-node-id` reasons as per-entry warnings, never merged; code location shown verbatim. Unit + integration tests: stale fixture (hash mismatch) → stale marker + `manifest-hash-mismatch` reason; fresh fixture → no stale marker; metadata absent → fallback markers, never invented Figma status; manifest `duplicates[]` and drift-report `duplicate-node-id` reasons appear as per-entry warnings (never merged); sync status shown separately from date. Per plan.md D-5 + research.md R-12 + contracts/catalog-output.md "Sync rules". TDD: failing test first.

  - Cites: data-model.md E-3 (`manifestHash`/`components{}` status/lastSyncedAt) + E-5 (`stale`/`status`/`figmaReference`) + research.md R-12.
**Checkpoint**: At this point, User Story 5 should be fully functional — every entry shows a normalized sync date + status honestly, with drift-state-driven stale markers.

---

## Phase 8: User Story 7 - Catalog regeneration via the usm-figma-sync skill (Priority: P1)

**Goal**: The catalog is regenerated by the `usm-figma-sync` skill on every full run — deterministically, via the deterministic `sync/scripts/catalog.ts` script — as the final content step before the skill's final report.

**Independent Test**: Run a full `/usm-figma-sync` run; assert the catalog regenerates in every full run (confirmed, rejected, or pending); assert the chat report links the committed page; assert the page never triggers sync; assert reading it never triggers sync (SC-012/SC-015).

**FR coverage**: FR-058 (skill-owned, deterministic, no ad hoc trigger) · FR-059 (committed output) · FR-060 (same documents/code/styles reused, verbatim vocabulary) · FR-064 (quick sync-quality view) · SC-012/SC-015.

- [X] T017 [US7] Add the "Generate catalog" step to `.opencode/skills/usm-figma-sync/SKILL.md`: a new step between step 7 (audit) and step 8 (report) — **"Generate catalog"** — that runs, from the repo root: `node sync/scripts/catalog.ts --figma <session-metadata.json> --out docs/design-system-catalog` (the skill's temp-file pattern `.cache/figma-sync-<ts>.json`; delete temp files after the run, or on failure). Screenshots are refreshed at metadata-capture time (skill-side, via the Figma bridge export/screenshot tool when Figma-side data is refreshed — naming `<component-id>.png`, the same `<component-id>.png` the generator reads); the generator never writes them. The final report links the committed page path (the developer commits it — the skill/generator produce, never commit). Steps 1–7 and step 8 (report) are otherwise unchanged; no step-2 change (catalog is a byproduct, not a 004 stage); no `npm run` entry; no plugin import; never a sync trigger; never an apply trigger. Per plan.md D-6 + research.md R-9 + quickstart.md Scenario H. (Skill-file edit — no failing-first test; verification is by inspection + a manual skill run.)

  - Cites: plan.md D-6 + research.md R-9 + contracts/catalog-cli.md "Inputs".
**Checkpoint**: At this point, User Story 7 should be fully functional — the catalog regenerates on every full `usm-figma-sync` run via the skill, and the report links the committed page.

---

## Phase 9: User Story 6 - Honest degradation, no fabrication, reproducible output (Priority: P2)

**Goal**: The page is always generated successfully in degraded environments and always tells the truth about what is known — per-entry isolation, honest markers everywhere, byte-for-byte reproducibility, no mutation, no fabrication, no JavaScript execution.

**Independent Test**: Generate with Figma disconnected, with missing screenshots, with a broken token, with an empty component; assert generation succeeds; assert explicit unknown/missing markers; assert no fabricated values/dates/images; assert regeneration from identical inputs yields identical output; assert sources unchanged (SC-007/SC-008/SC-009/SC-010/SC-011).

**FR coverage**: FR-002 (generated, no mutation) · FR-003/FR-004 (deterministic + atomic) · FR-007 (accessible page) · FR-008 (no fabrication) · FR-009 (XSS) · FR-051 (degraded generation succeeds) · FR-052 (malformed input defensive) · FR-053 (per-entry isolation) · FR-054 (first-class markers) · FR-055 (idempotent regeneration) · FR-056 (nothing fabricated) · FR-057 (reading read-only) · FR-059 (atomic, no overwrite of good page) · FR-062 (deterministic output) · SC-007/SC-008/SC-009/SC-010/SC-011/SC-013.

- [ ] T018 [US6] Degradation + isolation gate: per-entry failure isolation — a malformed/unreadable component/style/screenshot/sync source never aborts the other entries (its entry shows explicit markers; the page is still valid — FR-053); Figma disconnected/unauthenticated/denied → generation still succeeds from local data with degraded markers, no Figma-derived claim (FR-051); styles.css unreadable at file level → exit 1, no page write (the code side is the comparison's primary input — catalog-cli.md exit 1; the entry cannot honestly show its code side, so the page is NOT degraded-but-presented, it is refused). Per-entry problems are NOT file-level read failures: one malformed rule / unparsed selector / unreadable declaration inside a readable styles.css → that entry degrades (explicit marker + unparsed-rule note), the others render; Figma-side metadata malformed/wrong-type → validation failure (exit 1, no page write) — distinct from a per-entry degradation; XSS safety verified on the generated page (machine-checkable: no `<script>`/`<iframe>`/`on*=` attributes/`javascript:` URLs anywhere in the output; no external network assets; all component/note-derived strings escaped); page accessibility verified (semantic structure, keyboard-navigable anchors, `<img alt>` on every screenshot, markers readable without color, no scripts, theme-respecting, reads offline). Integration tests: one bad source → page still valid + degraded marker (a single malformed rule in a readable styles.css → entry degraded, others render); invalid Figma metadata → exit 1 + no page; styles.css file unreadable → exit 1 (not a degraded page); XSS grep on the page (no `<script>`/`<iframe>`/`on*=`/`javascript:` anywhere; the only `<style>` is the generator-owned chrome block + inlined plugin styles.css) → zero hits; accessibility checklist — semantic structure, keyboard-navigable anchors, `<img alt>`, markers readable without color, no scripts, theme-respecting, reads offline — the keyboard/visual checks are manual (not green by default). Per spec.md FR-003/FR-049/FR-051/FR-052/FR-053/FR-054/FR-057 + contracts/catalog-output.md + quickstart.md Scenarios A/E/G. TDD: failing test first.

  - Cites: data-model.md E-5 (`warnings[]` — one warning per issue, never merged) + E-9 (`warnings[]` page-level — collisions/degraded) + contracts/catalog-output.md "XSS"/"Accessibility".
- [ ] T019 [US6] Determinism + idempotence gate: run the CLI twice on identical inputs → byte-identical output except the single isolated `generated-at` region (SC-008/SC-013); no wall-clock/time/env/hostname/absolute-path content anywhere else; regeneration fully replaces the prior page (no merge, no dependence on prior output); sources (manifest/state/styles.css/`src/`) unchanged after generation; the only write is the regenerated `docs/design-system-catalog/` output (index.html; screenshots/ refreshed by the skill, not by the generator); no other `docs/` file is touched; zero-component manifest → exit 0 + valid page (already covered in T007 — re-verified as a full gate here); no plugin import of `sync/` or the catalog (grep rule); no `npm run` entry for the catalog (grep in `package.json`). Integration + grep tests: double-run byte-identical diff; post-run source-unchanged check; the two grep rules. Per spec.md FR-002/FR-003/FR-055/FR-058/FR-062 + quickstart.md Scenarios B/H. TDD: failing test first.

  - Cites: data-model.md E-9 (`generatedAt` isolation — the only volatile byte) + contracts/catalog-cli.md "Determinism rules".
**Checkpoint**: At this point, User Story 6 should be fully functional — the catalog honestly degrades, never fabricates, and produces reproducible output, with sources never mutated.

---

## Phase 10: Polish & Cross-Cutting Concerns

**Purpose**: Validation, docs, and final gates across all stories.

- [ ] T020 [P] Guard the boundary + health-check the whole layer (R-15 out-of-scope: no sync trigger, no plugin import, no network, no Figma fetch, no mutation of any source): (a) build-time grep rule — `grep -rE "from ['\"].*sync/" src/` (including relative `../sync/...` imports) must return nothing (the plugin never imports the sync layer); (b) no Figma/network/token access in `sync/` — the following must return nothing: `grep -rnE "(FIGMA_ACCESS_TOKEN|['\"]node:(http|https|net|tls|websocket)|fetch\(|XMLHttpRequest|WebSocket|axios)" sync/` (doc comments and fixture-sample JSON are fine — flags are for network/token access); plus the URL-reference check — `grep -rnE "\.figma\.com" sync/ | grep -v "sync/domain/drift.ts"` must return nothing (the intentional single `devModeUrlFor` URL builder in `sync/domain/drift.ts` emits the clickable devModeUrl — CLI-side, never fetched); (c) `npm run build` (tsc + eslint + bundle) passes — the plugin must be untouched and buildable; (d) `npm run test:unit` + `npm run test:integration` pass; (e) `node sync/scripts/validate.ts --manifest design-system.map.json --styles styles.css` exits 0; (f) quickstart scenarios B–F + H pass against the real repo (local, no bridge); scenario G (accessibility) requires manual keyboard/visual checks and scenario A (happy path) requires the skill's real session-side metadata file from a genuine skill run — both marked manual, not green by default; the skill itself (steps 1–8) is verified by a manual `/usm-figma-sync` run (US7/T017). Per plan.md "Project Structure" + "Structure Decision" + quickstart.md.
- [ ] T021 [P] Document the catalog for the next developer. Add a short section to `README.md` (or a sibling `docs/catalog.md`) covering: what the catalog is and does NOT do (read-only one-page dev artifact, never a sync trigger); the single trigger (`/usm-figma-sync` — no npm script, never the plugin); the output location (`docs/design-system-catalog/index.html` + `screenshots/`, git-tracked); the regeneration flow; and the never-touch rules (never hand-edit the page; never commit `.cache/` or metadata files; never commit the raw session metadata beyond the report; never commit the page without a skill run). Keep it short — no duplicate of spec.md/plan.md — just the operator runbook. Per plan.md "Summary" + constitution (Documentation quality).
- [ ] T022 Sanity-check coverage: re-read `specs/005-design-system-catalog/spec.md` + `data-model.md` (E-1..E-11) + `research.md` (R-1..R-16) + `contracts/catalog-cli.md` + `contracts/catalog-output.md` + `quickstart.md` (A–H), and confirm every MUST-handle case is covered by an implementing + testing task above (each task's coverage is cited in its description; a missing case → add a task or amend the covering task with the missing edge case before closing this phase). Note this tasks.md as the definitive inventory. Per spec.md "Edge Cases" + checklists/requirements.md.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 completion - BLOCKS all stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - **US1 (Phase 3)**: Depends on Foundational (T002/T004). T005→T006→T007. MVP.
  - **US2 (Phase 4)**: Depends on Phase 3 (T007's CLI exists to wire into). T008→T009→T010.
  - **US3 (Phase 5)**: Depends on Phase 3 (T005/T006 — the page-model layer). T011→T012→T013.
  - **US4 (Phase 6)**: Depends on Phase 3 (T005/T006 — the page-model layer). T014. Can start as soon as Phase 3 is done.
  - **US5 (Phase 7)**: Depends on Phase 3 (T005/T006/T007 — sync-date region + stale wiring in the CLI). T015→T016.
  - **US7 (Phase 8)**: Depends on Phase 3 (T007) + Phase 4 (T009) — the skill step references the real script invocation. T017.
  - **US6 (Phase 9)**: Depends on US1–US5 (all regions wired + the full pipeline in place). T018→T019.
  - **Polish (Phase 10)**: Depends on all stories being complete.

### User Story Dependencies

- **User Story 1 (P1)**: Foundational → T005/T006/T007. MVP.
- **User Story 2 (P1)**: Foundational + Phase 3 → T008/T009/T010.
- **User Story 3 (P1)**: Foundational + Phase 3 → T011/T012/T013.
- **User Story 4 (P1)**: Foundational + Phase 3 → T014.
- **User Story 5 (P1)**: Foundational + Phase 3 → T015/T016.
- **User Story 7 (P1)**: Foundational + Phase 3 + Phase 4 (T007 + T009) → T017.
- **User Story 6 (P2)**: Foundational + US1–US5/US7 → T018/T019.

### Within Each User Story

- Tests MUST be written and FAIL before implementation (FR-014, TDD) — enforced in each task's description
- Domain modules before scripts; page scaffolding before region wiring; verification after provisional mapping
- Story complete before moving to next priority

### Parallel Opportunities

- Phase 2: T002, T003, T004 all in parallel (different files, no dependencies)
- Phase 3: sequential (T005→T006→T007) — the page model, HTML, and CLI build on one another
- Phase 4–7: US2's T008 (new runner file `sync/scripts/catalog-runner.ts`) is fully independent of US3/US4/US5 (all of which edit the same `sync/domain/catalog.ts`) — T008 runs in parallel immediately after Phase 3. Within the shared `sync/domain/catalog.ts`, keep the tasks sequential-in-file (T011→T012→T013, then T014, then T015 — each adds a region), or work in separate worktrees; the wiring tasks (T009/T013/T016/T017) follow their domain tasks
- Phase 10: T020 and T021 in parallel; T022 sequential after both

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 → Phase 2 (T001/T002/T003/T004)
2. Phase 3: T005 → T006 → T007
3. **STOP and VALIDATE**: US1 independently — the one-page catalog skeleton (every component listed once, in order, stable anchors, atomic write, zero-component handling, byte-determinism, stdout summary).

### Incremental Delivery

1. MVP (US1) → validate → commit
2. US2 (preview) → validate → commit
3. US3 (comparison) → validate → commit
4. US4 (screenshot) → validate → commit
5. US5 (sync date/status) → validate → commit
6. US7 (skill wiring) → validate → commit
7. US6 (degradation/honesty/reproducibility gates) → validate → commit
8. Polish (guardrails + docs + coverage) → validate → commit

### Parallel Team Strategy

With multiple developers after Phase 3 completes:
- Developer A: US2 (T008/T009/T010)
- Developer B: US3 (T011/T012/T013)
- Developer C: US4 (T014)
- Developer D: US5 (T015/T016)

Each story phase is complete, independently testable, and commits independently.
