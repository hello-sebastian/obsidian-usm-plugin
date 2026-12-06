# Quickstart: Figma Component Sync

**Date**: 2026-11-28 | **Purpose**: runnable validation scenarios proving the infrastructure works — not the component creation itself (components are a future use). Each scenario states a prerequisite, the command, and the expected outcome.

**Not a substitute** for the unit/integration test suite. This is the operator runbook — first-time verification of the layer on a clean checkout.

---

## Prerequisites

- macOS dev machine with Node.js 26.x (native type stripping; `allowImportingTsExtensions` is enabled in tsconfig).
- Figma Desktop app installed (required by the MCP bridge; sync is repo-side and never touches Obsidian).
- `FIGMA_ACCESS_TOKEN` set in the environment (env var only, never in the repo).
- `southleft/figma-console-mcp` installed and reachable by the OpenCode session (the skill performs the MCP read — no npm dependency, the bridge is invoked via npx by the session).
- A clean checkout of the repo at `004-figma-component-sync`.
- `npm install` run (dev stack only — vitest, tsc, eslint).

## Setup (once)

```bash
npm install
```

No plugin build is needed — this feature is repo-side tooling and never touches the plugin.

## Scenario 1 — Deterministic layer: manifest validation

**Proves**: the manifest schema, the 8 top-level entries, the duplicate-icon handling, and the fresh/stale detection.

```bash
node sync/scripts/validate.ts --manifest design-system.map.json --styles styles.css
```

**Expected**:
- Exit 0 with `{ "ok": true, ... }` if the manifest is valid and `styles.css` is token-clean.
- Exit 1 with a structured `errors[]` (machine-readable, per `contracts/report-and-scripts.md`) if any component has zero matching code-path globs, an unknown `version`, or `styles.css` contains a hardcoded color (SC-004 gate). A stale manifest (hash mismatch with sync-state) is a freshness finding, not a validation error — it is reported by `report.ts` as `fresh: false` (see Scenario 2).
- The known duplicate (Chevron Backward, 25:2036/25:2040) is reported as a finding, never silently merged.
- A manifest with a `figmaNodeId: null` entry (e.g. a future component) reports as `unmapped`, never as an error.

**If exit 1:** read the structured `errors[]`/`warnings[]` — do not patch by hand; the fix belongs in either the manifest (proposed through the user-confirmed flow) or the token contract.

## Scenario 2 — Deterministic layer: drift report (no Figma needed)

**Proves**: per-component status computation and the fresh/stale sentinel.

```bash
node sync/scripts/report.ts --manifest design-system.map.json --state sync-state.json --figma tests/helpers/sync/metadata-sample.json
```

**Expected**:
- Exit 0 with a JSON report containing per-component `status`, `reasons`, `duplicates`, and a `fresh: false` flag when the manifest hash no longer matches sync-state (stale manifest → fresh baseline required).
- A component with `figmaNodeId: null` appears in `unmapped[]` — never silently accepted.
- Missing/empty metadata for any top-level component → **exit 2** (E-18), never an empty-but-"clean" report.

Fixture path: `tests/helpers/sync/metadata-sample.json` (a realistic MCP export including the duplicate-icon case).

## Scenario 3 — Confirmation gate actually refuses

**Proves**: the safety rules and the plan-hash gate are mechanics, not conventions.

```bash
node sync/scripts/plan.ts --manifest design-system.map.json --state sync-state.json --figma tests/helpers/sync/metadata-sample.json --intent <intent.json>
node sync/scripts/apply.ts --plan <plan.json> --confirm <plan-hash>
```

**Expected**:
- `plan.ts` emits a JSON plan with `planHash`, `safetyVerdict`, per-op `safetyRefused` — exit 0 on pass, exit 1 if any op is safety-refused.
- `apply.ts` without `--confirm` → **exit 1** (refused, no code change).
- `apply.ts` with an invalid/mismatched `--confirm` → **exit 1** (refused, no code change).
- `apply.ts` with the correct hash → **exit 0**, mechanical ops applied, state updated (manifest `syncStatus`/`lastSyncedAt` + `sync-state.json`). The audit record is appended by the skill session via `apply.ts --audit-only --record <run-record>` after the session finalizes (Figma-side outcomes included).

Test-only fixture: run against a **temp directory** (the integration tests do exactly this — never the real repo).

## Scenario 4 — Skill-driven Figma read (requires MCP bridge + desktop app)

**Proves**: the end-to-end skill flow, in the OpenCode chat session.

Invoke `/usm-figma-sync` (e.g. "check component drift").

**Expected**:
- The skill reads the manifest, calls the MCP to read Figma metadata (Story, Chips, Top instance, Top instance header /Add button, Task Column, Icon frame, Release header, Release), runs `report.ts`, and presents the drift report in the chat session.
- No Figma-side mutation happens without a user-confirmed plan.
- On a confirmed code→Figma sync (e.g. the Button future case), the library update flow is followed (publish + review/accept) when the file is published as a library; otherwise the change is reported for direct in-Figma acceptance — never silently applied.

**If the bridge is missing/unavailable**: the skill reports the failure and leaves both sides unchanged — never half-applies (E-2).

## Scenario 5 — Unit + integration suite (test-first)

**Proves**: the whole deterministic layer is testable without Figma or an LLM.

```bash
npm run test:unit    # tests/unit/*.test.ts (includes tests/unit/sync/*.test.ts)
npm run test:integration
```

**Expected**: all tests pass on a clean checkout. The TDD contract (FR-014): every `sync/domain/` module ships with a Red-Green-Refactor unit test — no module lands without one.

## Never-do list (operator-level)

- Never run `apply.ts` against the real repo without a `--confirm` hash the user reviewed in the session.
- Never commit `FIGMA_ACCESS_TOKEN` or any token material to the repo.
- Never edit the private Figma file's design content without the user's explicit request.
- Never bypass the confirmation gate by hand-crafting a plan file.
- Never use the sync layer as a component creator — Button/other components are a future use.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `plan.ts` exits 2 (missing `--figma`) | metadata input missing — the skill must supply it; no script reads Figma itself |
| `report.ts` exits 2 (empty metadata) | MCP read returned empty/incomplete — re-read via the session; do not pass a stale/empty file |
| `apply.ts` exits 1 without an error detail | confirmation hash mismatch — re-review the plan; the plan file changed since the hash was computed |
| `validate.ts` reports 0 hardcoded colors but warnings | expected on this repo — SC-004 baseline is 0; warnings are informational, not blocking |
| SC-004 regression (hardcoded color appears) | a code change introduced a literal — the token-contract check refuses; fix the literal |
| `sync-audit.json` corrupt/truncated | the script refuses to append; **report and leave it untouched** (E-21) — never hand-fix or overwrite |
