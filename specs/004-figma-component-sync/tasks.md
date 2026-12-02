# Tasks: Figma Component Sync

**Input**: Design documents from `/specs/004-figma-component-sync/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Requested — spec FR-014 (TDD, Red-Green-Refactor) + Constitution v1.8.0. Every `sync/domain/` module lands with a failing-first unit test; every script gets an integration test. Tests are written and FAIL before the implementation exists — never in the same breath as the implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (e.g. US1, US2, US3, US4)
- Include exact file paths in descriptions

## Path Conventions

- Repo-side tooling (not the plugin): `sync/` at the repository root, parallel to `e2e/` and `package_scripts/`
- Plugin (`src/`) is never imported by `sync/` and never references Figma
- Tests: `tests/unit/sync/*.test.ts` (pure domain), `tests/integration/sync/*.test.ts` (script CLIs)
- Fixtures: `tests/helpers/sync/` (never the real repo state)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Toolchain skeleton the deterministic layer will live in. No behavior yet.

- [X] T001 Create the `sync/` skeleton and confirm the toolchain covers it. Create `sync/domain/`, `sync/lib/`, `sync/scripts/` (each with a short `// TODO: filled by later tasks` note or a doc-comment-free placeholder), `tests/unit/sync/`, `tests/integration/sync/`, `tests/helpers/sync/`. Add `.cache/` to `.gitignore` (the skill passes Figma metadata and intent via `.cache/figma-sync-<ts>.json` — it must never be committed, never outlive the run — C2). Verify: `tsconfig.json` already covers `sync/**` (`noEmit: true` + `allowImportingTsExtensions: true`, already in effect — do not re-add); `vitest.config.ts` `include: ['tests/**/*.test.ts']` picks up `tests/unit/sync/*`; `node --version` is 26.x. `tsc -noEmit` still passes (nothing to compile yet). Per plan.md "Project Structure" + "Runtime note".

---

## Phase 2: Foundational (Blocking Prerequisites for ALL user stories)

**Purpose**: Shared infra every story depends on. MUST complete before any story work begins.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T002 [P] Create `sync/domain/errors.ts` — typed error/validation results (never throw for expected inputs; return `Result`/structured errors) — and its unit tests in `tests/unit/sync/errors.test.ts`. Coverage: every error kind used by later modules (`invalid-manifest`, `invalid-state`, `missing-metadata`, `invalid-intent`, `refused-safety`) carries `code` + `detail`, never a bare string, never a stack trace leaked to stdout. Per data-model.md Entity 1/3/4 + contracts/report-and-scripts.md "Exit codes" + plan.md "sync/domain/errors.ts". TDD: test file written first, fails, then implementation.

  - Cites: data-model.md Entity 3 (`runId`) + Entity 4 (`opId`/`type`/`component`/`decision`/`refused-by-safety`/`hash` — refusal paths) — contracts/report-and-scripts.md "Exit codes".
- [X] T003 [P] Create `sync/lib/io.ts` — the ONLY fs boundary: JSON load (missing → `missing-file`, malformed → `malformed-json`, never a raw throw), JSON save (overwrite-state semantics per contracts/state-and-audit.md; audit is append-only — never a blind overwrite), repo-root path resolution (relative to cwd, which the skill always runs from the repo root), error mapping to `errors.ts` types. Explicitly NO direct Figma access here. Unit tests in `tests/unit/sync/io.test.ts` using a temp dir (never the repo). Per plan.md "sync/lib/io.ts" + contracts/state-and-audit.md "write rules". TDD: test file first.

- [X] T004 [P] Create the fixture suite in `tests/helpers/sync/` — all shapes from contracts/report-and-scripts.md + contracts/manifest.md + contracts/state-and-audit.md:
  - `manifest-valid.json` — a realistic manifest with all 8 entries (`story`, `chips`, `top-instance`, `add-button`, `task-column`, `icon-frame`, `release-header`, `release`), all codePaths globs resolving to real files, `figmaNodeId`s per contracts/manifest.md "Required top-level entries today (8)"
  - `manifest-unmapped.json` — the future-component shape (any future component; `figmaNodeId: null` + `syncStatus: "unmapped"`) per SC-003 — must be valid, never an error. (Documented exception: the Button is in the real manifest with a real `figmaNodeId` `204:462` — it is NOT the unmapped fixture.)
  - `metadata-sample.json` — realistic MCP-shaped metadata including the duplicate-icon case (`25:2036`/`25:2040` paired), dead/used variable counts, per the contract's shape
  - `metadata-empty.json` — metadata missing required components (for the E-18 refusal path)
  - `styles-hex.css` — a styles.css sample containing a hardcoded hex literal (SC-004 regression case)
  - `styles-tokens.css` — a styles.css sample of var-only + structural-geometry usage (the passing case)
  - `sync-state-stale.json` — a state file whose `manifestHash` does not match the manifest (stale-baseline trigger, E-8)
  All fixtures are committed (they are test evidence, not runtime data). No code depends on fixture contents beyond the contract shape.

  - Cites: data-model.md Entity 1 (`components[].id`, `.name`, `.figmaNodeId`, `.codePaths[]`, `.variants[]` kind/axis/values, `.variantCoverage`, `.syncStatus`, `.lastSyncedAt`, `.duplicates[]`) + Entity 6 (`components[].nodeId`/`name`/`kind`/`nested`, `variablesUsed`, `variablesDead`, `duplicates[]`).
