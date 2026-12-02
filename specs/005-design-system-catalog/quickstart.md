# Quickstart: Design System Catalog (Phase 1)

**Date**: 2026-12-02** | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

Runnable validation scenarios. Each is self-contained and verifiable with the repo's existing tooling (`npm test`, `node sync/scripts/catalog.ts`).

## A. Generate the catalog (happy path)

1. From the repo root, run `node sync/scripts/catalog.ts --figma .cache/figma-sync-<timestamp>.json --out docs/design-system-catalog` (the skill passes the session-side metadata; see the `usm-figma-sync` skill — `.cache/figma-sync-<timestamp>.json` is the skill's temp-file pattern, never committed).
2. Expect exit code 0; stdout JSON with `status: "ok"`; `docs/design-system-catalog/index.html` created.
3. Open the page: header self-describing; every manifest component present in manifest order; each entry has an anchor, an anchor-stable product status (`unknown` honestly — no stable/beta/experimental field exists), code location (verbatim `codePaths`), a preview (or an honest fallback marker), a parameter comparison table, a screenshot block, a sync date/status, and a `+N more` marker where > 4 variants; nav anchors all work.
4. **Zero-component case**: with a manifest containing zero components, expect exit 0 and a valid page (header + empty entry list + explicit `zero components` marker) — never an error.

## B. Determinism check (SC-008/SC-013)

1. Generate twice (same inputs).
2. Diff the two pages byte-for-byte — the only difference must be the isolated `generated-at` region.
3. Confirm no absolute paths, hostnames, or network references appear anywhere in the page.

## C. Preview fallback honesty (SC-002/SC-014)

1. Run with a metadata file that lacks parameters (or omit `--figma`).
2. Entries whose components render show the real preview; entries whose components cannot render (e.g. Button with `Modal`) show an explicit `preview-unavailable` marker with a reason; Figma-side parameters render `unknown` with the reason, never fabricated.
3. Confirm no fabricated preview appears anywhere in the page; a preview that renders but cannot be made reproducible carries a `nondeterministic` marker.

## D. Stale/drift honesty (FR-048)

1. Run with a state whose components are drift-marked (`fresh: false` / `manifest-hash-mismatch` / `syncStatus: "out-of-date"`).
2. The page re-runs the 004 pure `computeDrift` (never re-implements it); each affected entry shows the stale marker; others show whatever status the recorded state says.
3. With metadata absent (skill-degraded run), confirm the honest fallback: `fresh = hashManifest(manifest) === syncState.manifestHash`; per-component status from sync-state.json; `manifest-hash-mismatch` when `!fresh`; Figma side `unknown` with reason "metadata not passed" — never an invented Figma status or reason.
4. No timestamp-based staleness is invented.

## E. Atomic write + degradation (FR-004/FR-059)

1. Corrupt an input mid-generation (or make the preview map invalid); expect non-zero exit, `{ "status": "error", "error": { code, message } }` on stdout, and **no** overwrite of a previously good page.
2. Remove/corrupt `styles.css`; expect exit 1 with the exact reason; no partial page.
3. Delete a screenshot referenced by the page; the entry shows `screenshot-unavailable` + reason (never a broken image).

## F. Stable anchors & vocabulary (SC-011)

1. Confirm every entry has `id="component-<id>"`, `data-component-id="<id>"`, `data-status="..."`, `data-verdict="..."`; anchors are stable across regenerations.
2. Confirm sync vocabulary matches 004 (`in-sync`/`out-of-date`/`unmapped`/`unknown`; `missing-figma-node`; `variant-coverage-gap`; …) — never invented.

## G. Accessibility (SC-009)

1. Keyboard-navigate all anchors and entries; no focus traps; all images have `alt`; marker text readable without color; no scripts on the page; page reads well in light/dark and reduced-motion modes.

## H. Not for the plugin (FR-058)

1. Confirm `src/` never imports `sync/` and no plugin file references `docs/design-system-catalog/`.
2. Confirm the catalog is never an `npm run` trigger and is only produced by the `usm-figma-sync` skill.

## Rollback / recovery

- The generated page is a dev artifact — deleting it is safe; the next catalog run regenerates it.
- If the page is ever left in a bad state, restore it by re-running the generator (the skill) or by checking out the committed version.
