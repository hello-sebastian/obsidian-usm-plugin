# Contract: sync scripts + reports (the deterministic surface)

**Date**: 2026-11-28
**Scope**: how the OpenCode skill invokes the deterministic layer. Scripts are building blocks of the skill — never user-facing channels (FR-013), never wired as `npm run` scripts.

## Script invocation

All scripts are Node CLIs run directly by the skill:

```bash
node sync/scripts/report.ts     --manifest <path> --state <path> --figma <file>
node sync/scripts/validate.ts   --manifest <path> --styles <path>
node sync/scripts/plan.ts       --manifest <path> --state <path> --figma <file> --intent <file>
node sync/scripts/apply.ts      --plan <file> --confirm <plan-hash>
node sync/scripts/apply.ts      --baseline-only --manifest <path> --state <path>
node sync/scripts/apply.ts      --audit-only --record <file>
```

Globally supported:
- `--help` / `-h` — prints usage (exit 0)
- Errors exit non-zero; a valid report always exits 0; no validation error may ever exit 0.
- Every script prints **machine-readable JSON to stdout** (stdout only — logs to stderr; stdout is consumed by the skill).
- Repo-root paths are relative to the repository root (the skill always runs from the repo root).

## Input: Figma metadata (`--figma` file)

JSON, shape:

```json
{
  "fileKey": "J3R2VCQfxw6crtOqMm76yY",
  "nodeId": "175:232",
  "components": [
    {
      "nodeId": "7:16",
      "name": "Story",
      "kind": "symbol",
      "nested": null
    },
    {
      "nodeId": "25:1995",
      "name": "Icon frame",
      "kind": "frame",
      "nested": {
        "symbols": ["25:2036", "25:2040"],
        "icons": ["Diary", "Body"],
        "sizeAxes": ["Regular", "Small"],
        "fillAxes": ["True", "False"],
        "activeAxes": ["True", "False"]
      }
    }
  ],
  "variablesUsed": 18,
  "variablesDead": 141,
  "duplicates": [{ "nodeId": "25:2036", "pairedWith": "25:2040" }]
}
```

- `components` — **required**, non-empty. Missing/empty metadata for any top-level component → non-zero exit (E-18). The report must never silently succeed without metadata for every entry.
- `duplicates` — **optional** but should be populated from the MCP read; reported, never merged.
- `variablesUsed` / `variablesDead` — **optional**; reported as-is for the user, never "fixed".
- **The scripts never fetch this metadata themselves** (R-1) — the skill does the MCP read and passes it in.

## stdout: drift report (`report.ts`)

```json
{
  "version": "1",
  "runId": "<unique per invocation — timestamp + short hash>",
  "timestamp": "2026-11-28T21:05:12Z",
  "manifestHash": "sha256:<...>",
  "fresh": false,
  "components": [
    {
      "id": "icon-frame",
      "name": "Icon frame",
      "status": "out-of-date",
      "reasons": ["manifest-hash-mismatch", "variant-coverage-gap"],
      "duplicates": [{ "nodeId": "25:2036", "pairedWith": "25:2040" }],
      "lastSyncedAt": null,
      "variantCoverage": "partial",
      "figmaNodeId": "25:1995",
      "devModeUrl": "https://www.figma.com/design/<fileKey>?node-id=25-1995"
    }
  ],
  "unmapped": ["button"],
  "warnings": ["stale-manifest", "token-contract-violation"]
}
```

