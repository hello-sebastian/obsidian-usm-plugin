---
name: "usm-figma-sync"
description: "Repo-side Figma/Code component sync for the USM plugin — reads the manifest + state, reports drift, drives a user-confirmed sync flow (plan → confirm → apply → audit) via deterministic scripts and the Figma Desktop bridge, then regenerates the design-system catalog as the final content step. The single developer trigger for the 004-figma-component-sync layer."
---

# USM Figma Sync

This skill orchestrates the repo-side Figma component-sync layer. It is the
**single developer-facing trigger** (`/usm-figma-sync`, e.g. "check component drift").
The deterministic scripts (`sync/scripts/*.ts`) are building blocks invoked by this
skill — they are never run on their own, never exposed as `npm run` scripts, and
never imported by the plugin (`src/`).

It requires no knowledge outside this repository and never touches the user's
private Obsidian vault. The deterministic layer stays testable with no Figma, no
LLM, and no network: Figma metadata enters as JSON, never via direct calls from
the scripts.

## Prerequisites

- **Figma Desktop** app installed with the **Desktop Bridge** plugin running in the
  **USM-Obsidian-Board** file (the `Local · ready` pill). Without it, no MCP tool can
  reach Figma — see Troubleshooting.
- **`FIGMA_ACCESS_TOKEN`** exported in the shell env (never in the repo). The bridge
  reads it via `{env:FIGMA_ACCESS_TOKEN}` substitution in
  `.opencode/opencode.json` (`mcp.servers["figma-console"]`, `codemode: false`) —
  never as a literal.
- The **MCP bridge registered in `.opencode/opencode.json`** (confirmed by the user).
  If it is missing/disabled, report the failure (E-2) and stop — do not improvise a
  different access path.
- **Node.js 26.x** (native type stripping — no build step, no npm dependency).
- A clean checkout on branch `004-figma-component-sync`; `npm install` run.

## Figma access (session-side, never in scripts)

The deterministic scripts never fetch Figma metadata. The session does it:

1. Confirm the bridge is up (`figma_get_status` / `figma_diagnose` if available —
  health checks), then pin the target file: `figma_navigate({ url: <USM-Obsidian-Board file URL>, lock: true })`.
   The pinned file is where any write batch must route; never write to another file.
2. Read the Figma metadata as JSON: file key, section node, each top-level component's
   `nodeId`/`name`/`kind`/`nested`, plus `variablesUsed`/`variablesDead` and known
   `duplicates[]` (e.g. the Chevron Backward pair `25:2036`/`25:2040` — reported, never merged).
   **Capture `parameters[]` per component too** — the component's own fill/stroke/sizing/boolean
   parameters as `{ name, value?, token?, resolvedValue?, provenance?, mode? }` (the `parameters[]`
   shape the catalog's comparison stage consumes). The Figma side must never be guessed from the
   render: if the bridge cannot provide a parameter, leave it out — the catalog honestly marks it
   `missing-in-figma`, never fabricated.
   **Also capture, per component:**
   - `nestedElements[]` — the DEFAULT variant's nested structure: `{ name, kind, nodeId?, depth, width?, height?, borderRadius?, gap?, padding? ([l,r,t,b]), layoutMode?, fill?: { value, opacity? }, stroke?: { value, opacity? }, strokeWeight?, fontFamily?, fontStyle?, fontSize?, lineHeight?, letterSpacing?, opacity?, note? }`. Nested `INSTANCE`/`COMPONENT`/`COMPONENT_SET` nodes terminate exploration — record the node with a stop note (`note: "nested component instance — exploration stopped"`), never recurse into it. `depth` is 1-based (1 = direct child of the default variant root). This is NOT a CSS-class mapping.
   - `variants[]` (component sets only) — one record per variant: `{ name, nodeId?, default?, parameters? }` — the variant name (`"State=Default, Variant=Ghost"`) plus its root-level captured Figma-side parameters. The default variant stays in `parameters[]` (headline comparison); `defaultVariant` carries the default variant name. Single components: omit `variants[]`/`defaultVariant`.
   - `note?` — an honest capture/coverage note, rendered verbatim.
   **Always read the Buttons section too** — the Button (figmaNodeId `204:462`, Buttons
   section `198:287` — the documented user-confirmed deviation, audit run-20261201T003506-773721)
   is in the manifest, so every drift report covers its scope: pass the Buttons-section
   metadata as part of the same `components[]` so its `figmaNodeId` resolves in the report
   instead of reporting `missing-figma-node`. Any other component outside the Components
   section is handled the same way. Node IDs are not interchangeable across sections — pass
   the Button's `nodeId` as-is from `198:287`, never from the Components-section search.
   Name MCP tools at prompt-level only (e.g. `figma_get_file_data`, `figma_get_component`,
   `figma_search_components`, `figma_analyze_component_set`, `figma_get_variables`).
   **Check the installed version before trusting the surface** — if a documented tool is
   missing, degrade to reporting and say so; never assume the surface from docs and
   never hand-code around it.
3. Validate the JSON before passing it to any script — it must be well-formed:
   `fileKey` + `nodeId` strings, non-empty `components[]` with at least `nodeId` + `name`
   each (E-18 — the scripts refuse empty/missing metadata, but pass complete data rather
   than relying on their refusal).

## Tool-surface verification (T-1, pre-flight)

Before **any** Figma-side mutation (step 6, Figma-side outcomes), confirm the documented
figma-console tools used in this skill exist in the installed version — the reads listed in
the Figma-access section (`figma_get_file_data` / `figma_get_component` /
`figma_search_components` / `figma_analyze_component_set` / `figma_get_variables`) and the
bounded in-place mutation tools (`figma_rename_node` / `figma_set_description` / native slot
tools). If any documented tool is missing from the installed version, say so and degrade to
reporting for direct in-Figma acceptance — never hand-code around it. Record the result
(which tools were confirmed, and the installed version/surface) in the run record/audit
details. Skipping this check is a spec violation (research.md R-13 / R-1).

## The flow

Run the deterministic scripts from the repo root. The intent and metadata are passed
by file — never as inline JSON — and **always** via `.cache/figma-sync-<ts>.json`
(see Temp-file hygiene).

1. **Read** — `node sync/scripts/report.ts --manifest design-system.map.json --state sync-state.json --figma <metadata>`
   → drift report (per-component status/reasons, `unmapped[]`, `fresh`). Present it in chat — per component, surface
   the status/reasons **and** the clickable dev-mode reference (`figmaNodeId` / `devModeUrl`, null when unmapped) so the user can open the exact node.
   A documented deviation entry (Button, Buttons section `198:287`) reporting `missing-figma-node` means the step-2 metadata was mis-composed — report that honestly
   to the user (do NOT quietly mark it resolved; do NOT skip the entry).
2. **Baseline (only when stale)** — if the report says `fresh: false` or the manifest hash
   no longer matches sync-state: `node sync/scripts/apply.ts --baseline-only --manifest design-system.map.json --state sync-state.json`
   → resets state to `unknown`/null + manifest `syncStatus: "unknown"` + appends an audit
   record (scope `[]`). Never skipped silently; no sync proposal is made before this lands.
3. **Plan** — translate the user's conversational request into ops (judgment — the
   deterministic layer never invents intent) and write the intent file
   (`{ direction, summary, ops: [{ id, type, component, description, details? }] }`,
   ops are the only source of truth for the plan). Run:
   `node sync/scripts/plan.ts --manifest design-system.map.json --state sync-state.json --figma <metadata> --intent <intent>`
   → JSON plan with `planHash`, `safetyVerdict`, per-op `safetyRefused`. Exit 1 means a
   safety rule refused (report it; nothing may be applied).
