# Contract: sync-state.json + sync-audit.json

**Version**: 1 (schema) | **Files**: `sync-state.json`, `sync-audit.json` (repo root, version-controlled)

Both files are append/update logs, never overwriteable: `sync-audit.json` is append-only; `sync-state.json` is overwritten only by the user-confirmed apply step.

## sync-state.json

```json
{
  "version": "1",
  "lastSyncRunId": "run-2026-11-28T21-05-12Z-a3f9",
  "lastSyncAt": "2026-11-28T21:05:12Z",
  "manifestHash": "sha256:<hash of the exact manifest file bytes at last sync>",
  "components": {
    "icon-frame": {
      "lastSyncedAt": "2026-11-28T21:05:12Z",
      "status": "in-sync"
    }
  }
}
```

**Field rules**:
- `version` — **required**, must equal `"1"` (unknown → refuse with migration message).
- `lastSyncRunId` — **required**, string. `null` if never synced. Written only by the deterministic apply path (`apply.ts` — confirmed apply or `--baseline-only`), never by `report.ts` or drift computation.
- `lastSyncAt` — **required**, ISO-8601 or `null`.
- `manifestHash` — **required**, the hash of the exact manifest bytes at last sync. Used to detect a stale/edited manifest: **hash mismatch → fresh baseline + report**, never silent overwrite of state.
- `components` — **required**, object keyed by stable component `id`, each value `{ lastSyncedAt, status }` where `status` is one of `in-sync | out-of-date | unmapped | unknown`. `lastSyncedAt` is ISO-8601 or `null`.

**Never**: contains tokens, secrets, or vault contents; contains Figma-side design content beyond component IDs/status.

## sync-state.json — write rules

- `sync-state.json` is **overwritten only** by the deterministic apply path: the confirmed `--plan` apply (sets `lastSyncAt`, `manifestHash`, per-component `lastSyncedAt`/`status`) and `--baseline-only` (sets `manifestHash`, `lastSyncAt`, `lastSyncRunId`, per-component `status: "unknown"`).
- `report.ts` and all read-only flows never write state. A stale manifest is reported and the skill performs the baseline step — never a silent state overwrite.

## sync-audit.json (append-only)

```json
{
  "version": "1",
  "runs": [
    {
      "runId": "run-2026-11-28T21-05-12Z-a3f9",
      "timestamp": "2026-11-28T21:05:12Z",
      "direction": "code-to-figma",
      "outcome": "applied",
      "scope": ["icon-frame"],
      "ops": [
        {
          "opId": "op-1",
          "type": "mechanical",
          "component": "icon-frame",
          "description": "Add .usm-icon-frame class to styles.css",
          "details": { "file": "styles.css", "figmaNodeId": "25:1995", "devModeUrl": "https://www.figma.com/design/<fileKey>?node-id=25-1995", "diff": "..." },
          "decision": "confirmed",
          "refusedBySafety": false,
          "hash": "sha256:<hash of the exact op JSON shown to the user>"
        }
      ]
    }
  ]
}
```

**Field rules**:
- `version` — **required**, `"1"`.
- `runs` — **required**, array; empty is valid (fresh audit). Appends only.
- `runs[].runId` — **required**, unique per invocation.
- `runs[].timestamp` — **required**, ISO-8601.
- `runs[].direction` — **required**. `figma-to-code | code-to-figma | read-only`.
- `runs[].outcome` — **required**. `applied | pending-user-decision | rejected | failed`.
- `runs[].scope` — **required**, array of component ids.
- `runs[].ops[]` — **required**, non-empty (a run with zero ops is a `read-only` run with an empty ops list).
- `runs[].ops[].opId` — **required**, unique per run.
- `runs[].ops[].type` — **required**. `mechanical | judgment | figma-mutation | manifest-update | audit-only` (the canonical op-type set).
- `runs[].ops[].decision` — **required**. `confirmed | rejected | pending | not-proposed`.
- `runs[].ops[].refusedBySafety` — **required**, boolean. True means the deterministic layer refused the op (safety rules) — never silently applied.
- `runs[].ops[].hash` — **required**, hash of the exact op JSON shown to the user — the confirmation anchor.
- `runs[].ops[].details` — **optional** object; when present, carries the clickable Figma reference — `figmaNodeId` + `devModeUrl` (`https://www.figma.com/design/<fileKey>?node-id=<nodeId with : → ->`, computed from the metadata's `fileKey` + the component's node id — never hand-typed) plus any session-side outcome (file/diff/`op` kind). Never carries tokens, secrets, or vault contents beyond what the user confirmed.

**Append rules** (E-21):
- If the audit file is missing/empty → created fresh, valid, empty-but-appendable.
- If the audit file is corrupt/truncated → refuse to append; report the corruption; leave the file untouched.
- **Never** overwrite or merge history. The file is the evidence trail; git history of the file doubles as an integrity check.
- **Never** contains tokens, secrets, vault contents, or Figma-side design content beyond what the user confirmed.