- `fresh` — true when the manifest hash and sync-state hash match. A stale/corrupt manifest → `fresh: false` + `warnings`, never a silent pass.
- `components[].figmaNodeId` — **required**, the component's Figma node id from the manifest, or `null` when the entry is unmapped.
- `components[].devModeUrl` — **required**, `null` when `figmaNodeId` is null; otherwise the clickable dev-mode link `https://www.figma.com/design/<fileKey>?node-id=<nodeId with : → ->` computed from the metadata's `fileKey` + the component's `figmaNodeId`. Never hand-typed.
- `components[].status` — one of `in-sync | out-of-date | unmapped | unknown` (the spec's 4-state set).
- `components[].reasons[]` — machine-readable reasons (`missing-figma-node`, `missing-code-path`, `manifest-hash-mismatch`, `variant-coverage-gap`, `duplicate-node-id`, `unmapped-entry`, `unknown-variant-axis`).
- `unmapped` — components in the manifest with `figmaNodeId: null` (e.g. future Button), or code files without a manifest entry. Always reported, never silently accepted.

## stdout: validation result (`validate.ts`)

```json
{
  "version": "1",
  "ok": false,
  "errors": [
    { "file": "styles.css", "line": 42, "kind": "hardcoded-color", "detail": "'#ff0000' is not a token reference" },
    { "file": "styles.css", "line": 55, "kind": "unknown-token-var", "detail": "'--nonexistent-var' is not in the L2 contract" }
  ],
  "warnings": [
    { "kind": "manifest-schema", "detail": "entry 'icon-frame' has figmaNodeId null but status 'in-sync'" }
  ],
  "manifestValid": true,
  "stylesOk": false
}
```

- `ok` — true only if zero errors and no blocking warnings. Exit code: 0 if `ok`, 1 otherwise.

## apply.ts modes

- `--plan <file> --confirm <plan-hash>` — confirmed apply: applies mechanical code-side ops, updates manifest `syncStatus`/`lastSyncedAt`, updates `sync-state.json`. **Does not write audit** — the audit record (including Figma-side outcomes and final decision) is appended by the skill session via `--audit-only` after the run. Requires the exact plan hash; mismatch → exit 1.
- `--baseline-only --manifest <path> --state <path>` — fresh baseline: no ops are applied. Writes `sync-state.json` with the current manifest hash, sets every manifest entry to `syncStatus: "unknown"`, and appends an audit record with outcome `applied` and `scope: []`. Used when drift reports a stale manifest — never skipped silently.
- `--audit-only --record <file>` — append-only: reads a run record (`{ runId, timestamp, direction, outcome, scope[], ops[] }`, the same shape as `sync-audit.json` runs) from a file and appends it to `sync-audit.json`. Used to record rejected/pending/session-side Figma-side outcomes after the session has run. Never mutates state or files; exits 2 if the record is missing/malformed; refuses to append if the audit file is corrupt/truncated (E-21).

## stdout: edit plan (`plan.ts`)

```json
{
  "version": "1",
  "runId": "<unique per invocation — timestamp + short hash>",
  "planHash": "sha256:<...>",
  "ops": [
    {
      "id": "op-1",
      "type": "mechanical",
      "component": "icon-frame",
      "description": "Add .usm-icon-frame class to styles.css",
      "details": { "file": "styles.css", "line": 12 },
      "safetyRefused": false
    }
  ],
  "safetyVerdict": "pass",
  "risk": "low",
  "intent": { "direction": "code-to-figma", "summary": "..." }
}
```

- `planHash` — hash over the exact ops + intent shown to the user. The confirmation gate's anchor.
- `safetyVerdict` — `"pass"` only when every op is safety-allowed. If any op is refused, `safetyVerdict` is `"refused"`, all ops carry `safetyRefused: true`, and the plan file is not usable by `apply.ts` (exit non-zero).
- `risk` — **user-visible judgment**: `low` (mechanical), `medium` (token-contract extension), `high` (any Figma-side in-place edit). Never downgraded by the deterministic layer.
- `intent` — **user-supplied** (from `--intent` file); the deterministic layer never invents an intent.

## stdout: apply result (`apply.ts`)

```json
{
  "version": "1",
  "runId": "<unique per invocation — timestamp + short hash>",
  "status": "applied",
  "operations": [ { "opId": "op-1", "status": "applied" } ],
  "refused": [ { "opId": "op-2", "reason": "safety-rule: no-delete" } ],
  "stateFile": "sync-state.json"
}
```

- `status` — `"applied" | "refused" | "failed"`. Exit 0 only when `status` is `applied`. (`auditFile` is intentionally absent: the confirmed apply does not append audit — the session finalizes the run with `--audit-only`.)
- `refused[]` — ops the safety layer or the confirmation gate refused. Ops refused by safety are never applied; ops refused by the confirmation gate are never applied.

## Exit codes (all scripts)

| Code | Meaning |
|---|---|
| 0 | Success; valid output emitted |
| 1 | Validation or safety refusal (valid output, `ok: false` / `safetyVerdict: "refused"` / `status: "refused"`) |
| 2 | Input error (missing file, malformed JSON, missing required argument) |
| 3 | Unexpected internal error |

## Safety rules (full list — see `sync/domain/safety.ts`)

- `no-delete` — ops of type `delete` or `redraw` are refused unconditionally.
- `in-place-edits-only` — Figma-side ops are `edit-variant`, `set-variable`, `update-variant-metadata`, `publish-library-update`; anything else is refused.
- `no-token-system-replacement` — ops replacing the Figma token contract (L1/L2/L3 collections) are refused; ops may *extend* the system.
- `no-instance-overwrite` — ops overwriting existing instances are refused; the library update flow (publish + review/accept) is the only permitted Figma-side path.
- `confirmation-gate` — `apply.ts` refuses without a valid `--confirm` hash matching the exact plan on disk.
- `fresh-baseline-required` — `report.ts` flags a stale manifest (hash mismatch with sync-state); `apply.ts` refuses if the manifest changed since the plan hash was computed.

## Never-acceptable behaviors (contract-level)

- Exit 0 with a silent empty report (missing metadata) — forbidden; exit 2 with `missing-input`.
- A successful `apply` without a valid `--confirm` — forbidden; exit 1.
- A successful `apply` where the manifest changed since plan computation — forbidden; exit 1.
- An audit append that overwrites or merges history — forbidden; the script refuses and leaves the file untouched.
- Any token, secret, vault content, or Figma-side design content in stdout or in the audit/state files.
