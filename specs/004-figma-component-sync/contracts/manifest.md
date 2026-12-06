# Contract: design-system.map.json (manifest)

**Version**: 1 (schema) | **File**: `design-system.map.json` (repo root, version-controlled)

The manifest is the **canonical mapping** between the Figma "Components" section (node 175:232 — 8 top-level entities) and the code paths in the plugin. It is documentation-grade (identities and variants), never a geometry engine.

## Top-level shape

```json
{
  "version": "1",
  "updatedAt": "2026-11-28T21:05:12Z",
  "components": [
    {
      "id": "icon-frame",
      "name": "Icon frame",
      "figmaNodeId": "25:1995",
      "codePaths": ["src/ui/story-card.ts", "styles.css"],
      "variants": [
        { "kind": "icon", "axis": "Icon", "values": ["Diary", "Body", "Error"], "figmaAxisIds": [], "codeRepresentation": "inline SVG / CSS class" },
        { "kind": "size", "axis": "Size", "values": ["Regular", "Small"], "figmaAxisIds": [], "codeRepresentation": "CSS class suffix" },
        { "kind": "fill", "axis": "Fill", "values": ["True", "False"], "figmaAxisIds": [], "codeRepresentation": "CSS class suffix" },
        { "kind": "active", "axis": "Active", "values": ["True", "False"], "figmaAxisIds": [], "codeRepresentation": "CSS class suffix" }
      ],
      "variantCoverage": "partial",
      "syncStatus": "unknown",
      "lastSyncedAt": null,
      "duplicates": [
        {
          "nodeId": "25:2036",
          "note": "duplicate Chevron Backward — also present as 25:2040; report, never merge"
        }
      ],
      "notes": null
    }
  ]
}
```

## Field rules

- `version` — **required**. Must equal `"1"`. Unknown version → the script **refuses** with a migration message; never silently interpreted (E-22).
- `updatedAt` — **required**. ISO-8601.
- `components` — **required**, non-empty array.
- `components[].id` — **required**. Stable key; unique across the manifest; never a Figma node ID. Identity survives Figma renames.
- `components[].name` — **required**, non-empty.
- `components[].figmaNodeId` — **required field** but may be `null`. `null` is the valid shape for a future component (e.g. Button) that does not exist in Figma yet — SC-003.
- `components[].codePaths` — **required**, non-empty array of repo-relative globs. Each pattern is resolved against the repository root; **zero matches → `out-of-date` finding**, never an invented path.
- `components[].variants[]` — **required**, non-empty array of axes. Allowed `kind` values: `icon | size | fill | active | state`. `values[]` must be non-empty. `figmaAxisIds` may be `[]` when the Figma axis IDs are not yet captured.
- `components[].variantCoverage` — **required**. `full` (all known variants mapped) | `partial` (some) | `none` (no variants tracked).
- `components[].syncStatus` — **required**. `in-sync | out-of-date | unmapped | unknown`. Never invented — overwritten by report/apply per run.
- `components[].lastSyncedAt` — **required**, ISO-8601 or `null` (never synced).
- `components[].duplicates` — **optional**. Array of `{ nodeId, note }`. Known duplicates are reported, **never merged, renamed, or auto-fixed**.
- `components[].notes` — **optional**, string or `null`.

## Write rules (never by the drift report)

- `design-system.map.json` is mutated **only** by `apply.ts` (confirmed `--plan` apply, `--baseline-only`, or an explicit `manifest-update` op in the edit plan) — never by report/drift computation. Drift is read-only.
- `--baseline-only` writes the manifest's per-component `syncStatus: "unknown"` and `lastSyncedAt: null`; it does not mutate `components[]` identity fields.
- `apply.ts --audit-only` never mutates the manifest.
- `syncStatus` is only set from a real computed result (drift) or a confirmed apply — never seeded to `in-sync`.
- `duplicates[]` is never removed by the tool — the user removes entries when they deliberately merge/re-name icons in Figma.

## Required top-level entries today (8)

| id | name | figmaNodeId | Nested axes |
|---|---|---|---|
| `story` | Story | `7:16` | — |
| `chips` | Chips | `7:14` | — |
| `top-instance` | Top instance (Activity/Task/Epic) | `211:694` | — |
| `add-button` | Top instance header /Add button | `211:672` | — |
| `task-column` | Task Column | `21:1978` | — |
| `icon-frame` | Icon frame | `25:1995` | `icon` (20 icons), `size` (Regular/Small), `fill` (True/False), `active` (True/False) |
| `release-header` | Release header frame | `57:191` | `state` (Open/Close) |
| `release` | Release frame | `59:901` | `state` (Open/Closed) |

The Button is **not** in the initial manifest — it is added when the user requests a component. The schema accepts it from day one (`figmaNodeId: null` + `syncStatus: "unmapped"`).

> Deviation (user-confirmed 2026-12-01, e6940e9 / audit run-20261201T003506-773721): the Button is now in the manifest with `figmaNodeId: "204:462"` (Buttons section 198:287 — outside the Components section). It is retained so the next figma → code sync updates button styles in code; a sync that includes the Button must read the Buttons section's metadata, not only the Components section. Reverting/removing it remains the user's call — do not remove silently.
