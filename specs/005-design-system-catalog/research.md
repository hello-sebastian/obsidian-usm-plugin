# Research: Design System Catalog (Phase 0)

**Date**: 2026-12-02** | **Spec**: [spec.md](./spec.md)

Resolves every technical unknown the plan would otherwise defer to implementation. Nothing here invents facts about the Figma file or the plugin beyond what was captured via codebase inspection (9 manifest components, 004 sync layer, 004 plan/research, 004 quickstart/contracts, 005 spec/checklist) — where something is unknown, it is flagged as a verification task, not papered over.

---

## R-1. Preview generation: real components, honestly

**Decision**: Produce previews by rendering the **real** component source in an isolated jsdom harness using the **existing test-suite harness** (obsidian stub + `dom-patch.ts` prototype extension), bundling a tiny preview runner with the repo's own esbuild (the bundler already used by the plugin build) and importing it dynamically at generation time. The extracted sub-tree (by recorded selector) is sanitized and embedded into the page.

**Data flow**: `sync/scripts/catalog.ts` (plain-node, type-stripped TS) parses args, reads manifest/state/metadata via `sync/lib/io.ts` (the only fs boundary), validates inputs (E-18-style refusal), then calls the preview stage. The preview stage builds a temp bundle (esbuild in-process, `alias: { obsidian: 'tests/helpers/obsidian-stub.ts' }`) of a tiny runner module — **`sync/scripts/catalog-runner.ts`**, a NEW source file that imports the real `src/ui/*.ts` entry modules; runs the bundle in node/jsdom; returns serialized sub-tree markup + context, or an honest fallback. The temp bundle is written outside the repo (`.cache/` or `os.tmpdir()`), deleted on exit (success or failure); never committed; never in `src/`.

**Recursion guard** (FR-015): a preview that itself renders a cataloged component is shown as **static markup** (depth cap 1 — nested cataloged components are never re-rendered recursively); a nested-component failure is contained per entry — it cannot take down the outer entry or its siblings.

**Fixed fixture clock**: the runner renders with a **fixed fixture time** (`2026-01-01T00:00:00Z`) and no `Date.now()`/randomness anywhere; any component that still renders nondeterministically is flagged with a `nondeterministic` marker, never claimed reproducible.

**Rationale**: the spec (FR-017/FR-061) demands live previews of the actual shipped component — not a look-alike and not a stale snapshot. Only the real render path satisfies this. The existing test harness (`tests/helpers/obsidian-stub.ts` + `dom-patch.ts` + jsdom) is the repo's only jsdom/Obsidian-API harness — reusing it keeps the preview path identical to the test path (same aliasing, same prototype extensions), no second DOM/stub stack, no new dependencies. esbuild resolves the one real problem: the plugin's `src/ui/*.ts` imports the types-only `obsidian` package (`main: ""`), which plain node cannot resolve; the esbuild `alias` (the same trick vitest uses) maps it to the stub without touching `src/`.

**Alternatives considered**: reimplementing a minimal DOM/stub inside the generator (rejected: duplicates the reviewed test harness, would drift from it); importing `src/ui/*.ts` directly under plain node (rejected: cannot resolve the types-only `obsidian` package); running the generator through vitest (rejected: the script must be a deterministic, skill-invoked CLI, not a test); embedding hand-recorded static markup (rejected: exactly the look-alike the spec forbids); skipping live previews entirely (rejected: throws away the core requirement for components that absolutely can render).

**Fallback chain** (honest, contained per entry): renderer exception → `preview-error` + error note (page unaffected); render returns empty → `renders-nothing`; no explicit fixture/renderer recorded → `preview-unavailable` + reason; component requires Obsidian runtime (e.g. a `Modal`) → `preview-unavailable` + reason. No fabrication at any step.

**Verified**: jsdom 30.x, esbuild 0.25.5, node type-stripping 26.x, the test stubs, and `board-renderer.ts`/`story-card.ts` all exist in the repo (verified 2026-12-02).

---

## R-2. Component → renderer/selector mapping: an explicit preview-map config

**Decision**: A new, checked-in config file `sync/scripts/catalog-preview-map.json` records, per catalog component id, the real render target (module + export), the fixture data, the extractor selector(s), the variant selector(s), the inline-preview cap (default 4), and the expected fallback reason. This is the only catalog-specific new input file; everything else reuses existing documents.

