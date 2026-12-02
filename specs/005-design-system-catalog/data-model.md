# Data Model: Design System Catalog (Phase 1)

**Date**: 2026-12-02** | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

The catalog consumes the 004 documents read-only and produces the page. No new persisted entities live in the plugin; the catalog is a pure function of its inputs plus the ignored-clock `generated-at` field. The entities below are the in-memory shapes the deterministic layer passes around — nothing here is stored outside `docs/design-system-catalog/`.

## Entities

### E-1. ManifestComponent (read-only, from `design-system.map.json`)

The canonical top-level component identity. The catalog never mutates it (FR-060).

| Field | Type | Source | Notes |
|---|---|---|---|
| `id` | string | manifest | stable id; the catalog's primary key; anchor source |
| `name` | string | manifest | display name; may collide — collisions reported, never merged |
| `figmaNodeId` | `string \| null` | manifest | `"204:462"` for Button; `null` → `missing-figma-node` |
| `codePaths` | string[] | manifest | files, informational; never used for selector inference |
| `variants` | VariantAxis[] | manifest | per-component variant axes |
| `variantCoverage` | `full \| partial \| none` | manifest | passed through verbatim |
| `syncStatus` | `in-sync \| out-of-date \| unmapped \| unknown` | manifest | passed through; never re-derived |
| `lastSyncedAt` | `string \| null` | manifest | last **successful** sync; normalized to UTC ISO-8601 |
| `duplicates` | DuplicateRef[] | manifest | passed through verbatim (never re-derived) |
| `notes` | string \| null | manifest | passed through verbatim |

### E-2. VariantAxis (read-only, from manifest)

| Field | Type | Notes |
|---|---|---|
| `name` | string | axis name (e.g. `Size`, `State`, `Fill`) |
| `values` | string[] | all declared values |

### E-3. SyncState (read-only, from `sync-state.json`)

| Field | Type | Notes |
|---|---|---|
| `version` | `1` | passed through |
| `lastSyncRunId` | `string \| null` | `unknown` when null |
| `lastSyncAt` | `string \| null` | normalized to UTC ISO-8601 |
| `manifestHash` | `string` | passed through; compared for staleness only |
| `components` | `Record<id, { status, lastSyncedAt }>` | per-component `in-sync`/`out-of-date`/`unmapped`/`unknown` |

### E-4. SessionMetadata (read-only, from `--figma <file>`)

