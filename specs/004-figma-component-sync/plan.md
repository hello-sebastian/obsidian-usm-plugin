# Implementation Plan: Figma Component Sync

**Branch**: `004-figma-component-sync` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-figma-component-sync/spec.md`

**Note**: This plan is written before any implementation; every decision below is binding for `/speckit.tasks` and `/speckit.implement`. The spec intentionally contains no implementation details (no libraries, no APIs); this plan resolves them.

## Summary

Build a repo-side, developer-only **sync infrastructure** that links the 8 top-level components in the Figma "Components" section (USM-Obsidian-Board, node 175:232 — Story, Chips, Top instance, Top instance header /Add button, Task Column, Icon frame, Release header frame, Release frame) to their code paths in the Obsidian plugin, and supports on-request, user-confirmed, bidirectional sync.

The infrastructure is deliberately **not** a component creator: no components are created or migrated by this feature. The Button is the canonical future test case — it is in the manifest today as a documented, user-confirmed deviation (`figmaNodeId` `204:462`, Buttons section `198:287`; see contracts/manifest.md), but this feature still creates no components. Everything (manifest, safety rules, confirmation gate, audit, drift report) is enforced by the deterministic layer in code — never by the local model's prompt. The single developer trigger is an OpenCode skill (`/usm-figma-sync`) invoked in the chat session; deterministic scripts are building blocks invoked by the skill, never user-facing channels.

Technical approach: a repo-side TypeScript engine (`sync/` at the repository root, parallel to the existing `e2e/` and `package_scripts/` tooling) — pure functions (`sync/domain/`) with zero side effects, thin CLI entry points (`sync/scripts/`), JSON contract files at repo root (`design-system.map.json`, `sync-state.json`, `sync-audit.json`), and a new OpenCode skill (`.opencode/skills/usm-figma-sync/SKILL.md`) that orchestrates the flow. Figma access goes through the `southleft/figma-console-mcp` MCP bridge, invoked by the session — deterministic scripts never call Figma directly. The verified tool surface (metadata reads, in-place mutations, toolsets, confirmation/elicitation, library-publish gap) is catalogued in [research.md](./research.md) R-1; the deterministic layer must never hardcode tool names.

## Technical Context

**Language/Version**: TypeScript 5.8 (strict mode, `noUncheckedIndexedAccess`, `allowImportingTsExtensions` + `noEmit`) — runs directly on Node.js 26.x (type stripping, no build step). Plugin itself (src/) is unchanged.

**Primary Dependencies**: No new runtime dependencies. Repo-side tooling uses Node 26.x built-ins (`node:fs`, `node:path`, `node:url`) and the existing dev stack (vitest 3.x, tsc, eslint). Figma access via `southleft/figma-console-mcp` (npx subprocess, run by OpenCode, not by the scripts) — **no npm dependency added to package.json**.

**Storage**: Three repo-root, version-controlled JSON files (documented defaults, per spec Clarifications):
- `design-system.map.json` — manifest (the mapping, single source of truth)
- `sync-state.json` — last-sync state (per-component freshness, sentinel for "fresh baseline" detection)
- `sync-audit.json` — per-run audit records (evidence trail for the local-model goal)

**Testing**: vitest 3.x (existing suite) — `tests/unit/sync/*.test.ts` for the pure domain layer (TDD, Red-Green-Refactor), `tests/integration/sync/*.test.ts` for the script entry points against fixture manifests/state (isolated with temporary files). `fileParallelism: false` is already configured; `tests/helpers/` fixtures reused. Existing conventions: test files mirror the subject (`sync-manifest.test.ts`, `sync-drift.test.ts`, …), under `tests/unit/sync/` and `tests/integration/sync/`; fixtures under `tests/helpers/sync/`.

**Target Platform**: macOS dev machine + Figma Desktop (the MCP bridge requires the Figma desktop app / API bridge). Obsidian plugin is **not** touched and must remain Desktop+Mobile compatible.

**Project Type**: Developer tooling / CLI-ish scripts + orchestration skill (not an Obsidian plugin feature).

**Performance Goals**: Interactive, user-perceived — each deterministic script run completes in well under a second (manifest load/validate is a single file read; drift/report compute is over 8 entities + ~60 variants). No perf target beyond this.

**Constraints**:
- Repo-side only — never inside Obsidian, never on the plugin build; the plugin (`src/`) must never import from `sync/` or reference Figma (no network calls from the plugin).
- No `FIGMA_ACCESS_TOKEN` anywhere in the repo — environment variable only.
- Deterministic layer must be testable without Figma, without an LLM, and without network — Figma metadata enters as JSON (stdin or file), never via direct API calls from the scripts.
- Safety rules (no deletion, in-place edits, no token-system replacement, confirmation gate) are code-enforced in the deterministic layer, not in the agent's prompt.
- Figma-side changes flow through the Figma library update flow (publish + review/accept) when the file is published as a library; otherwise reported for direct in-Figma acceptance — never silently applied.
- TDD mandatory for all sync domain logic (Constitution v1.8.0).
- English docs and code comments (Constitution v1.8.0).

**Scale/Scope**: 8 top-level entities (Story, Chips, Top instance, Top instance header /Add button, Task Column, Icon frame, Release header frame, Release frame) plus nested variant axes (Icon: 20 icons × Size × Fill × Active; Release header: Open/Close; Release: Open/Closed) — well under a hundred tracked variants. Not scaling to millions.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1.*

| Gate (constitution principle) | Verdict | Evidence / note |
|---|---|---|
| I. Obsidian ecosystem & view architecture | **PASS** | The plugin is untouched; no Obsidian API usage in the sync layer; no plugin-side invocation. `src/` unchanged. |
| II. Security, privacy, fault tolerance | **PASS** | Sync is repo-side; vault content never enters the sync layer (no plugin involvement); `FIGMA_ACCESS_TOKEN` in env only; scripts never make network calls; defensive reads (missing/corrupt manifest → report + fresh baseline, never crash the plugin). |
| III. Lifecycle, code quality, TDD | **PASS (with requirement)** | Strict TS + pure functions + domain isolation (`sync/domain/` zero side effects, no Obsidian imports, no fs/network). TDD enforced: every domain module lands with a failing-first unit test. Modules kept focused; no giant files. |
| IV. UX/accessibility | **PASS (n/a)** | No UI is added; the user gate is conversational in the chat session (the skill's output contract) — no Obsidian surface change. |
| V. Performance & observability | **PASS** | Deterministic scripts are O(n) over ≤ 8 top-level entities + ≤ 60 variants; output is JSON/human report; no caching needed. No events to rate-limit (no plugin runtime). |
| VI. Data portability & config contract | **PASS** | Manifest/audit/state are self-describing JSON at repo root, version-controlled, portable, human-readable. Public contract (manifest schema) documented in `contracts/manifest.md`; breaking changes versioned. |
| VII. Pragmatic architecture | **PASS** | Pure functions, no class hierarchies, no Obsidian imports, no DI framework; plain CLI scripts; 3 tooling files (domain/scripts/lib) mirrors the project's layered style. No premature generality (no plugin system, no plugin discovery — 8 components, not N). |
| Task Breakdown & Execution Rules | **PASS (spec-aligned)** | Spec already scopes each phase; tasks.md will split by domain module (see Project Structure) so each compilable/testable increment is one task. |
| Additional: Minimization of dependencies | **PASS** | Zero new runtime or dev dependencies (Node built-ins + vitest already present). |
| Additional: English documentation | **PASS** | All spec/plan/contracts/tasks artifacts in English. |

**Gate result: PASS, zero violations requiring justification.**

## Project Structure

### Documentation (this feature)

```text
specs/004-figma-component-sync/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
│   ├── manifest.md
│   ├── state-and-audit.md
│   └── report-and-scripts.md
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
sync/
├── domain/                      # Pure TypeScript, zero side effects beyond arguments (Constitution VII)
│   ├── manifest.ts              # Schema, load, validate, normalize, diff (pure)
│   ├── drift.ts                 # Per-component freshness/status computation (pure)
│   ├── plan.ts                  # Edit-plan builder + confirmation-gate check (pure)
│   ├── safety.ts                # Safety-rule enforcement: no delete, in-place only, no token-system replacement, instance-overwrite lock (pure)
│   ├── tokens.ts                # Token-contract check: styles.css hex/rgba scan (pure, deterministic). L3→L2 alias validation is Figma-side metadata — session-side, never in the scripts (R-6)
│   ├── audit.ts                 # Audit record + sync-state construction and merge (pure)
│   └── errors.ts                # Typed error/validation results (pure)
├── lib/
│   └── io.ts                    # Thin IO: JSON file load/save, path resolution, error mapping (the ONLY fs boundary)
└── scripts/                     # CLI entry points — invoked BY THE SKILL, never user-facing channels (FR-013)
    ├── report.ts                # → drift report JSON (manifest + sync-state + Figma metadata input)
    ├── validate.ts              # → validation result JSON (manifest schema + styles.css token scan)
    ├── plan.ts                  # → validated edit plan JSON (ops typed: mechanical vs agent/judgment)
    └── apply.ts                 # → applies mechanical ops + writes state (--plan, --confirm --plan-hash; refuses otherwise); --baseline-only (fresh baseline); --audit-only (session-side audit append)

.opencode/skills/usm-figma-sync/
└── SKILL.md                     # The single developer trigger (mirrors .opencode/skills/usm-e2e/SKILL.md pattern)

tests/unit/sync/                 # TDD'd pure-function unit tests (Red-Green-Refactor)
tests/integration/sync/           # Script-entry integration tests (temp dir, never the real repo)
tests/helpers/sync/              # Fixtures: manifests, state files, Figma metadata samples, styles.css fixtures
sync-audit.json                  # Repo-root evidence trail (version-controlled, created on first sync)
sync-state.json                  # Repo-root freshness sentinel (version-controlled)
design-system.map.json           # Repo-root manifest (version-controlled, the canonical mapping)
```

**Structure Decision**: The sync engine lives at repo root as `sync/` (parallel to `e2e/` and `package_scripts/`) — not inside the plugin's `src/`, because it is developer tooling, not plugin code. Its `domain/` layer mirrors the plugin's `src/domain/` discipline (pure, zero side effects) but is isolated from all Obsidian imports. Tests mirror the plugin's existing conventions (`tests/unit/sync/*.test.ts` + `tests/integration/sync/*.test.ts`, vitest, `fileParallelism: false`, fixtures under `tests/helpers/sync/`). `sync/` is never imported by `src/` — enforced by (a) the `tsconfig` `include` (only `src/**`, `sync/**`, `tests/**` are compiled), and (b) a build-time grep rule in tasks: `grep -rE "from ['\"].*sync/" src/` must return nothing (relative `../sync/...` imports included). `sync/` must stay type-clean under the build — `tsc -noEmit` is part of `npm run build` and covers `sync/**` via `include`.

**Runtime note**: `sync/scripts/*.ts` and `sync/lib/io.ts` are run directly by the skill on Node 26 via native type stripping — every import inside `sync/` carries its `.ts` extension (e.g. `./domain/manifest.ts`). `tsconfig.json` enables `allowImportingTsExtensions` + `noEmit` (both already in effect) so `tsc` agrees. `src/` stays extensionless — the plugin bundle is built by esbuild, which resolves it.

**Session-side Figma access**: the skill requires the MCP bridge registered in `.opencode/opencode.json` (project config): `mcp.servers["figma-console"]` — `npx -y figma-console-mcp@latest`, env `FIGMA_ACCESS_TOKEN` (never in repo — `{env:FIGMA_ACCESS_TOKEN}` substitution, user's shell exports the token), `ENABLE_MCP_APPS=true`, `codemode: false` (mirrors the repo's codegraph server), `timeout: { startup: 60000, execution: 300000 }`. The repo-level `opencode.jsonc` is root-owned and not writable by this agent — when that's fixed, consolidate the entry into it (it overrides nothing — same home). The token is never committed; Figma Desktop + the Desktop Bridge plugin (imported from `~/.figma-console-mcp/plugin/manifest.json`, running in the USM-Obsidian-Board file) are required for the tools to reach Figma.

**Temp file hygiene (C2)**: the skill passes Figma metadata and the intent file to scripts via files — e.g. `.cache/figma-sync-<ts>.json` — and deletes them after the run (or on failure). The scripts never log, embed, or store raw metadata beyond the report/audit; only machine-readable JSON crosses the boundary.

**Manifest mutation rules (C6)**: `design-system.map.json` is written only by `apply.ts` (confirmed `--plan` apply, `--baseline-only`, or an explicit `manifest-update` op). `report.ts` and drift never touch it. Audit/state files are append/overwrite per their contracts — never by read-only flows.

**Figma-mutation safety (L1)**: deterministic validation proves only what it can see — ops **by type**. In-place Figma mutations execute in the session via MCP (`figma_execute` has no dialog); the safety rules about deletion/redraw are prompt discipline for these ops, not code enforcement. The skill must use bounded mutation tools (`figma_rename_node`, `figma_set_description`, native slot tools) for in-place edits, never `figma_execute` for anything that can delete/redraw/replace Figma content. Figma-side outcomes are recorded in the audit trail by the session via `apply.ts --audit-only` (see below).

**Post-run audit (L2)**: `apply.ts --audit-only --record <file>` appends the final run record (including rejected/pending ops and Figma-side outcomes) to `sync-audit.json`. Confirmed apply (`--plan`) writes state (manifest/`sync-state.json`) but **not** audit — the audit append is always a single session-side step per run. `--baseline-only` performs the fresh-baseline step (stale manifest → fresh state + audit) described in data-model Entity 5. Neither path may write over existing audit history (append-only, E-21).

**Fresh baseline (L3)**: when `report.ts` reports a stale manifest (`fresh: false`), the skill must run `apply.ts --baseline-only` and set `syncStatus: "unknown"` in the manifest before proposing any sync. Never skipped silently.

## Post-design Constitution Check (Phase 1)

Re-evaluated after the Phase 1 design landed — the design introduces the same gates, unchanged:

| Principle | Post-design verdict | Note |
|---|---|---|
| I. Obsidian ecosystem | PASS | No Obsidian API used; no plugin change; `sync/` is never imported by `src/` |
| II. Security | PASS | Scripts never resolve tokens; Figma metadata arrives via stdin/file; audit/state never carry secrets |
| III. TDD & isolation | PASS | `sync/domain/` is pure; every module lands with a failing-first unit test (FR-014, Constitution v1.8.0) |
| IV. UX | PASS (n/a) | No UI added; user gate is conversational in the session |
| VI. Data portability | PASS | Manifest/state/audit are self-describing JSON, version-controlled, contract-documented in `contracts/` |
| VII. Pragmatic architecture | PASS | Pure functions + thin CLI scripts + single IO boundary (`lib/io.ts`); no class hierarchies, no DI, no plugin discovery |
| Task granularity | PASS | Planned as per-domain-module tasks in `tasks.md` (each compilable + testable in isolation) |

No new violations introduced by Phase 1 → Complexity Tracking remains empty.

## Complexity Tracking

> No constitution violations requiring justification — this table is intentionally empty. The Constitution Check gate PASSED on first evaluation.