**Rationale**: the 004 manifest lists `codePaths` (files, not selectors) — a file-level mapping is insufficient to extract the real per-component sub-tree, and inferring the selector from a file list is fragile and opaque. An explicit, checked-in, reviewable map is honest and debuggable. Embedding the map in the generator body (or in the manifest) would either mix catalog config into the sync layer (forbidden — the catalog never redefines the sync documents) or hide it in code.

**Alternatives considered**: deriving the selector from `styles.css` classes programmatically (rejected: ambiguous, silently wrong extraction); adding the map to `design-system.map.json` (rejected: the manifest is the sync layer's canonical contract; the catalog may not redefine it, FR-060); no mapping (rejected: every entry would be `preview-unavailable`).

**Known gap (be honest)**: the exact `(module, selector)` pairing for the 9 current components is an **implementation-time verification**, not something this plan can invent. The plan records the rule (explicit, per-component, honest fallback) and lists the intended targets as provisional. The fixture recorded per target is defined in data-model E-11 (`fixture` — a checked-in JSON object passed to the runner), never inferred:

| Manifest component | Intended render target | Intended extractor (provisional) |
|---|---|---|
| story | `src/ui/story-card.ts` `createStoryCard` | `.usm-story-card` |
| chips | same render, sub-tree | `.usm-story-card-chips` |
| top-instance | `src/ui/board-renderer.ts` (header block) | `.usm-header-inner` |
| task-column | same render | `.usm-epic-column` (per review) |
| icon-frame | same render | icon sub-tree in header (per review) |
| release-header | same render | `.usm-release-header` |
| release | same render | `.usm-release` |
| add-button | same render | `.usm-add-btn` |
| button | dialogs-based (requires `Modal`) | **none — expected `preview-unavailable` (requires Obsidian Modal runtime)** |

If any intended mapping does not verify at implementation time, the entry shows `preview-unavailable` with the reason — never silently replaced by another component.

---

## R-3. Fixture data for previews

**Decision**: The preview runner renders against a **synthetic, checked-in fixture board** (a fixed `GridModel`, a fixed `StoryEntry`, a fixed variant context) — not vault content. The fixture is recorded in `catalog-preview-map.json` (or a sibling checked-in fixture file) and is deterministic.

**Rationale**: the preview reflects "current code + currently applied styles", but the *content* context (story title, release label, activity/task/epic names) is the fixture's job to be fixed. Vault content would make the page nondeterministic, vault-dependent, and leak vault data into a committed dev artifact — all three are forbidden by the spec (FR-002/FR-009) and constitution (Principle II). A fixed fixture also makes tests reproducible and the page vault-independent.

**Alternatives considered**: render from the user's real board (rejected: nondeterministic output; leaks vault content); no fixture but show only code/styles (rejected: defeats the core requirement).

**Variants**: variants are rendered by adjusting the fixture (e.g. a broken story → `.usm-story-card--broken`; an open/closed release → toggle + chevron) and the recorded variant selector, never by guessing. **Fixed fixture clock**: the fixture carries a fixed timestamp (`2026-01-01T00:00:00Z`) and no nondeterministic content — the fixture's time is fixed, never `Date.now()`; any component that still renders nondeterministically is flagged `nondeterministic`, never claimed reproducible.

---

## R-4. Code-side style extraction

**Decision**: `styles.css` is parsed with the same light-weight, regex-based comment-stripping + declaration parsing the 004 token guard uses (`sync/domain/tokens.ts`) — not a full CSS DOM parser. For each component, the declarations whose selectors match the component's classes (from the preview-map) are collected in source order, grouped by property, and shown with provenance. The whole pipeline is pure (`sync/domain/catalog.ts`) and testable without fs.

**Rationale**: the stylesheet is small (~736 lines), ours, and simple (class selectors + a few pseudo-classes/media queries); a full parser would add a dependency and complexity for zero gain. Reusing the established light-weight approach keeps the catalog consistent with the 004 layer's own style-parsing discipline.

**Alternatives considered**: `postcss` or any full CSS parser (rejected: new dependency for a small fixed stylesheet); not extracting style code (rejected: FR-023 requires the real applied code shown side-by-side); showing Figma-side generated CSS as the "code" side (rejected: that is the Figma-side representation, not the plugin's applied code — conflating them is exactly what the spec forbids).

**Honesty rule**: if a rule cannot be cleanly parsed (e.g. a selector inside a `@media` block, or a nested rule), it is shown in a clearly marked "unparsed rule" list for that component, never dropped silently and never fabricated. The catalog shows source declarations, not computed/cascade-resolved values (computed values require a real CSS engine — out of scope and not honestly derivable).

---

## R-5. Figma-side parameter source (session-side JSON)

**Decision**: The catalog consumes Figma-side parameters from a session-side JSON metadata file — the exact pattern the 004 scripts use (`--figma <file>`). The metadata carries, per component: `nodeId`, `name`, `kind`, `nested`, **plus** `parameters[]` (the design tool's specified values), `screenshot { src, capturedAt, scale, size, variant, mode, hiddenLayers }`, and `devModeUrl`.

**Rationale**: the 004 layer already established this rule — the deterministic layer never fetches Figma; the session does. The catalog inherits the same contract rather than inventing a new one. Parameters that cannot be captured session-side honestly are shown `unknown` — never invented.

**Known gaps (be honest)**: (1) the current `tests/helpers/sync/metadata-sample.json` carries only `nodeId/name/kind/nested` — **no `parameters[]`, no `screenshot`**, no per-variant axes; (2) the fixture does not carry the **Button** component at all (fixture records 8 components; the manifest records 9 — the Button deviation (`204:462`, Buttons section `198:287`) is documented user-confirmed in the manifest's notes). The plan does NOT invent parameter data; the skill's parameter-capture step is deferred implementation work (a T-step in the 005 tasks, not a spec decision). Until it lands, the catalog's Figma side renders `unknown` with the exact reason — the spec's honest default. The missing Button metadata is surfaced honestly — the entry's Figma side shows `missing-figma-node`/`unknown` with the reason, NEVER silently claimed in sync.

**Alternatives considered**: fetching parameters directly from Figma inside the script (rejected: forbidden by the 004/005 contracts; breaks determinism, offline, and the testable-without-Figma rule); reading the Figma dev-mode CSS from the component link (rejected: that is Figma-side generated CSS, not the applied code); skipping the Figma side (rejected: the spec requires side-by-side).

---

## R-6. The screenshot: referenced asset, refreshed by the skill

**Decision**: Screenshots live at `docs/design-system-catalog/screenshots/<component-id>.png` (git-tracked, referenced by relative path), refreshed by the skill when Figma-side data is refreshed; the generator reads them read-only (existence + decode) and never writes them.

**Rationale**: the spec (FR-039/FR-042, Assumption) requires a referenced screenshot with provenance, and explicitly forbids an embedded-base64 dump and an unreadable-as-image. Referenced assets keep the HTML small, diffable, and stable; base64 would bloat the single file every run.

**Alternatives considered**: embed base64 into the page (rejected: HTML bloat; every page diff; capture churn); skipping screenshots (rejected: required per entry, with honest fallback); screenshot asset path resolution inside the script (rejected: the generator resolves only what the session passes; the skill owns the capture).

**Honesty**: a missing/corrupt/zero-byte screenshot shows `screenshot-unavailable` + reason (never a broken `<img>` presented as a screenshot). A screenshot shown while stale is labeled stale (age) and never counted as `match`. Hidden-layer caveats come from session metadata.

---

## R-7. Style comparison: normalization rules and verdict vocabulary

**Decision**: The comparison engine (`sync/domain/catalog.ts`, pure) applies a small, fixed, documented normalization set, then computes per-parameter verdicts:

| Category | Rule |
|---|---|
| Whitespace/case | Trim both sides; collapse internal whitespace to one space; CSS keyword/value case-insensitive where both sides use CSS values (e.g. `bold`/`BOLD`) |
| Colors | Hex short↔long (`#abc` ↔ `#aabbcc`); `transparent` ↔ `rgba(0,0,0,0)`; `currentColor` shown literally, never equated; unparseable color → `unknown` |
| Numbers | `0` ↔ `0px`; no other implicit unit conversion; `0%` is **not** `0`; `calc()` shown literally (caller may resolve); NaN/Infinity never `match` |
| Lists | Ordering-insensitive only where the parameter is declared order-insensitive (e.g. shadows); font fallback chains are **sensitive** — never reordered |
| Defaults | Default vs explicitly-set-equal: both values shown; verdict `match` with provenance note (never collapsed) |
| Inherited/unset keywords | `inherit`/`initial`/`unset`/`revert`/`auto`/`none`/`normal`/`transparent`/`currentColor` — shown literally; **never equated** with a value |

No other normalization is applied. A `match` is produced ONLY by these documented rules; anything not in the table yields `mismatch` or `unknown`, never a forced `match`.

**Absence & empty values** (FR-026): `null` / `undefined` / absent / empty / not-set / unset are distinct; absent value on a side → `missing-in-code` or `missing-in-figma`, never `match`; empty string ≠ absent ≠ not-set; never coerced to `0`/`none`/`transparent`/`now`.

**Token rules** (FR-026/FR-032/FR-035): token-bound equality and raw-value equality are reported **separately** (never silently equated); a `var(--…)` reference is shown as `{ token: <name>, resolvedValue: <value> }` — resolved via `styles.css` custom-prop definitions; unresolved/broken/cyclic/missing/deprecated token → `unknown`/`mismatch`, never `match`; token aliases are shown literally (never silently dereferenced into an invented value); token scope/mode is shown when known; source declaration vs applied value is shown with provenance; the catalog never rewrites or replaces the token system (FR-035).

**Numeric precision** (FR-027): integers/floats as stated; no forced rounding to create `match`; NaN/±Infinity never `match`; `0` ↔ `0px` only where stated; `0%` is not `0`; percentage basis shown; ranges/`calc()` values shown literally (never compared by the engine — caller may resolve; mismatch → `mismatch`, never forced `match`); negative zero shown as-is, never equated with positive `0`.

**Color precision** (FR-028): named/hex/functional forms shown literally; hex short↔long only when exactly convertible (`#abc` ↔ `#aabbcc`); alpha shown; `transparent` ↔ `rgba(0,0,0,0)`; `currentColor` shown literally, never equated; opacity-as-parameter vs alpha-in-color distinguished; wide-gamut/clamping differences never `match`; unparseable color → `unknown` (not `match`).

**String rules** (FR-029): locale-independent; no silent trim/case-fold/whitespace-collapse to force `match` (the whitespace rule above applies only to values both sides declare as CSS values); empty ≠ null ≠ not-set; whitespace/case shown literally otherwise.

**Typography & box/layout** (FR-030/FR-031): font family + fallback chain **sensitive** (never reordered); weight/style/size/line-height/letter-spacing/word-spacing/case/decoration/transform shown literally (`normal` vs explicitly-set-equal both shown, verdict `match` with provenance note); padding/margin/gap (shorthand vs longhand, per side), border width/style/color/radius per side, shadow/effect list (order-insensitive only for declared-order-insensitive params; font chains sensitive), opacity/blend-mode/clipping/sizing/alignment/transform (`none` vs identity NOT equated)/aspect-ratio/object-fit/visibility vs display vs opacity/box-sizing/cursor/pointer-events each shown literally with per-side values; any parameter whose presence differs across sides → `missing-in-code`/`missing-in-figma`/`not-comparable`, never dropped.

**Per-context values** (FR-033): per-mode/per-state/per-variant/per-theme/per-breakpoint/per-locale values are shown per context; the default context is used for the headline; a parameter equal in default but differing in a context is reported; an absent value in a context is reported; nothing is collapsed or inferred; the context is stated.

**Figma concepts with no code equivalent** (FR-034): Figma-only parameters (e.g. auto-layout modes, constraints, grid settings) and code-only declarations (e.g. grid/flex layouts, `box-sizing`) with no Figma equivalent → `not-comparable`/`missing-in-code`/`missing-in-figma`, never invented; auto-layout vs flex/grid differences are reported as parameter-level differences, never silently equated; instance-override vs component-level shown separately; style-token vs inline override reported separately.

**Conflicting sources** (FR-037): when code vs Figma vs recorded sync state disagree, the conflict is reported (per-parameter conflict shown with per-side values + provenance); no automatic winner; which side is authoritative per parameter is stated (where known — e.g. sync-state recorded as authoritative for staleness, code as authoritative for applied style, Figma as authoritative for Figma-side parameters); no silent resolution; no silent re-fetch/mutation.

**Verdict vocabulary** (exhaustive): `match`, `mismatch`, `unknown`, `not-applicable`, `missing-in-code`, `missing-in-figma`, `not-comparable`. The component-level verdict is the conjunction rule: any non-`match` required parameter → not `match`; `unknown` when nothing verifiable. Per-parameter verdicts are independent of the component verdict.

**Rationale**: the spec (FR-026/FR-027/FR-028 + edge cases) demands precise, documented normalization and forbids implicit rounding, trimming, or coercion to force `match`. Default-vs-explicit-equal is the one common case where both values are shown; the verdict is still `match` but the provenance note distinguishes the two sources.

**Alternatives considered**: full value normalization (unit/color-space conversion) — rejected: the spec forbids unstated conversions; comparing only raw values with no normalization — rejected: real-world drift is real (`#abc` vs `#aabbcc`, `0` vs `0px`) and must be recognized honestly.

---

## R-8. Output: single file, byte-for-byte, atomic

**Decision**: One HTML file at `docs/design-system-catalog/index.html`, UTF-8, `\n` line endings, trailing newline, no absolute paths, no hostnames, no external network assets. Only volatile byte is `generated-at`, isolated in the clearly-marked header region. Writes go to a temp file in the same directory followed by atomic rename **via `sync/lib/io.ts`'s new `writeAtomic(path, content)` helper** (temp + rename in the same directory — the only fs boundary; the read side of io.ts is unchanged); an existing good page is never overwritten by a failed generation; nothing migrates across runs.

**Rationale**: the spec (FR-003/FR-004/FR-059/SC-008/SC-013) demands byte-identical output except the isolated generated-at field, atomic writes, full replacement, and no dependency on prior output. Temp-then-rename cannot leave a half-written page and cannot corrupt a previously good page.

**Alternatives considered**: in-place overwrite (rejected: partial-write risk); in-memory output with no write (rejected: the spec requires the committed file); timestamps embedded in per-component content (rejected: violates determinism).

---

## R-9. Wiring: one trigger (the `usm-figma-sync` skill), no npm entry

**Decision**: The catalog is regenerated by the `usm-figma-sync` skill as the **final content step before the skill's final report**, on every full run (confirmed, rejected, or pending) — never by a separate ad hoc trigger, never as an `npm run` script, never imported by the plugin.

**Rationale**: the spec's user-confirmed wiring (FR-058/FR-059/SC-012, US 7). Keeping one trigger (the skill) keeps the catalog honest.

**Alternatives considered**: a standalone "catalog-only" quick-check mode (rejected by the user — accepted trade-off: quick verification = read the committed page + the chat report); an `npm run catalog` script (rejected: skill is the only trigger); no generation (rejected: the catalog is a committed, shareable, deterministic artifact, not a drift-report copy).

**Honest note**: this wiring means the catalog refreshes only as part of a full sync run. The standalone quick-check mode was explicitly not chosen — the spec and this plan are explicit about it.

---

## R-10. Accessibility and chrome of the page

**Decision**: The page uses semantic landmarks (`<header>`, `<nav>`, `<main>`, `<section>`, `<figure>`, `<figcaption>`), stable anchors (`id="component-<id>"`), marker text readable without color, `<img alt>` text, no scripts, theme-respecting via the Obsidian CSS variables defined by a small page-chrome `<style>` block (the plugin's `styles.css` inlined for the preview sections is the real styles; the chrome block only adds the page shell and defines the Obsidian variables so previews render legibly without Obsidian).

**Rationale**: the catalog is a committed dev artifact — it is itself constrained by the constitution's accessibility principle (Principle IV) and the spec (FR-007/SC-009). The chrome block adds page-shell styling only; it does not redefine the plugin's real styles (inlined verbatim).

**Alternatives considered**: inline `styles.css` only, no chrome (rejected: the page cannot render legibly without Obsidian variables, would be black-on-black); reference `styles.css` via `<link>` (rejected: the page must be self-contained and readable opened directly).

---

## R-11. Determinism: ordering, identity, collisions

**Decision**: Component ordering is the manifest order (canonical). Metadata-only (Figma-only) components and any manifest entry with `figmaNodeId: null` are listed **after** manifest entries, **sorted by id**, each labeled with its discovered status (`missing-figma-node`, `unmapped`, …). Stable identity ≠ display name; collisions in display name are reported, never merged; duplicate Figma node ids are inherited verbatim from the drift report (not re-derived).

**Rationale**: the spec (FR-011/FR-012/FR-062) requires deterministic ordering, stable identity, collision reporting, and **no redefining or guessing**. The ordering rule is reused verbatim from the spec and 004 vocabulary.

**Alternatives considered**: alphabetical ordering (rejected: manifest order is canonical); silent dedup on name collision (rejected: name collisions are a reported finding, never a merge).

---

## R-12. Stale rule: drift-state-driven only

**Decision**: `stale`/`out-of-date` is shown only when the recorded drift state says so — the drift report's `fresh: false`, `manifest-hash-mismatch`, or a `syncStatus` of `out-of-date`. The catalog **re-runs the 004 pure `computeDrift`** (imported from `sync/domain/drift.ts`) with the same inputs the skill passes (manifest + state + optional metadata) — it never re-derives or re-implements the drift logic, it presents what the 004 layer computes. `now`/`runId` are injected deterministically and never embedded in the page (the page shows only per-entry `status`/`reasons`/`duplicates`/`fresh` — never `runId` or `timestamp`). **Metadata absent** (degraded run): the catalog does NOT run `computeDrift` with an empty metadata object — that would fabricate `missing-figma-node` for every component; instead it computes a local honest fallback: `fresh = hashManifest(manifest) === syncState.manifestHash`; per-component status = sync-state.json's per-component status (unknown stays unknown); reasons = `manifest-hash-mismatch` when `!fresh`; **no Figma-derived reasons or statuses are claimed**, and the Figma side shows `unknown` with the reason "metadata not passed". The catalog never re-derives staleness from a timestamp alone, never invents a staleness threshold, and never shows a fresh date as implying `in-sync`.

**Rationale**: the spec (FR-048, Stale rule) and 004 both forbid time-based staleness inference. A date is never the basis for `stale`; the reference clock is the generation time, and a component whose last-successful sync is old shows whatever status the recorded state says.

**Alternatives considered**: a time-based staleness threshold (rejected: invents a threshold the spec forbids); never showing staleness (rejected: the spec requires it when the drift state says so).

---

## R-13. Safety and privacy

**Decision**: The catalog is XSS-safe by construction (no scripts; no event handlers; no `javascript:` URLs; no remote content; all component/note-derived strings inserted as text nodes; the generator embeds only generator-owned markup and the sanitized extracted sub-tree). It leaks nothing: no secrets, no tokens, no vault content, no absolute paths, no hostnames. The only per-component volatile content is the isolated generated-at field.

**Rationale**: constitution Principle II (XSS prevention, no secrets, fault tolerance) and the spec (FR-009/FR-057/SC-009). The preview extraction sanitizes markup before embedding; synthesized fixtures contain no vault data.

**Alternatives considered**: rendering raw extracted markup (rejected: a hostile fixture or corrupted render would inject markup); embedding vault content (rejected: privacy violation).

---

## R-14. Reuse of the 004 vocabulary, never redefinition

**Decision**: The catalog consumes the 004 vocabulary verbatim: `in-sync`/`out-of-date`/`unmapped`/`unknown` (sync status); `missing-figma-node`/`missing-code-path`/`manifest-hash-mismatch`/`variant-coverage-gap`/`duplicate-node-id`/`unmapped-entry`/`unknown-variant-axis` (reasons); `full`/`partial`/`none` (variantCoverage). It never invents silent synonyms, never silently redefines a term, and never mutates the 004 records.

**Rationale**: the spec (FR-014/FR-060/SC-011) and 004's canonical vocabulary. An honest catalog must speak the same language as the sync layer it reports.

**Alternatives considered**: inventing a parallel vocabulary (rejected: confuses the two layers).

---

## R-15. What the catalog does NOT do (explicitly out of scope)

- Does not run or trigger sync; does not plan, apply, or audit; does not mutate the manifest, state, or audit; does not create, edit, or delete Figma components; does not import the plugin; does not render the plugin's live vault view; does not embed any AI/network call; does not ship to plugin users.
- Does not implement the full per-parameter Figma probe: the Figma-side parameter capture is a session-side step in the `usm-figma-sync` skill (deferred to the tasks phase). Until it lands, the Figma side reports `unknown`.

---

## R-16. Verification tasks

- [ ] The preview-map selectors (R-2) and intended render targets are verified at implementation time; any that do not verify are shown `preview-unavailable` with the reason, never silently replaced.
- [ ] The session-side metadata shape (parameters, screenshot, provenance — R-5) is captured/recorded in the 005 tasks; the current fixture is extended at that time.
- [ ] The Button (`204:462`, Buttons section `198:287` — user-confirmed deviation) renders `preview-unavailable` (expected) and is checked against the Buttons-section metadata parity rule so it is not mis-reported as missing.
- [ ] jsdom/esbuild temp-bundle determinism and deletion are covered by integration tests.
- [ ] The page is accessible (keyboard-navigable anchors, image alts, marker text without color, `prefers-*` reduced motion).