**Checkpoint**: Foundation ready — user story implementation can now begin.

---

## Phase 3: User Story 1 - Component linkage between code and Figma (Priority: P1) 🎯 MVP

**Goal**: Every in-scope component (8 top-level entities) is mapped to its code path — both directions — and the current state of each (in sync / out of date / unmapped / unknown) plus gaps (duplicates, unmapped-either-side, stale manifest) is reported, never silently accepted.

**Independent Test**: Inspect any component in the plugin's code; confirm it maps to one Figma node id (and vice versa); confirm the report surfaces every in-scope component's state — including the known duplicate Chevron Backward (`25:2036`/`25:2040`) — without silently merging or fixing it.

- [X] T005 [US1] Create `sync/domain/manifest.ts` — pure functions for schema validation, load, normalize, and codePaths glob resolution. Unit tests in `tests/unit/sync/manifest.test.ts`. Must cover: `version` unknown → refuse with a migration message (E-22); `id` unique + non-empty; `figmaNodeId` non-empty string or `null` (a future component's valid shape — never an error); `codePaths` globs resolve against the repo root (zero matches → `out-of-date` finding, never an invented path); `variants[]` kind/axis/`values[]` validation (`icon`, `size`, `fill`, `active`, `state`; values non-empty); `syncStatus`/`lastSyncedAt` validity (`in-sync | out-of-date | unmapped | unknown`; ISO-8601 or null); duplicate `figmaNodeId` across components (unless noted in `duplicates[]`) → `duplicate-node-id` finding, never silent acceptance; identity survives Figma renames (keyed by stable `id`, never node ID — E-17); `duplicates[]` entries reported, never merged/renamed (E-7). Per data-model.md Entity 1 + contracts/manifest.md. TDD: failing test first.

  - Cites: data-model.md Entity 1 (`version` `"1"`, `updatedAt` ISO-8601, `components[].id` unique+non-empty, `.figmaNodeId` string|null, `.codePaths[]` non-empty, `.variants[]` kind/axis/values non-empty, `.syncStatus` enum, `.lastSyncedAt` ISO-8601|null, `.duplicates[]`).
- [X] T006 [P] [US1] Create `sync/domain/tokens.ts` — pure functions over `styles.css` text. Unit tests in `tests/unit/sync/tokens.test.ts`. Must cover: any hex/rgba/rgb/hsl/oklch literal (component-style colors — backgrounds/text/borders/shadows) → rejected with file+line+detail (SC-004 / E-16 regression); every `var(--…)` reference validated against the L2 contract (the 55 obsidian tokens from figma-agent-manual.md — L2 is the code-facing contract; the L3→L2 alias chain is session-side, never here); structural geometry vars (`--usm-grid-cols`, `--usm-col`, `--usm-row`, `--usm-header-h`, …) exempt per R-6 scope nuance; unknown component-style var → error. Per research.md R-6 + contracts/report-and-scripts.md (`unknown-token-var`). TDD: failing test first.

  - Cites: no Entity.field — tokens.ts is the SC-004/FR-008 code-side token check; no tokens in data-model.
- [X] T007 [US1] Create `sync/scripts/validate.ts` — CLI invoked by the skill: `--manifest <path> --styles <path>`. Prints the contract stdout JSON (`ok`, `errors[]`, `warnings[]`, `manifestValid`, `stylesOk`); exit 0 only when clean; exit 1 on validation failure (valid output, `ok: false`); exit 2 on missing/malformed input (E-1, E-22). Wires `manifest.ts` + `tokens.ts` via `lib/io.ts`; stdout only, logs on stderr; never reads Figma (FR-013). Integration tests in `tests/integration/sync/validate.test.ts` against `tests/helpers/sync/` fixtures — valid manifest → exit 0; hex literal → exit 1; unknown version → exit 1; missing/malformed manifest → exit 2. Per contracts/report-and-scripts.md "stdout: validation result" + quickstart.md Scenario 1. TDD: integration test first.

  - Cites: data-model.md Entity 1 (manifest schema/validation) + contracts/report-and-scripts.md "stdout: validation result".
- [X] T008 [US1] Create the initial `design-system.map.json` (repo root, version-controlled). Resolve the real code paths for all 8 entries by inspecting the plugin (`src/ui/story-card.ts`, `src/ui/board-renderer.ts`, `src/domain/types.ts`, `styles.css`, …) — do not invent paths; for each entry, `codePaths` must resolve to ≥ 1 real file and be the best available glob. Per contracts/manifest.md "Required top-level entries today (8)": `story` → `7:16`, `chips` → `7:14`, `top-instance` → `211:694`, `task-column` → `21:1978`, `icon-frame` → `25:1995` (nested axes: icon 20 icons × size × fill × active), `release-header` → `57:191` (state Open/Close), `release` → `59:901` (state Open/Closed), `add-button` → `211:672` (header-cell code: `src/ui/board-renderer.ts` + `styles.css`). The Button is deliberately NOT an initial fixture entry — it sits in the real manifest as a user-confirmed deviation (`figmaNodeId` `204:462`, Buttons section `198:287` — see contracts/manifest.md); the schema accepts unmapped entries (see `manifest-unmapped.json`). Populate `duplicates[]` for the duplicate Chevron Backward (`25:2036`, `25:2040`). Run `validate.ts` against the real file — it must exit 0 (SC-004 baseline: 0 hardcoded colors). The manifest is version-controlled; do not commit `.cache/` or fixtures-as-manifest. Per contracts/manifest.md + plan.md "manifest mutation rules".

  - Cites: data-model.md Entity 1 (`id`, `name`, `figmaNodeId`, `codePaths[]`, `variants[]`, `duplicates[]`).
- [X] T009 [US1] Create `sync/domain/drift.ts` — pure function `computeDrift(manifest, syncState, figmaMetadata) → DriftReport`. Unit tests in `tests/unit/sync/drift.test.ts`. Must cover: per-component status from the 4-state set (`in-sync | out-of-date | unmapped | unknown`); `manifest-hash-mismatch` reason when sync-state's `manifestHash` ≠ current manifest hash (E-8); `missing-figma-node` when the Figma metadata lacks the component (E-15); `missing-code-path` when a glob resolves to zero files (E-3); `unknown-variant-axis` when a known component carries a variant axis absent from the Figma metadata (E-5); `duplicate-node-id` surfaced for the Chevron Backward case (E-7, never merged); `unmapped-entry` for `figmaNodeId: null` (future component, E-11); `variant-coverage-gap`; `fresh` computed from the manifest/state hash match; stale state must never read as `in-sync` (data-model.md Entity 2). Per research.md R-8 + data-model.md Entity 2 + contracts/report-and-scripts.md "stdout: drift report". TDD: failing test first.

  - Cites: data-model.md Entity 2 (`id`, `name`, `status`, `reasons[]` machine-readable, `lastSyncedAt`, `variantCoverage`, `duplicates[]`).
- [X] T010 [US1] Create `sync/scripts/report.ts` — CLI invoked by the skill: `--manifest <path> --state <path> --figma <file>`. Prints the contract stdout report (`fresh`, per-component `status`/`reasons[]`/`duplicates[]`/`lastSyncedAt`/`variantCoverage`, `unmapped[]`, `warnings[]`). Exit 0 on a valid report — including `fresh: false` (staleness is a warning, never a failure); exit 2 on missing/empty metadata for any top-level component (E-18 — never a silent empty "clean" report); exit 2 on missing/malformed inputs. Never writes the manifest or state (read-only). Integration tests in `tests/integration/sync/report.test.ts` against fixtures + the real manifest — stale state → `fresh: false` + `warnings`; unmapped entry → `unmapped`; empty metadata → exit 2; duplicate icon → `duplicate-node-id` in reasons, never merged. Per contracts/report-and-scripts.md + quickstart.md Scenario 2. TDD: integration test first.

  - Cites: data-model.md Entity 2 + contracts/report-and-scripts.md "stdout: drift report".
**Checkpoint**: At this point, User Story 1 should be fully functional and testable independently — `validate.ts` passes on the real repo, `report.ts` surfaces every component's state.

---

## Phase 4: User Story 2 - On-request sync of component changes (Priority: P2)

**Goal**: On explicit user request in the chat session, a component change is proposed, safety-checked, shown for confirmation, and only then applied — in-place with never-silent behavior, leaving an auditable trail.

**Independent Test**: Change a component (e.g. update `icon-frame`), invoke `/usm-figma-sync`, confirm the diff is shown and confirmed, and confirm the other side is updated — or the change is reported for direct in-Figma acceptance, never silently applied.

- [X] T011 [P] [US2] Create `sync/domain/safety.ts` — pure functions implementing the safety rules. Unit tests in `tests/unit/sync/safety.test.ts`. Every rule gets a test that **refuses** (R-7): `no-delete`/`redraw` → refused unconditionally; `in-place-edits-only` → allowed ops are `edit-variant`, `set-variable`, `update-variant-metadata`, `publish-library-update`; anything else (e.g. `insert` of a new ComponentSet, `delete-component`) → refused; `no-token-system-replacement` → ops replacing L1/L2/L3 collections refused; ops may extend the system (new tokens aliasing L2/L3) but never rewrite it; `no-instance-overwrite` → ops overwriting existing instances refused (library update flow is the only Figma-side path); `confirmation-gate` → `apply.ts` refuses without a valid `--confirm` hash (E-12, E-13); `fresh-baseline-required` → stale manifest → baseline step required, never skipped (E-8). Per research.md R-7 + contracts/report-and-scripts.md "Safety rules" + data-model.md Entity 7 (`safetyVerdict`, `safetyRefused`). TDD: failing test first.

  - Cites: data-model.md Entity 7 (`safetyVerdict`, `safetyRefused` — the refusal path).
- [X] T012 [P] [US2] Create `sync/domain/audit.ts` — pure functions for the sync-state construction (overwrite-for-confirmed-apply semantics: `lastSyncRunId`, `lastSyncAt`, `manifestHash`, per-component `lastSyncedAt`/`status` — never by read-only flows) and for the audit-record construction (append-only outcome/scope/ops/`decision`/`refusedBySafety`/`hash` — refused-by-safety ops flagged, never silently applied). Unit tests in `tests/unit/sync/audit.test.ts`: state merge preserves unrelated component entries; hash of exact op JSON is the anchor for confirmation; corrupt audit file → refuse-to-append with the error kind, never a blind overwrite (E-21) — the refusal itself is exercised by integration tests in T015. Per data-model.md Entity 3/4/5 + contracts/state-and-audit.md. TDD: failing test first.

  - Cites: data-model.md Entity 3 (`runId`, `timestamp`, `direction`, `scope[]`, `outcome`, `reason`) + Entity 4 (`runs[].runId`/`timestamp`/`direction`/`outcome`, `runs[].ops[]`/`AuditOp` `opId`/`type`/`component`/`description`/`details`/`decision`/`refused-by-safety`/`hash`).
- [X] T013 [US2] Create `sync/domain/plan.ts` — pure functions: edit-plan builder (ops → validated plan JSON, `runId` = timestamp + short hash, `planHash` = sha-256 over the exact op list + intent shown to the user, `risk` surfaced as judgment, never downgraded, `safetyVerdict` pass/refused) + confirmation-gate check (re-hash current plan JSON, compare to `--confirm`; mismatch → refuse). Unit tests in `tests/unit/sync/plan.test.ts`: an empty plan → refuse; an op refused by safety → `safetyVerdict: "refused"`, every op carries `safetyRefused: true`; tampered plan (any field edited after hashing) → hash mismatch → gate refused (E-13); intent is user-supplied (from the `--intent` file), never invented by the deterministic layer. Per data-model.md Entity 7 + contracts/report-and-scripts.md "stdout: edit plan" + research.md R-13. TDD: failing test first.

  - Cites: data-model.md Entity 7 (`runId`, `planHash`, `ops[]`/`EditOp` `id`/`type`/`component`/`description`/`details`/`safetyRefused`, `safetyVerdict`, `risk`).
- [X] T014 [US2] Create `sync/scripts/plan.ts` — CLI invoked by the skill: `--manifest <path> --state <path> --figma <file> --intent <file>`. Prints the contract stdout JSON (`runId`, `planHash`, `ops[]`, `safetyVerdict`, `risk`, `intent`). Exit 0 on a passing plan (valid output) with safetyVerdict `pass`; exit 1 if any op is safety-refused (plan unusable); exit 2 on missing/malformed input or empty metadata (E-18). Invoked by the skill only — never by the plugin or an npm script (FR-013). Integration tests in `tests/integration/sync/plan.test.ts` against fixtures: valid plan → exit 0; safety-refused op → exit 1 + `safetyVerdict: "refused"`; missing `--figma` → exit 2; tampered `--confirm` (mismatched hash) → exit 1 (exercised further in T015's apply path). Per contracts/report-and-scripts.md + quickstart.md Scenario 3. TDD: integration test first.

  - Cites: data-model.md Entity 7 + contracts/report-and-scripts.md "stdout: edit plan".
- [X] T015 [US2] Create `sync/scripts/apply.ts` — CLI with three modes, invoked by the skill:
  - `--plan <file> --confirm <plan-hash>` — confirmed apply: validates the confirmation hash against the exact plan on disk (mismatch → exit 1, refuse, never overwrite); applies mechanical code-side ops (class insert/reorder in `styles.css`, token-contract constant updates, manifest-entry append); updates `design-system.map.json` `syncStatus`/`lastSyncedAt` + `sync-state.json`; **never writes audit** (the session does that via `--audit-only` — L2). Exit 0 only when status is `applied`.
  - `--baseline-only --manifest <path> --state <path>` — fresh baseline: no ops; writes `sync-state.json` (manifest hash, lastSyncAt/runId, per-component `status: "unknown"`), sets every manifest entry to `syncStatus: "unknown"`/`lastSyncedAt: null`, appends an audit record (outcome `applied`, scope `[]`, per contracts/report-and-scripts.md). Used when drift reports a stale manifest (E-1, E-8) — never skipped silently (L3).
  - `--audit-only --record <file>` — append-only: reads the run record (`{ runId, timestamp, direction, outcome, scope[], ops[] }`, the same shape as sync-audit runs) and appends it to `sync-audit.json`. Never mutates state or manifest; exits 2 on malformed/missing record; refuses to append if the audit file is corrupt/truncated (E-21 — leaves the file untouched).
  Integration tests in `tests/integration/sync/apply.test.ts` against temp fixtures (NEVER the real repo): correct hash → mechanical ops applied, state updated, exit 0; no `--confirm` → exit 1; mismatched hash → exit 1 (never overwrite); baseline-only → state fresh + manifest `unknown` + audit record for scope `[]`; audit-only → append-only (E-14: audit file missing/empty → created fresh, empty-but-valid, never fabricated; a second append of an unrelated record does not overwrite the first; corrupt audit file → refusal, file untouched — E-21); confirmed apply with manifest changed since plan was computed → exit 1 (fresh-baseline-required, E-8); idempotent re-run (E-24): the same confirmed plan applied twice → refuses or no-ops, never a double-apply. Per contracts/report-and-scripts.md "apply.ts modes" + contracts/state-and-audit.md + plan.md "Post-run audit (L2)"/"Manifest mutation rules (C6)". TDD: integration test first.

  - Cites: data-model.md Entity 3/4 (run record shape `{ runId, timestamp, direction, outcome, scope[], ops[] }`) + contracts/state-and-audit.md.
- [X] T016 [US2] Create `.opencode/skills/usm-figma-sync/SKILL.md` — the single developer trigger (mirrors the `.opencode/skills/usm-e2e/SKILL.md` pattern: frontmatter `name`/`description` + self-contained workflow). The skill encodes:
  - Prerequisites: Figma Desktop + Desktop Bridge plugin running in the USM-Obsidian-Board file (`Local · ready` pill); `FIGMA_ACCESS_TOKEN` exported in the shell env (never in the repo — `{env:FIGMA_ACCESS_TOKEN}`); the MCP bridge registered in `.opencode/opencode.json` (confirmed by the user); Node 26.x.
  - Tool-surface verification (T-1, per research.md R-13): before any Figma-side mutation, confirm the documented `figma-console` tools used in the skill — file-structure reads, component/frame reads, bounded in-place mutation tools — exist in the installed version (probe `figma_get_status` + the actual tool surface); degrade to reporting if any tool is missing. Record the result in the session; do not assume the plan-time docs match the installed version.
  - The flow (per data-model.md Entity 5): read manifest + state (`report.ts`) → read Figma metadata via the MCP bridge (session-side, in-session — `figma-console` tools named at prompt-level only, e.g. file-info/metadata reads; degrade to reporting if a tool is missing in the installed version — never assume the surface from plan-time docs) → `report.ts` → (if stale) `apply.ts --baseline-only` → translate the conversational request into ops (judgment) → `plan.ts` (validated) → show the plan (ops, components, diffs, risk) to the user → user confirms or rejects per op or collectively → `apply.ts --plan --confirm <hash>` → session records Figma-side outcomes (if any) → `apply.ts --audit-only --record <run-record>` → report in the chat session.
  - Figma-side rules (L1/L2): use bounded mutation tools only (`figma_rename_node`, `figma_set_description`, native slot tools) for in-place edits — never `figma_execute` for anything that can delete/redraw/replace Figma content; never edit the private file's design content beyond what the user explicitly requested; Figma-side changes flow through the library update flow (publish + review/accept) when the file is published as a library — otherwise the change is reported for direct in-Figma acceptance, never silently applied (FR-009, E-9/E-10).
  - Temp-file hygiene (C2): the skill passes metadata + intent via `.cache/figma-sync-<ts>.json` and deletes them after the run (or on failure); never logs, embeds, or stores raw metadata beyond the report/audit; no raw metadata in stdout or in audit/state files (E-2, never the user's vault).
  - Never-touch rules: never add an npm script for the skill or the sync engine (FR-013); never invoke scripts outside the skill flow; never commit tokens or metadata files to the repo.
  - Failure modes: MCP bridge unavailable → report the failure and leave both sides unchanged (E-2), never half-apply; user-rejected plan → nothing applied, the rejected/pending ops recorded via `--audit-only` (E-12/E-13); the Figma file edited by someone else between MCP read and apply → re-validate before apply (E-19), refuse and ask the user to re-review; hidden layers in the Figma file → report the inspection gap, never pretend a clean visual review is possible (E-6); post-apply: the session always finalizes with `--audit-only`.
  Per plan.md "Session-side Figma access" + "Figma-mutation safety" + research.md R-10.

  - Cites: data-model.md Entity 5 (pipeline flow) + Entity 3 (run record) + contracts (stdout JSON shapes).
**Checkpoint**: At this point, User Stories 1 AND 2 should both work — the mapping layer exists AND the on-request sync flow runs end-to-end (with the skill as the sole trigger).

---

## Phase 5: User Story 4 - Local-model design-system maintenance check (Priority: P2)

**Goal**: Every sync leaves an audit record sufficient for the user to check after the fact — what the model proposed, what was confirmed, what was refused or left pending — 100% of applied changes with explicit user-confirmed acceptance (SC-006).

**Independent Test**: Run a sync via the skill (or its deterministic rehearsal); review `sync-audit.json` and confirm every applied change has an explicit `decision: "confirmed"` + hash, rejected/pending ops are recorded, and corruption is refused without overwrite.

- [X] T017 [US4] Add an end-to-end session-flow rehearsal test in `tests/integration/sync/session-flow.test.ts` — proving the evidence trail is real (FR-010/FR-011, SC-006). Drive the full deterministic flow in a temp directory: `report.ts` (fixture inputs) → `plan.ts` (validated ops) → `apply.ts --plan --confirm` (correct hash → mechanical edit applied to the temp styles fixture + state updated + exit 0) → `apply.ts --audit-only --record <run-record>` (append) → assert the audit file: (a) appends without overwriting (a second append coexists — never a merge/overwrite, E-21), (b) every confirmed-applied op carries `decision: "confirmed"` + `hash` = sha-256 of the exact op JSON shown, (c) a `rejected`/`pending` op is recorded with `decision` and never applied (E-12/E-13), (d) a `refused-by-safety` op appears with `refusedBySafety: true` and is never applied, (e) the whole rehearsal is impossible against the real repo (all files in temp dirs, never touched). The test is designed so that a future regression in `apply.ts`/`audit.ts`/`plan.ts` turns it red — it is the SC-006 gate. Per contracts/state-and-audit.md + data-model.md Entity 4 + research.md R-11 + quickstart.md Scenario 3/5. TDD: assertions written first; the test drives existing CLIs (no new production code expected — failures here are integration bugs to fix).

  - Cites: data-model.md Entity 4 (`decision`, `refused-by-safety`, `hash` — SC-006 verification) + Entity 3.
**Checkpoint**: Every sync leaves a tamper-evident evidence record — verifiable without the model's verbal reassurance.

---

## Phase 6: User Story 3 - Visual control without verbal description (Priority: P3)

**Goal**: The user can inspect a component's visual intent in Figma directly — every report and audit artifact carries the Figma reference (node id + Dev Mode URL) for each in-scope component, so no verbal description is needed.

**Independent Test**: Run `report.ts` (via the skill or directly) and confirm every reported component exposes its `figmaNodeId` and a Dev Mode reference the user can click into — without asking for a verbal description.

- [X] T018 [US3] Extend the report + audit output to carry Figma visual references. Update `contracts/report-and-scripts.md` (stdout: drift report) + `contracts/state-and-audit.md` (audit `details`), and the matching implementations: every `components[]` entry in the report gains `figmaNodeId` (and `devModeUrl` — `https://www.figma.com/design/<fileKey>?node-id=<nodeId with : → ->`), and the skill's chat rendering (from T016) surfaces it per component; audit `details` gains the same node reference so the trail is clickable later. Unit/integration assertions in `tests/unit/sync/drift.test.ts` / `tests/integration/sync/report.test.ts` (updated) + the session-flow rehearsal (T017). Must keep the contract machine-readable (no hand-typed URLs — computed from the metadata's `fileKey` + `nodeId`). Per spec.md FR-006 + data-model.md Entity 2 + contracts/report-and-scripts.md + quickstart.md Scenario 2. TDD: failing assertions first; no new domain module (extend existing report/drift/audit surfaces).

  - Cites: contracts/report-and-scripts.md (`components[].devModeUrl` — computed from Entity 6's `fileKey` + the component's `figmaNodeId`) + data-model.md Entity 6 (`fileKey`/`nodeId`) + Entity 1 (`figmaNodeId`).
**Checkpoint**: At this point, User Story 3 should be fully functional — the user can inspect visual intent in Figma from any report/audit artifact without verbal description.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validation, docs, and final gates across all stories.

- [X] T019 [P] Guard the boundary + health-check the whole layer: (a) build-time grep rule — `grep -rE "from ['\"].*sync/" src/` (including relative `../sync/...`) must return nothing (the plugin never imports the sync layer — plan.md "Structure Decision"); (b) no Figma/network/token access in `sync/` — the following must return nothing: `grep -rnE "(FIGMA_ACCESS_TOKEN|['"]node:(http|https|net|tls|websocket)|fetch\(|XMLHttpRequest|WebSocket|axios)" sync/` (doc comments and fixture-sample JSON are fine — flags are for network/token access); plus a focused URL-reference check — `grep -rnE "\.figma\.com" sync/ | grep -v "sync/domain/drift.ts"` must return nothing (the intentional single `devModeUrlFor` URL builder in `sync/domain/drift.ts` emits the clickable devModeUrl required by the T018 report contract — CLI-side, never fetched); (c) `npm run build` (tsc + eslint + bundle) passes — the plugin must be untouched and buildable; (d) full `npm run test:unit` + `npm run test:integration` pass; (e) `node sync/scripts/validate.ts --manifest design-system.map.json --styles styles.css` exits 0; (f) quickstart.md Scenarios 1–3 + 5 pass against the real repo (Scenario 4 requires the live bridge — mark it manual, not green by default). Per plan.md "Structure Decision" + quickstart.md + research.md R-11.

- [X] T020 [P] Document the sync layer for the next developer. Add a short section to `README.md` (or a sibling `docs/figma-sync.md`) covering: what the layer does and does not do (infrastructure, never a component creator), the single trigger (`/usm-figma-sync`, the chat session via the OpenCode skill — no npm script, never in the plugin), prerequisites (Figma Desktop + Bridge pill `Local · ready`, `FIGMA_ACCESS_TOKEN` env var — never in the repo, `.opencode/opencode.json` registration), the three runtime files (`design-system.map.json`, `sync-state.json`, `sync-audit.json`), and the never-touch rules (never commit tokens/metadata; never edit the private file's design content without explicit request; never bypass the confirmation gate; never run `apply.ts` against the real repo without the user's confirm). Keep it short — no duplicate of spec.md/plan.md; just the operator runbook. Per plan.md "Summary" + constitution (Documentation quality).

- [X] T021 Sanity-check task coverage: re-read `specs/004-figma-component-sync/spec.md` + `data-model.md` + `research.md` (R-12 edge cases E-1..E-24) and confirm every MUST-handle case is covered by an implementing + testing task above (each task's coverage list cites its E-cases; missing case → add a task or amend the covering task with the missing edge case before closing this phase). Note this tasks.md as the definitive inventory. Per research.md R-12 + spec.md "Edge Cases".

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 completion - BLOCKS all stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - **US1 (Phase 3)**: Depends on Foundational. T005→T008, T005→T009→T010, T006→T007. T008 is an artifact check, sequential.
  - **US2 (Phase 4)**: Depends on US1's manifest (T008) — the plan builder needs the canonical manifest as its input. T011/T012 run parallel with US1 once Foundational + T005 are done; T013 needs T011 + T012; T014 needs T013; T015 needs T011/T013/T012; T016 needs T010/T014/T015.
  - **US4 (Phase 5)**: Depends on US2's T015 (apply + state + audit).
  - **US3 (Phase 6)**: Depends on US1's T010 (report). Independent of US2/US4 beyond that.
  - **Polish (Phase 7)**: Depends on all desired user stories being complete.

### User Story Dependencies

- **User Story 1 (P1)**: Foundational → T005/T006 → T007/T008/T009 → T010. MVP.
- **User Story 2 (P2)**: Foundational + US1's manifest (T008) → T011/T012 → T013 → T014/T015 → T016.
- **User Story 4 (P2)**: Foundational + US2's T015 → T017. (Evidence trail for US2's flow.)
- **User Story 3 (P3)**: Foundational + US1's T010 → T018. (Visual references in reports/audit.)

### Within Each User Story

- Tests MUST be written and FAIL before implementation (FR-014, TDD) — enforced in each task's description
- Domain modules before scripts; scripts before the skill
- Core implementation before integration
- Story complete before moving to next priority

### Parallel Opportunities

- Phase 2: T002, T003, T004 all in parallel (different files, no dependencies)
- Phase 3: T005 (manifest) and T006 (tokens) in parallel; then T007 (validate.ts) and T009 (drift.ts) in parallel; T008 (initial manifest) after T007; T010 after T009
- Phase 4: T011 (safety) and T012 (audit.ts) in parallel; T013 after both; T014 after T013; T015 after T011/T013/T012
- Phase 5: can start as soon as US2's T015 completes
- Phase 6: can start as soon as US1's T010 completes
- Phase 7: T019 and T020 in parallel

---

## Parallel Example: User Story 1

```bash
# Launch both domain modules for User Story 1 together:
Task: "T005 Create sync/domain/manifest.ts in tests/unit/sync/manifest.test.ts (failing first)"
Task: "T006 Create sync/domain/tokens.ts in tests/unit/sync/tokens.test.ts (failing first)"

# Then, once both land:
Task: "T007 Create sync/scripts/validate.ts in tests/integration/sync/validate.test.ts (failing first)"
Task: "T009 Create sync/domain/drift.ts in tests/unit/sync/drift.test.ts (failing first)"
```

---

## Parallel Example: User Story 2

```bash
# Launch the two foundational-parallel domain modules together:
Task: "T011 Create sync/domain/safety.ts"
Task: "T012 Create sync/domain/audit.ts"

# Then the planner and the two CLIs:
Task: "T013 Create sync/domain/plan.ts (depends on T011 + T012's shared helpers)"
Task: "T014 Create sync/scripts/plan.ts (depends on T013)"
Task: "T015 Create sync/scripts/apply.ts (depends on T011, T013, T012)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: `validate.ts` passes on the real repo; `report.ts` surfaces every component's state
5. Deploy/demo if ready — the mapping layer works standalone

### Incremental Delivery

1. Setup + Foundational → Foundation ready
2. US1 → Validate independently → MVP complete
3. US2 → Run the skill end-to-end (report → plan → confirm → apply → audit) → Validate
4. US4 → Run the session-flow rehearsal → 100% applied ops have `decision: "confirmed"` in the audit trail
5. US3 → Verify visual references render in the report
6. Polish → Full suite green, docs, quickstart validation

### Scope discipline (never let this feature become a component creator)

- No component is created by this feature — Button is a future use of the layer, never a deliverable here
- No per-component design decisions (variants, sizes, states) — deferred to a future use of the infrastructure
- No Figma-side design-content edits without the user's explicit request — the feature never edits the private file's content on its own initiative
- No `npm run` channel, no plugin-side trigger, no CI hook — the skill is the sole developer-facing channel (FR-013)

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Verify tests fail before implementing (FR-014)
- Commit per phase (one commit at each phase's checkpoint, after all of the phase's tasks are checked off) — see .github/skills/usm-task-protocol/SKILL.md
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence — US2 depends on US1's manifest (T008) by design; US4 depends on US2 by design; US3 depends on US1's report (T010) by design

---

## Phase 8: Convergence

**Purpose**: Close the gap between the spec/plan/tasks and the current code + live Figma state. Appended by /speckit.converge after /speckit.implement; appended only — never rewrites the existing tasks above.

- [X] T022 Add the missing "Top instance header /Add button" (211:672) mapping — the live Figma Components section (175:232) now holds 8 top-level components (Story 7:16, Chips 7:14, Task Column 21:1978, Icon frame 25:1995, Release header 57:191, Release 59:901, Top instance - Activity/Task/Epic 211:694, Top instance header /Add button 211:672) but design-system.map.json, contracts/manifest.md ("Required top-level entries today (7)") and the fixtures only cover the original 7. Add the entry (codePaths: src/ui/board-renderer.ts + styles.css — the add-button header-cell code), refresh tests/helpers/sync/metadata-sample.json and contracts/manifest.md to the 8-entry reality, and confirm report.ts surfaces it. Per SC-001 / FR-001 / E-3 (missing)

- [X] T023 Fix the stale top-instance entry in design-system.map.json — it points at figmaNodeId 13:1918, which is now the "State=Enabled" COMPONENT inside the "Top instance - Activity, Task, Epic" set (211:694; children 13:1918 State=Enabled + 211:695 State=Hover). Re-point the entry at the top-level set node 211:694 (variants kept within the same entry), update tests/helpers/sync/manifest-valid.json and metadata-sample.json to match, and confirm validate.ts/report.ts reflect the corrected mapping — never silently report in-sync. Per FR-001 / US1/AC1 / SC-001 (contradicts — mapping currently misidentifies the component)

- [X] T024 Reconcile the out-of-spec Button manifest entry — the manifest now carries a `button` entry (figmaNodeId 204:462, the Buttons section 198:287 — not the Components section; syncStatus in-sync; committed e6940e9 after a user-confirmed figma-to-code manifest-entry-append). The spec (FR-001, SC-003, FR-007, Out-of-scope), plan.md and T008 all state the Button is intentionally NOT in the initial manifest and this feature creates no components (Button is the future unmapped/missing SC-003 case). Revert the entry to the intended unmapped/missing shape (figmaNodeId null, syncStatus unmapped, mirroring tests/helpers/sync/manifest-unmapped.json) or justify/document the deviation with the audit trail — and ensure the drift report does not flag the Button as a permanent missing-figma-node finding (the Components-section metadata scope never includes 204:462). Per FR-001 / SC-003 / FR-007 (unrequested)

- [X] T025 Add the MCP tool-surface verification task — research.md R-13 requires "Task T-1 must confirm the documented tools exist in the installed version before any Figma-side mutation", but no such task exists in tasks.md (T016 encodes the graceful degradation; the check itself is absent — the installed figma-console version, e.g. 2.1.2, is never probed). Add the verification step (a skill/checklist item: confirm the documented figma-console tools used in the skill — file-structure reads, component/frame reads, bounded in-place mutation tools — exist in the installed version; record the result; degrade to reporting if any tool is missing) before any Figma-side mutation. Per research.md R-13 / R-1 (missing)

## Phase 9: Convergence

**Purpose**: Close the residual gaps found by the second /speckit.converge pass (post-Button-style sync, post-analyze fixes) — appended only, never rewrites the existing tasks above.

- [X] T026 Make the default drift flow resolve the documented Button deviation entry — currently the skill reads only the Components-section metadata by default (SKILL.md step 2: "When the Button is in scope"), so the default report permanently flags the Button (figmaNodeId 204:462, Buttons section 198:287 — user-confirmed deviation, audit run-20261201T003506-773721) as out-of-date/missing-figma-node. Either have the default step 1 read the Buttons-section metadata (198:287) as part of step 2, or annotate the deviation entry in the skill chat rendering so it is never reported as a permanent missing-figma-node finding. Per T024 / FR-001 / SC-003 / FR-002 (partial — the default-flow criterion of T024 is not yet met)

- [X] T027 Route sync/scripts/apply.ts file I/O through the sync/lib/io.ts boundary (T003's "ONLY fs boundary") — currently apply.ts uses node:fs/path directly: raw readFileSync for CSS files (css-class-insert), readRaw/writeFileSync/rmSync for the atomic backup/restore (silent best-effort catches — a restore failure would leave the repo half-updated with no diagnostic), and readFileSyncSafe for the audit preflight (duplicated semantics of appendAuditRecord). Route the CSS read through readTextFile, the JSON backup/restore through loadJsonFile/saveJsonFile semantics, and the audit preflight through io.ts; surface any restore failure instead of silently swallowing it. Per T003 (contradicts — stated only-fs-boundary design not honored)