4. **Confirm** — show the plan to the user: ops, components, diffs, risk. The user confirms
   or rejects per op or collectively. Nobody else's confirmation counts; the `--confirm`
   flag must match the hash of the plan the user saw (E-13).
5. **Apply** — `node sync/scripts/apply.ts --plan <plan.json> --confirm <plan-hash>`.
   Mechanical code-side ops (`css-class-insert`, `manifest-entry-append`) are applied and
   verified; `manifest-update`/`judgment`/`figma-mutation`/`audit-only` ops are session-side —
   never auto-applied. Figma-side mutations go through the bridge (see Figma-side rules).
   The confirmed apply is idempotent (E-24) — the same confirmed plan is refused, never applied twice.
6. **Figma-side outcomes** — after a confirmed plan, the session records any Figma-side
   edits it performed (never the plan's mechanical ops — those already landed).
7. **Audit (always)** — build the final run record (`{ runId, timestamp, direction, outcome, scope[], ops[] }` —
   one op per proposal, `decision: "confirmed" | "rejected" | "pending" | "not-proposed"`,
   `refusedBySafety: true` for safety-refused ops, `details` carrying the clickable node reference —
   `figmaNodeId` + `devModeUrl` computed from the metadata's `fileKey` + the component's node id, never hand-typed —
   plus any session-side outcome (file/diff/`op` kind))
   and append it: `node sync/scripts/apply.ts --audit-only --record <record.json>`.
   **Every run ends with this step** — confirmed, rejected, or pending.
8. **Generate catalog** — on every full run (confirmed, rejected, or pending), after the
   audit step and before the final report, from the repo root:
   `node sync/scripts/catalog.ts --manifest design-system.map.json --state sync-state.json --figma <session-metadata.json> --out docs/design-system-catalog`
   (the metadata travels as a temp file — the skill's `.cache/figma-sync-<ts>.json` pattern —
   and every temp file is deleted after the run, or on failure, whether or not the run succeeded).
   The page is the committed, one-page dev artifact at `docs/design-system-catalog/index.html` —
   the skill/generator produce it, never commit it; the developer commits it.
   - Screenshots are refreshed at metadata-capture time (skill-side, via the Figma bridge
     export/screenshot tool when Figma-side data is refreshed — naming `<component-id>.png`, the same
     `<component-id>.png` the generator reads), saved to `docs/design-system-catalog/screenshots/`.
     The generator never writes them.
   - Never a sync trigger, never an apply trigger: this step invokes only `catalog.ts` — no
     `report.ts`/`plan.ts`/`apply.ts` call, no `npm run` entry, no plugin import.
9. **Report** — show the final outcome in the chat session: what applied, what refused
   (with reasons), what's pending user decision, the audit file location, and the catalog
   page path (link it — it is the committed page; the developer commits it). Never a verbal
   "all done" without the record.

## Figma-side rules (L1 — session discipline, not code enforcement)

- **Bounded mutation tools only** for in-place edits — e.g. `figma_rename_node`,
  `figma_set_description`, native slot tools (`figma_append_to_slot`, `figma_reset_slot`).
  Never `figma_execute` for anything that can delete/redraw/replace Figma content.
  Never delete nodes/variables/properties; never overwrite instances; never replace the token system.
- **Never edit the private file's design content** beyond what the user explicitly requested.
- **Published file → library update flow**: if the file is published as a library, Figma-side
  changes flow through publish + consumer review/accept (user-requested, in-session) — the
  library publish/review/accept flow is NOT covered by the MCP surface (R-1), so it is **manual**:
  never performed silently; the skill reports that a publish + review/accept step is required
  and the user must run it (E-9). If the file is not published / has no publishing rights (E-10),
  report the change for direct in-Figma acceptance — never silent application.
- Component creation, token-system replacement, and asset creation are out of scope — the
  layer does not create components (Button/other components are a future use).
- Re-validate immediately before apply: if the Figma file was edited by someone else between
  the MCP read and the apply, refuse and ask the user to re-review (E-19) — never overwrite.
- Hidden layers in the Figma file → report the inspection gap; never pretend a clean visual
  review is possible (E-6).

## Temp-file hygiene (C2)

- Pass Figma metadata, the intent file, and the run record via `.cache/figma-sync-<ts>.json`
  (gitignored). **Delete every temp file after the run — or on failure** — whether or not the
  run succeeded.
- Never log, embed, or store raw metadata beyond the report/audit. No raw metadata in stdout,
  `sync-state.json`, or `sync-audit.json`. Never commit tokens, metadata, or temp files.

## Never-touch rules (FR-013)

- Never add an `npm run` script for the skill or the sync engine — the skill is the only trigger.
- Never invoke the scripts outside this flow (no ad-hoc direct runs).
- Never commit `FIGMA_ACCESS_TOKEN` or any token material — env var only.
- Never bypass the confirmation gate by hand-crafting a plan file.
- Never run `apply.ts` against the real repo without a `--confirm` hash the user reviewed.

## Failure modes (E-2/E-6/E-12/E-13/E-19)

| Symptom | Action |
|---|---|
| Bridge unavailable / MCP read fails | Report the failure; leave both sides unchanged — no half-apply (E-2). Do not skip the unread step and continue. |
| User rejects the plan | Nothing applied. Record the rejected/pending ops via `--audit-only` (E-12/E-13). Never apply the remainder. |
| Figma edited between read and apply | Re-validate (plan hash + re-read state) before apply (E-19); if changed, refuse and ask for re-review. Never overwrite. |
| Hidden layers / incomplete inspection | Report the gap; never present a clean review as possible (E-6). |
| `--audit-only` refusal (corrupt/truncated audit file) | Report and leave the file untouched (E-21) — never hand-fix or overwrite. |

Always finalize the run with `--audit-only` (step 7) — confirmed, rejected, or pending.

## Exit codes (scripts)

- `report.ts`: 0 ok · 2 missing/malformed input (E-18) · 3 unexpected
- `plan.ts`: 0 pass · 1 safety-refused (nothing applies) · 2 missing/malformed input · 3 unexpected
- `apply.ts`: 0 applied · 1 refusal/failure (nothing half-applies) · 2 missing/malformed input · 3 unexpected
- `validate.ts`: 0 ok · 1 validation failure
- `catalog.ts`: 0 ok · 1 invalid input · 2 write failure · 3 unexpected

## Never do

- Never run `apply.ts` against the real repo without a user-reviewed `--confirm` hash.
- Never commit tokens, metadata, or temp files.
- Never edit the private Figma file's design content without explicit user request — beyond the
  confirmed plan, no Figma-side write happens.
- Never bypass the confirmation gate.
- Never use the sync layer as a component creator.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Bridge unreachable | Figma Desktop not running or Desktop Bridge plugin missing — start Figma Desktop and the bridge; if the pill shows not-ready, stop and report (E-2) |
| `figma-console` tools missing from the session | The bridge is disabled/misconfigured in `.opencode/opencode.json`, or the installed version differs from docs — report the failure; do not improvise (E-2) |
| `report.ts` exits 2 | metadata input missing/empty — re-read via the session; do not pass a stale/empty file (E-18) |
| `plan.ts` exits 2 | intent/metadata malformed — fix the intent file, never hand-craft a plan to pass the gate |
| `apply.ts` exits 1 | confirmation hash mismatch or safety refusal — re-review the plan; nothing was applied |
| `sync-audit.json` corrupt/truncated | the script refuses to append — report and leave it untouched (E-21) |