The session-side JSON (not read by the script's deterministic layer beyond what the CLI parses). The shape is the 004 metadata + the catalog's honesty additions:

```json
{
  "fileKey": "abc123",
  "nodeId": "204:462",
  "components": [
    {
      "nodeId": "204:462",
      "name": "Button",
      "kind": "COMPONENT",
      "nested": false,
      "parameters": [
        { "name": "State", "value": "default", "mode": "default", "provenance": "figma" }
      ],
      "screenshot": { "src": "screenshots/button.png", "capturedAt": "2026-12-01T23:05:00Z", "scale": 1, "size": "120x40", "variant": "default", "mode": "light", "hiddenLayers": [] },
      "devModeUrl": "https://www.figma.com/design/<fileKey>/...?node-id=204-462"
    }
  ]
}
```

| Field | Type | Notes |
|---|---|---|
| `parameters` | `{ name, value, mode?, provenance?, token?, resolvedValue? }[]` | **may be absent** — honest `unknown`, never invented; `token`/`resolvedValue` (e.g. `{ name: "color", value: "var(--text-normal)", token: "--text-normal", resolvedValue: "#111" }`) carried only when the session passes them; absent → `unknown`, never invented |
| `screenshot` | object \| null | referenced path; presence validated read-only |
| `hiddenLayers` | string[] | caveats shown as notes |
| `devModeUrl` | string \| null | passed through, only used by the skill report |

### E-5. CatalogEntry (in-memory, per component)

The unit the page renders. Built purely from E-1..E-4 + preview output.

| Field | Type | Notes |
|---|---|---|
| `id` | string | stable, never redefined from `name` |
| `name` | string | display name; may collide → reported |
| `codeLocation` | string[] | **verbatim `codePaths` from the manifest** (FR-013); never re-parsed or invented |
| `productStatus` | `string \| unknown` | stable/beta/experimental/deprecated/internal… — **the manifest and state carry no such field → rendered `unknown` honestly for every entry** (FR-013) |
| `status` | `in-sync \| out-of-date \| unmapped \| unknown` | from manifest+state; never re-derived |
| `figmaNodeId` | `string \| null` | passed through |
| `figmaReference` | object \| null | linked Figma reference where known (FR-013): `{ source/file, node/component id, authoritativeSide? , devModeUrl? }` — else explicit `missing-figma-node` / `unmapped`, never invented |
| `order` | number | manifest order |
| `warnings` | string[] | honest notes: preview fallback, comparison, sync, hidden layers, duplicates — one warning per issue, never merged |
| `preview` | PreviewResult | see E-6 |
| `comparison` | ParameterVerdict[] | see E-7 |
| `screenshot` | ScreenshotRef \| null | see E-8 |
| `syncDate` | `string \| null` | UTC ISO-8601 + original |
| `stale` | boolean | drift-state-driven only (R-12) |

> **FR-011 states**: hidden/disabled/deprecated/experimental/internal/unpublished/unrenderable components are **listed**, never dropped — the state is shown via `warnings`/`preview` state when known (e.g. unrenderable → `preview-unavailable` with reason), else the entry shows the explicit `unknown` default — never invented.

### E-6. PreviewResult

| Field | Type | Notes |
|---|---|---|
| `state` | `rendered \| preview-unavailable \| preview-error \| renders-nothing` | exhaustive — `missing-fixture` is **not** a distinct state: a missing/undeclared fixture is `preview-unavailable` with `reason: "missing-fixture"` |
| `nondeterministic` | boolean | true when a rendered preview could not be made reproducible (e.g. clock/randomness survived) — shown with a `nondeterministic` marker, never claimed reproducible |
| `markup` | string \| null | sanitized extracted markup (only when `rendered`) |
| `reason` | string \| null | required for every non-`rendered` state |
| `error` | string \| null | only for `preview-error` |
| `context` | `{ variant, state, theme, locale, viewport }` | the render context — locale stated whenever the component renders differently per locale (never invented) |
| `variants` | PreviewVariant[] | ≤ 4 inline (including default); `+N more` marker |

### E-7. ParameterVerdict

| Field | Type | Notes |
|---|---|---|
| `name` | string | parameter name — CSS property/declaration name, **sorted alphabetically** (deterministic key) |
| `codeValue` | string \| null | from `styles.css` declaration, with source + provenance |
| `codeToken` | string \| null | token name (`--text-normal`) when the declaration references one — resolved via `styles.css` custom-prop definitions; absent → `unknown`, never invented |
| `codeResolvedValue` | string \| null | resolved token value when the token resolves; else `unknown` |
| `figmaValue` | string \| null | from session metadata; null when absent |
| `figmaToken` | string \| null | token name from session metadata parameters; absent → `unknown`, never invented |
| `figmaResolvedValue` | string \| null | resolved value from session metadata parameters; absent → `unknown` |
| `codeSource` | string \| null | declaration source (selector + line) |
| `figmaProvenance` | string \| null | e.g. "figma" vs "default" |
| `verdict` | `match \| mismatch \| unknown \| not-applicable \| missing-in-code \| missing-in-figma \| not-comparable` | exhaustive — token-bound equality and raw-value equality are reported **separately** (R-7); a broken/missing token reference is never `match` |
| `provenanceNote` | string \| null | e.g. "default vs explicitly-set-equal" |

### E-8. ScreenshotRef

| Field | Type | Notes |
|---|---|---|
| `src` | string | relative path `screenshots/<id>.png` |
| `state` | `available \| unavailable \| missing-file \| corrupt` | exhaustive (internal) — displayed per FR-039 as `screenshot-unavailable`/`screenshot-missing`/`screenshot-failed` (never a broken image presented as a screenshot); `not-applicable` when no Figma counterpart |
| `reason` | string \| null | required when not available |
| `provenance` | `{ capturedAt, variant, mode, scale, size, hiddenLayers }` | from session metadata |
| `relationshipToSync` | string \| null | passed through from session metadata |

### E-9. CatalogPage (output)

| Field | Type | Notes |
|---|---|---|
| `generatedAt` | string | **the only volatile byte**; isolated in header |
| `entries` | CatalogEntry[] | manifest order + sorted-by-id appended |
| `warnings` | string[] | page-level (e.g. collisions) |
| `header` | object | self-describing: what, when, from what, vocabulary, not-verified |

### E-10. PreviewMap (new, from `sync/scripts/catalog-preview-map.json`)

| Field | Type | Notes |
|---|---|---|
| `components` | `Record<id, PreviewTarget>` | exhaustive per manifest id |
| `defaultInlineCap` | number | default 4 |
| `fallbackReason` | string | per-component reason when no renderer |

### E-11. PreviewTarget

| Field | Type | Notes |
|---|---|---|
| `module` | string | e.g. `src/ui/story-card.ts` |
| `export` | string | e.g. `createStoryCard` |
| `fixture` | object | **checked-in, synthetic, deterministic fixture**: a fixed `GridModel`/`StoryEntry`/variant context (fixed timestamp `2026-01-01T00:00:00Z`, no `Date.now()`, no vault content) — per-component shape is implementation-time verified (R-3/R-2), never inferred; absent fixture → `preview-unavailable` with `reason: "missing-fixture"` |
| `extractor` | string | selector to extract |
| `variantSelectors` | Record<variant, selector> | per-variant selectors |
| `inlineCap` | number | ≤ 4 |
| `fallbackReason` | string | used when unmapped |

## Relationships

- CatalogEntry → E-1 (manifest), E-3 (state), E-4 (metadata), E-6 (preview), E-7 (comparison), E-8 (screenshot).
- CatalogPage → E-9: ordered entries + warnings + header.
- PreviewMap → E-11: per-component targets.
- PreviewMap is read-only input; the catalog never mutates it.
