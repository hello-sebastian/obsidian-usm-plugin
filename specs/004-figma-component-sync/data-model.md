# Data Model: Figma Component Sync

**Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

Entities here carry open/unknown fields for future components — a future entry with `figmaNodeId: null` is the expected state, never a schema change (SC-003). *(Documented exception: the Button is in the manifest today with a real `figmaNodeId` (`204:462`, Buttons section `198:287` — user-confirmed deviation, audit run-20261201T003506-773721 — see contracts/manifest.md).)*

---

## Entity 1 — Component mapping (`design-system.map.json`)

**Purpose**: canonical bidirectional link between a top-level Figma component and its code path. Version-controlled, repo-root, self-describing.

| Field | Type | Required | Notes |
|---|---|---|---|
| `version` | `"1"` | yes | Manifest schema version; unknown → refuse (never silently reinterpret) |
| `updatedAt` | ISO-8601 string | yes | Last modification timestamp of the manifest |
| `components[]` | array of `ComponentEntry` | yes | One entry per top-level Figma component (8 expected today) |
| `components[].id` | string | yes | **Stable key** — identity survives Figma renames; never equals a Figma node ID |
| `components[].name` | string | yes | Human-readable Figma name (e.g. `Story`, `Icon frame`) |
| `components[].figmaNodeId` | string \| null | nullable | Figma node ID (e.g. `7:16`); `null` = unmapped future entry (documented; any future component — the Button is the documented exception with a real `figmaNodeId`) |
| `components[].codePaths[]` | string[] | yes | Globs into `src/ui/`/`styles.css`/`src/domain/` (e.g. `src/ui/story-card.ts`, `styles.css`) |
| `components[].variants` | array of `VariantAxis` | yes | Nested variant axes tracked *within* the mapping (never separate mappings) |
| `components[].variantCoverage` | `"full" \| "partial" \| "none"` | yes | Which variants are known at all (see below) |
| `components[].syncStatus` | `"in-sync" \| "out-of-date" \| "unmapped" \| "unknown"` | yes | Last-reported status; overwritten per run, never invented |
| `components[].lastSyncedAt` | ISO-8601 \| null | yes | Timestamp of the last confirmed sync, or `null` if never |
| `components[].duplicates[]` | array of `{ nodeId, note }` | optional | e.g. Chevron Backward with ids `25:2036` / `25:2040` — reported, never merged |
| `components[].notes` | string \| null | optional | Operator notes, e.g. "7:16 — Story symbol, do not merge with…" |

**VariantAxis** (tracked within the component entry):

| Field | Type | Notes |
|---|---|---|
| `kind` | `"icon" \| "size" \| "fill" \| "active" \| "state"` | The Figma axes; `kind: "icon"` carries a nested `icons[]` list |
| `axis` | string | `"Icon"`, `"Size"`, `"Fill"`, `"Active"`, `"State"` (human labels) |
| `values[]` | string[] | Known values, e.g. `["Regular","Small"]`, `["Open","Close"]` |
| `figmaAxisIds[]` | string[] | Figma-side axis/variant node IDs (if known) |
| `codeRepresentation` | string | How this axis is represented in code (e.g. class suffix, CSS var, template conditional) |

