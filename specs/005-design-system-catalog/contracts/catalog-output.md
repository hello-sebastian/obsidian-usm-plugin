# Contract: Catalog Output (`docs/design-system-catalog/index.html`)

**Version**: 1.0
**Spec ref**: FR-003/FR-007/FR-011/FR-017/FR-023/FR-039/FR-048/FR-057/SC-009/SC-013

## Structure (semantic)

- `<header>` — self-describing: what the page is, when generated (generated-at), what it was generated from (manifest/state/metadata provenance), the comparison vocabulary, what is **not** verified.
- `<nav aria-label="Components">` — stable anchor list (`id="component-<id>"`).
- `<main>` — ordered `<section id="component-<id>" data-component-id="<id>" data-status="..." data-verdict="...">` per entry.
- Each entry contains (in order): header (name + id + **stable `id` + display name** + **product status** (`unknown` honestly when not known) + code location (verbatim `codePaths`, FR-013) + **linked Figma reference** (source/file + node/component id + authoritative side where known, else explicit `missing-figma-node` / `unmapped`, FR-013) + status + sync date), live preview (or fallback marker), parameter comparison table, screenshot block, sync status/date + stale marker, warnings.
- A **zero-component manifest** renders a valid page: header + empty entry list + an explicit `zero components` marker — never an error, never a blank/broken file.

## Identity & collisions

- Stable anchor: `component-<id>` (never the display name). `data-component-id` carries the stable id verbatim.
- Display names may collide — the page reports the collision as a page-level warning; entries are never merged.
- Ordering: manifest order; Figma-only/code-only entries appended sorted by id, each labeled with its discovered status.

## Determinism

- Byte-identical except the single isolated `generated-at` field — no other volatile bytes.
- No absolute paths, hostnames, or external network assets.
- UTF-8, `\n` line endings, trailing newline.

## Accessibility

- Keyboard-navigable anchors; `<img alt>` text; marker text readable without color; no scripts; theme-respecting; no fixed non-scrollable sizing.
- The page is never executed — no `<script>`, no event handlers, no `javascript:` URLs.

## XSS / safety

- Only generator-owned markup is embedded; all component/note-derived strings are inserted as text nodes.
- `<script>`/`<style>`/`<iframe>`/event-handler attributes and `javascript:` URLs are stripped from extracted sub-trees before embedding.

## Preview rules

- ≤ 4 inline variants including the default; further variants enumerated in the comparison table with a `+N more` marker.
- A visual match in a live preview is **never** asserted as a parameter `match` — per-parameter verdicts come only from comparing values (FR-022); the same holds for the screenshot — it is never evidence of `match` (FR-041).
- Recursion: a preview that itself renders a cataloged component is shown as **static markup** (depth cap 1); nested-component failure is contained per entry.
- Missing/fallback previews render an explicit marker with a reason, never a fabricated image. A preview that renders but cannot be made reproducible (clock/randomness survived) carries a `nondeterministic` marker and is never claimed reproducible.

## Screenshot rules

- Referenced `<img src="screenshots/<id>.png" alt="...">` — never embedded base64.
- Missing/corrupt/zero-byte → `screenshot-unavailable` + reason; never a broken `<img>` presented as a screenshot.
- Hidden-layer caveats shown as notes; never counted as `match`.

## Sync rules

- Sync date from `sync-state.json` + manifest `lastSyncedAt` (last **successful** sync), normalized to UTC ISO-8601, original retained; component-level `lastSyncedAt` is the manifest's, never the last attempt. Per-parameter sync provenance is **not available in the data** — shown as `unknown` honestly, never invented; conflicting per-side dates are reported, never merged.
- Stale marker from drift state only — the page re-runs the 004 pure `computeDrift` (never re-implements it); when metadata is absent, a local honest fallback is used (`fresh = hashManifest(manifest) === syncState.manifestHash`; per-component status from sync-state.json; `manifest-hash-mismatch` when `!fresh`). Never timestamp-derived.
- generated-at vs sync date kept as separate fields in separate regions; never substituted.
- Product status (stable/beta/experimental/deprecated/internal…) is `unknown` for every entry — the manifest and state carry no such field; never guessed.