**Validation rules** (enforced by `manifest.ts` before any use):
- `id` is unique and non-empty; `figmaNodeId` is a non-empty string when present, `null` otherwise; `version` is `"1"` or the script refuses (migration, not silent interpretation).
- `codePaths` entries must match at least one existing file in the repo (glob resolution against the repository root); zero matches → `out-of-date`, never an invented path.
- `components[].syncStatus` must be a valid enum value; `lastSyncedAt` must be ISO-8601 when non-null.
- `variants[]` entries must carry a valid `kind`/`axis`/`values[]` triple; `values[]` must be non-empty.
- Duplicate `figmaNodeId`s across components (unless explicitly noted in `duplicates[]`) → `duplicate-node-id` drift finding, never silent acceptance.
- A future entry with `figmaNodeId: null` and `syncStatus: "unmapped"` is valid (a future component's expected shape) — SC-003.

**Relationships**: manifest → Figma (by `figmaNodeId`), manifest → code (by `codePaths[]`), manifest → sync-state (by `id`), manifest → audit (by `runId`).

---

## Entity 2 — Component state (computed, not stored)

**Purpose**: per-component freshness as known by the system. Computed at runtime from `design-system.map.json` + `sync-state.json` + Figma metadata; reported, never written blindly.

| Field | Type | Notes |
|---|---|---|
| `id` | string | `ComponentEntry.id` |
| `name` | string | Display name |
| `status` | enum | `in-sync` / `out-of-date` / `unmapped` / `unknown` (spec's 4-state set) |
| `reasons[]` | string[] | Machine-readable reasons (`missing-figma-node`, `missing-code-path`, `manifest-hash-mismatch`, `variant-coverage-gap`, `duplicate-node-id`, `unmapped-entry`, `unknown-variant-axis`) |
| `lastSyncedAt` | ISO-8601 \| null | From manifest (never from sync-state alone) |
| `variantCoverage` | enum | `full` / `partial` / `none` |
| `duplicates[]` | array | Duplicate node-id finding surfaced for this component |

**Validation rules**: derived, not stored — but `drift.ts` refuses to compute `in-sync` for any entry whose `syncStatus` is `out-of-date` or whose manifest hash no longer matches sync-state (stale state never reads as in-sync).

---

## Entity 3 — Sync request / record (the run)

**Purpose**: a user-initiated action — direction, scope, outcome. Recorded per run.

| Field | Type | Notes |
|---|---|---|
| `runId` | string | Unique per invocation (timestamp + short hash, e.g. `run-2026-11-28T21-05-12Z-a3f9`) |
| `timestamp` | ISO-8601 | When the skills session started |
| `direction` | `"figma-to-code" \| "code-to-figma" \| "read-only"` | Direction of the proposed sync |
| `scope[]` | string[] | Component ids in scope (empty = all mapped) |
| `outcome` | `"applied" \| "pending-user-decision" \| "rejected" \| "failed"` | Final outcome |
| `reason` | string \| null | For `failed`/`rejected`/`pending`, why |

**Validation rules**: a run with `outcome: "applied"` must have ≥ 1 confirmed op; a `pending-user-decision` run must record the ops awaiting confirmation; a run with `direction` but no scope is `read-only`.

---

## Entity 4 — Audit record (`sync-audit.json`, append-only)

**Purpose**: the evidence trail for the local-model goal (FR-011, US4).

| Field | Type | Notes |
|---|---|---|
| `version` | `"1"` | Format version |
| `runs[]` | array of `AuditEntry` | One per invocation; append-only |
| `runs[].runId` | string | See Entity 3 |
| `runs[].timestamp` | ISO-8601 | Run timestamp |
| `runs[].direction` | enum | ditto |
| `runs[].ops[]` | array of `AuditOp` | **Per-component: what was proposed, what was confirmed/rejected/pending** |
| `runs[].outcome` | enum | ditto |

**AuditOp**:

| Field | Type | Notes |
|---|---|---|
| `opId` | string | Stable per-run identifier (e.g. `op-1`) |
| `type` | `"mechanical" \| "judgment" \| "figma-mutation" \| "manifest-update" \| "audit-only"` | How the op is classified — the canonical op-type set used by Entity 4, Entity 7, and the audit contract |
| `component` | string | `ComponentEntry.id` |
| `description` | string | Human-readable description shown to the user |
| `details` | object | Machine-readable op payload (e.g. target file, Figma node, diff summary) |
| `decision` | `"confirmed" \| "rejected" \| "pending" \| "not-proposed"` | What the user did |
| `refused-by-safety` | boolean | True if the deterministic layer refused it (safety rules) — never silently applied |
| `hash` | string | sha-256 (or equivalent) of the exact op JSON shown to the user — the confirmation gate's anchor |

**Validation rules**: append-only — `audit.ts` never overwrites or merges history; a corrupt/truncated file → refuse to append, report, leave the file untouched (E-21). Audit files never contain tokens, secrets, or vault contents.

---

## Entity 5 — Sync pipeline (the orchestrator)

**Purpose**: the deterministic engine + the local agent + the OpenCode skill, producing a per-run report. Not a storage entity — a flow.

**Flow** (each step produces a machine-readable artifact consumed by the next):

1. **Read** — skill reads manifest + sync-state (via `sync/scripts/report.ts` and `io.ts`)
2. **Read-Figma** — skill reads Figma metadata via MCP (no deterministic script does)
3. **Report** — deterministic `report.ts` computes drift + unmapped + duplicates (`drift.ts`)
3a. **Baseline (only when stale)** — when the manifest hash no longer matches sync-state, the skill runs `apply.ts --baseline-only` (manifest → fresh state + fresh manifest `syncStatus: unknown`, audit record) before proposing anything. Never skipped silently.
4. **Plan** — agent translates the user's conversational request into ops; deterministic `plan.ts` builds the validated edit plan (safety-checked)
5. **Confirm** — user reviews the plan (ops, components, diffs, risk) in the chat; confirm/reject per op or collectively
6. **Apply** — deterministic `apply.ts` — requires valid `--confirm` plan hash — applies mechanical code-side ops + writes state (manifest/`sync-state.json`); Figma-side mutations go through the session's MCP (post-confirmation, library flow per FR-009). The session records the Figma-side outcome and final run record, then calls `apply.ts --audit-only --record <file>` to append the single audit record for the run (confirmed-apply does **not** write audit itself).
7. **Report** — the deterministic report is shown in the chat session + persisted in the audit trail (`audit.ts`)

**State transitions** per run: `discovered` → `planned` → `confirmed` → `applied` / `refused` (safety/confirmation) / `pending-user-decision` / `failed`. No path skips a gate; `refused` and `failed` leave both sides unchanged (E-2).

---

## Entity 6 — Figma metadata (runtime input, not a storage entity)

**Purpose**: the JSON passed into the deterministic scripts (`report.ts`, `plan.ts`). Shape documented in `contracts/report-and-scripts.md`.

| Shape | Notes |
|---|---|
| `fileKey` | Figma file key (`J3R2VCQfxw6crtOqMm76yY`) |
| `nodeId` | Figma section node id (`175:232`) |
| `components[]` | Top-level components with `nodeId`, `name`, `kind`, optional `nested` (symbols/icons/sizeAxes/fillAxes/activeAxes) |
| `variablesUsed` | Number of local variables in use — reported per run, never fixed (plan-time counts were stale) |
| `variablesDead` | Number of local variables unused — reported per run, never fixed (plan-time counts were stale) |
| `duplicates[]` | `{ nodeId, pairedWith }` — known duplicates reported by the metadata reader (e.g. `25:2036`/`25:2040`) |

Shape is the same as documented in `contracts/report-and-scripts.md` — one canonical shape, used by `report.ts` and `plan.ts`.

**Validation**: `report.ts` refuses to produce a valid report if the metadata is missing/empty for any top-level component (E-18) — an empty report is never accepted as a clean pass.

---

## Entity 7 — Edit plan (runtime artifact, not stored)

**Purpose**: the deterministic artifact produced by `plan.ts` and consumed by `apply.ts`. Contains the exact ops the user reviewed.

| Field | Type | Notes |
|---|---|---|
| `runId` | string | From Entity 3 |
| `planHash` | string | Hash over the exact op list + components + intent — the confirmation anchor |
| `ops[]` | array of `EditOp` | Mechanical (`code-edit`), judgment (session-side), figma-mutation (in-place, session-executed), manifest-update, audit-only |
| `safetyVerdict` | `"pass" \| "refused"` | The safety layer's verdict on every op |
| `risk` | `"low" \| "medium" \| "high"` | Judgment-level risk surfaced to the user, not hidden |

**EditOp**:

| Field | Type | Notes |
|---|---|---|
| `id` | string | `op-N` |
| `type` | enum | `mechanical` (code edit) / `judgment` (session-side, not deterministically applied) / `figma-mutation` (in-place edit, session-executed) / `manifest-update` / `audit-only` |
| `component` | string | Component id |
| `description` | string | Human-readable, shown to the user |
| `details` | object | The op payload (file path, node id, diff, token, …) |
| `safetyRefused` | boolean | True if the safety layer refused this op |

**Validation**: `plan.ts` refuses (exit non-zero) if any op is safety-refused or the plan is empty; `apply.ts` refuses (exit non-zero) if the confirmation hash does not match the current plan.

---

## Relationships summary (graph)

```
design-system.map.json ──id──> sync-state.json
design-system.map.json ──id──> drift findings (computed)
sync-state.json ──hash──> drift findings
Figma metadata (MCP) ──nodeId──> drift findings
drift findings ──> report (chat)
report ──> agent translates to edit-plan (judgment)
edit-plan ──> user confirms/rejects
edit-plan + confirmation ──> apply.ts (deterministic) + MCP (session)
apply ──> sync-audit.json (append) + sync-state.json (update) + code files (mechanical)
```

**No cycles**: the manifest is never mutated by the drift report (only by the user-confirmed apply); the audit file is never mutated except by append.
