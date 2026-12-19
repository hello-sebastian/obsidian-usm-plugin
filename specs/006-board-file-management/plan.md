# Implementation Plan: Board File Management

**Branch**: `006-board-file-management` (git working tree is on `master`; the repo's `setup-plan.sh` does not create branches — same precedent as 003) | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/006-board-file-management/spec.md` (iteration-3 reviewed: 30 FR, 39 acceptance scenarios, 8 SC; three informed assumptions proceeding on the owner-veto path).

## Summary

Board File Management adds a **Board files** section to the plugin settings with three persisted presets (structure / naming / multi-board strategy) and two independent actions (**Reorganize files**, **Apply prefixes**) that move, rename, and copy the notes linked from board bodies — forward-only, never destructive, collision-gated by a pre-flight dialog, with per-run reports and stateless resume. It also upgrades two existing flows: inline card rename becomes a gate-aware file operation (FR-027) and note creation follows the structure preset (FR-030).

Technical approach: a **pure domain planner** (`src/domain/file-organization.ts`) computes the full deterministic plan from vault state (no Obsidian imports, TDD); a **vault executor adapter** (`src/obsidian/board-file-organizer.ts`) runs it through the official gate-aware APIs (`app.fileManager.renameFile`, `vault.process`, `vault.createFolder`), re-reading the gate before every operation; the **settings UI** extends the existing `UsmSettingTab` with Obsidian-native controls and dialogs (`src/ui/`). Link updates on rename are performed by Obsidian itself (gate on) — the plugin never rewrites note bodies except the FR-014 slot fill and the FR-018 copy re-point (FR-028).

## Technical Context

**Language/Version**: TypeScript 5.8, `strict: true`, ES modules; bundled by esbuild into `main.js` (Constitution III.2/III.3).

**Primary Dependencies**: Obsidian API (`obsidian` 1.12.3 typings; runtime 1.14.5) — **no new NPM dependencies** (Constitution: dependency minimization). Reused in-repo: `src/domain/debounce.ts`, `src/domain/templates.ts`, `src/domain/board-file.ts` (parser/serializer), `src/obsidian/story-attributes.ts` (frontmatter/wikilink helpers), `src/ui/en.ts` (i18n), `src/ui/dialogs.ts` (Modal pattern).

**Storage**: two stores only — (1) vault Markdown files via the official Vault/FileManager API (Constitution I.5), (2) plugin settings in `data.json` (`loadData`/`saveData`, three new preset fields — state tier 1 per Constitution VI/VII). The interrupted-run indicator is tier-3 in-memory state (FR-025).

**Testing**: Vitest (`npm test`, `test:unit`, `test:integration`) — TDD mandatory for all domain logic (Constitution III.9); integration harness `tests/helpers/mock-board-vault.ts` extended for gate/rename mocking; E2E on the committed `test-vault/` via `e2e/*.mjs` + the `usm-e2e` skill (gate behavior, slot-cascade guard pre-spec §7.5).

**Target Platform**: Obsidian Desktop + Mobile (`isDesktopOnly: false`, `minAppVersion: 1.1.0`) — no Node/Electron APIs (Constitution I.4). Mobile *verification* is deferred per spec Assumptions; support is not.

**Project Type**: Obsidian Community Plugin (single bundle `main.js`).

**Performance Goals**: a 200-file run completes with a full report and no interaction beyond the initial click + collision confirmation (SC-008); planner is O(n log n); re-renders debounced (250 ms, existing pattern) and never in an event loop (FR-011).

**Constraints**: never overwrite, delete, or trash a user file (FR-021/SC-007); gate fail-closed — unreadable setting treated as off (FR-003); note bodies byte-identical outside FR-014/FR-018 writes (FR-028); file names NFC-normalized, compared case-insensitively (FR-029); mobile-safe APIs only.

**Scale/Scope**: vaults with dozens of boards and 200+ linked notes; the feature touches only notes linked from board bodies — board files themselves are never moved/renamed/copied/deleted (FR-002).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Principle (constitution) | Status | How the plan satisfies it |
|---|--------------------------|--------|---------------------------|
| I.1 | Obsidian docs / official API as source of truth | ✅ | Gate read via the official `alwaysUpdateLinks` config key; rename/move via official `FileManager.renameFile` ("update all links … depending on the user's preferences", obsidian.d.ts:2772–2778) |
| I.4 | Multiplatform; no Node/Electron modules | ✅ | Vault/FileManager APIs only; no `fs`/`path`; `isDesktopOnly: false` preserved. Mobile verification deferred (spec Assumptions) — support intact |
| I.5 | File operations exclusively via `app.vault` / adapter | ✅ | All reads/writes/renames/folder creation through `app.vault` + `app.fileManager`; nothing touches disk directly |
| I.6/I.9/I.10 | Dual-mode integrity; native components; reuse built-ins | ✅ | Board source files never corrupted (byte-preservation FR-018/FR-028 per board-file-format.md:47/:57); `SettingTab`/`Modal`/`Notice` + Obsidian CSS variables; numeric-suffix and dialog conventions follow Obsidian behavior |
| II.5/II.6 | Fault tolerance; defensive data operations | ✅ | Three skip reasons + stateless resume (FR-022/FR-026); ci+trim frontmatter matching, invalid persisted value → default (FR-006); gate fail-closed (FR-003); TOCTOU target re-check (FR-022) |
| II.7 | Non-destructive file operations | ✅ | `vault.process` for content writes; zero overwrite/delete/trash paths in the feature (FR-021, SC-007 anti-delete test) |
| III.1 | Strict lifecycle (`register*` helpers) | ✅ | New listeners/polling registered via `registerEvent`/`registerInterval`/`registerDomEvent`; cleaned on unload/settings close |
| III.2/III.3 | TS strict, no `any`; single esbuild bundle | ✅ | The untyped `vault.getConfig` is accessed through a narrow structural type (research R-01), never `any`; no new deps |
| III.9 | TDD (Red-Green-Refactor) for business logic | ✅ | Planner, naming/sanitizer, collision adapter, settings validation are pure domain → test-first; executor covered by integration tests on the mock vault |
| III.10 | Domain isolation (pure logic, mockable adapters) | ✅ | Zero Obsidian imports in `src/domain/file-organization.ts` / `file-naming.ts`; vault access confined to `src/obsidian/board-file-organizer.ts` |
| IV | Native look & feel; accessibility; non-intrusive | ✅ | Obsidian components + CSS variables; sentence-case EN copy from pre-spec §4.1 verbatim; Cancel-left/Continue-right native order; one report dialog per run (no Notice spam) |
| V.1/V.2 | `metadataCache` for links/frontmatter; event-driven + debounce | ✅ | Board links parsed via existing parser over `metadataCache`; no synchronous disk reads for planning; re-render reuses BoardView live-update wiring + 250 ms debounce (FR-011) |
| VI/VII | Three-tier state; pure functions over classes; strict 3-layer dirs | ✅ | Presets → `data.json` (tier 1); board frontmatter untouched (tier 2); indicator in-memory (tier 3); exported pure functions; `domain/obsidian/ui` boundaries respected |
| Deps | Minimization; license compatibility | ✅ | No new packages |
| Workflow | Use-case + impact documented; tests in PR; E2E | ✅ | Spec 006 is the use-case record; phase commits include tests; E2E on `test-vault/` via `usm-e2e` skill |

**Result: PASS — no violations.** Complexity Tracking stays empty.

One clarification is recorded (not a violation): `board-file-format.md:55` ("nothing is stored in plugin settings") refers to *board-level relationships*; 006's presets are organization *preferences* — the map remains fully reproducible from board files alone without them. See `contracts/amendments-003.md`.

## Project Structure

### Documentation (this feature)

```text
specs/006-board-file-management/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── file-organization-planner.md
│   ├── naming-helpers.md
│   ├── vault-executor.md
│   ├── settings-section-ui.md
│   ├── dialogs-and-notices.md
│   ├── inline-rename-and-creation.md
│   ├── persistence.md
│   └── amendments-003.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 output (/speckit.tasks — NOT created here)
```

### Source Code (repository root)

```text
src/
├── domain/
│   ├── file-organization.ts   # NEW — pure planner: type table, owner-board rule,
│   │                          #   deterministic plan computation, collision detection,
│   │                          #   slot-fill & copy-name decisions (FR-008..FR-026 inputs)
│   ├── file-naming.ts         # NEW — pure naming: prefix map (FR-012/FR-013),
│   │                          #   sanitizer (FR-029), numeric-suffix adapter (FR-020),
│   │                          #   NFC + case-insensitive comparison helpers
│   ├── templates.ts           # MODIFY — sanitizeFileName hardening (FR-029);
│   │                          #   existing 5 call sites keep working + regression tests
│   │                          #   for already-safe inputs (R-09 scoping)
│   ├── debounce.ts            # EXISTING — reused for run-end re-render debounce
│   └── board-file.ts          # EXISTING — parser/serializer reused for copy re-point
├── obsidian/
│   ├── board-file-organizer.ts # NEW — vault executor: gate read/re-read (fail-closed),
│   │                           #   board & linked-note discovery via metadataCache,
│   │                           #   plan execution (renameFile/createFolder/copy/process),
│   │                           #   TOCTOU re-checks, skip reasons, run lifecycle,
│   │                           #   interrupted-state (in-memory), report emission
│   ├── board-file-writer.ts    # MODIFY — createNote placement per structure preset
│   │                           #   (FR-030); slot-fill helper reused by organizer
│   ├── board-view.ts           # MODIFY — inline-rename commit → gate-aware file op
│   │                           #   (FR-027); post-run re-render trigger (FR-011)
│   ├── settings.ts             # MODIFY — UsmSettings + 3 preset fields; validation
│   │                           #   on load (invalid → default, FR-006); section render
│   └── main.ts                 # MODIFY (minimal) — pass settings/accessors to section
├── ui/
│   ├── settings-board-files.ts # NEW — "Board files" section: 3 dropdowns, 2 action
│   │                           #   buttons, gate warning, no-boards hint, indicator,
│   │                           #   gate polling while visible (research R-02)
│   ├── dialogs.ts              # MODIFY — collision dialog, skipped-files dialog,
│   │                           #   run-report dialog (Modal pattern, native button order)
│   └── en.ts                   # MODIFY — all user-facing strings (pre-spec §4.1 verbatim)
tests/
├── unit/
│   ├── file-organization.test.ts  # NEW — planner: every §7.17 matrix cell, owner rule,
│   │                              #   determinism, slot-fill condition, copy naming,
│   │                              #   type resolution (ci/trim/typo→Undefined, D9),
│   │                              #   board exclusion + vault-root board, embeds pin
│   ├── file-naming.test.ts        # NEW — sanitizer char set, prefix strip/apply,
│   │                              #   suffix adapter, NFC/ci comparisons
│   ├── templates.test.ts          # MODIFY — sanitizer hardening regressions
│   ├── settings.test.ts           # NEW — preset validation (valid/invalid/missing)
│   ├── settings-board-files.test.ts # NEW (jsdom) — section UI: gate warning + disabled
│   │                              #   controls, zero-boards ordering (hint first),
│   │                              #   indicator lifecycle, dropdown↔field binding,
│   │                              #   §4.1 copy strings
│   ├── dialogs.test.ts            # MODIFY — 006 dialogs: collision (Cancel-left /
│   │                              #   Continue-right, resolutions), skipped (×3 reasons),
│   │                              #   report modal (full + partial after interrupted run,
│   │                              #   `(new)` markers, §7.9 v2.9)
│   └── board-file-writer.test.ts  # MODIFY (lives in unit/) — creation location per
│                                  #   preset (FR-030); createNote-signature ripple
├── integration/
│   ├── organize-run.test.ts       # NEW — executor on mock vault: named link-rewrite
│   │                              #   test (§7.9 v2.6: alias/anchor preserved, owner +
│   │                              #   foreign links untouched, non-target lines
│   │                              #   byte-identical, no-op re-run), gate abort mid-run
│   │                              #   + per-op gate re-read (FR-004), TOCTOU skips ×3,
│   │                              #   ci folder merge (FR-009), board-detection variants
│   │                              #   (FR-002), resume corners (§7.9: reuse / different-
│   │                              #   file-at-target / preset change between runs /
│   │                              #   clean-vault no-op), bounded re-render/no loop
│   │                              #   (§7.6), anti-delete spy (never vault.delete /
│   │                              #   fileManager.trashFile — §7.9 v2.9, FR-021/SC-007),
│   │                              #   empty type folders never deleted, report contents
│   ├── inline-rename.test.ts      # MODIFY — EXISTS today (pins 003 FR-033 frontmatter-only
│   │                              #   rename); ripple: gate-on path becomes renameFile
│   │                              #   (FR-027, §7.8 QA MINOR 13); add both gate states,
│   │                              #   collision suffix, empty-title no-op, shared-note
│   │                              #   owner rule
│   ├── formatting-single-owner.test.ts # MODIFY — createNote-signature ripple (FR-030)
│   └── duplicate-flow.test.ts    # MODIFY — createNote-signature ripple (FR-030; T042): duplicate flow's DIRECT createNote call (~:1796) + copied-note placement
└── helpers/
    ├── obsidian-stub.ts           # EXTEND (§7.9): Notice, Setting/PluginSettingTab/
    │                              #   DropdownComponent stubs, registerEvent ref-tracking,
    │                              #   plugin persistence seam — settings/UI tests fail at
    │                              #   import without it (vitest aliases obsidian → stub)
    └── mock-board-vault.ts        # EXTEND (canonical list, R-12): gate config mock read
                                   #   fresh per call, renameFile link-update mock,
                                   #   createFolder throws-on-exists, event emission
                                   #   (metadataCache 'changed' after rename/create — §7.6),
                                   #   folder-aware getFirstLinkpathDest, failure-injection
                                   #   seam (vi.spyOn), persistence seam
e2e/ + test-vault/                 # E2E via usm-e2e skill: gate flip mid-run; §7.5
                                   #   slot-cascade guard (quickstart scenario 9 + fixtures:
                                   #   board link to S4, `[[X|alias]]` fixture, app.json
                                   #   gate pin + restart/eval, restore after mutation);
                                   #   200-file fixture generation + SC-008 report
```

**Structure Decision**: single-project Obsidian plugin layout (existing convention: `src/domain` pure → `src/obsidian` adapters → `src/ui` rendering, Constitution VII.2). The feature adds two new domain modules and one new adapter module; everything else extends existing files in place. No new directories beyond `contracts/` for this feature's docs.

## Complexity Tracking

> No Constitution violations — table intentionally empty.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| —         | —          | —                                   |

## Constitution Check (post-design re-check, after Phase 1)

*GATE: Re-evaluated after research.md + data-model.md + contracts/ + quickstart.md.*

| # | Principle | Status after design | Evidence |
|---|-----------|--------------------|----------|
| I.1 | Obsidian official API as source of truth | ✅ holds | R-01/R-03: gate via `alwaysUpdateLinks` config key; renames via `FileManager.renameFile` (docs: obsidian.d.ts:2771–2778); `vault.getConfig` absence from public typings handled with a narrow structural cast, fail-closed — no `any`, no guessing |
| I.4 | Multiplatform, no Node/Electron | ✅ holds | All contracts use Vault/FileManager/MetadataCache APIs only; no `fs`/`path`/Node imports anywhere in the design; `isDesktopOnly: false` preserved |
| I.5 | Vault access exclusively via `app.vault`/adapter | ✅ holds | R-04/R-05/R-06: folder creation, copy, and content writes all go through official Vault APIs; `.obsidian/app.json` direct-read alternative explicitly rejected |
| I.6/I.9 | Dual-mode integrity; native components | ✅ holds | FR-028 byte-preservation bound by 003 :47–:49/:57 (contracts amendments D); dialogs/settings use `Modal`/`Setting`/`Notice` + CSS variables (settings-section-ui.md rule 9) |
| II.5/II.6 | Fault tolerance; defensive operations | ✅ holds | Three skip reasons + TOCTOU re-checks + stateless resume (vault-executor.md rules 9–10, 15); settings validation with per-field fallback (persistence.md rules 1–3); gate fail-closed |
| II.7 | Non-destructive operations | ✅ holds | `vault.process` for every content write; anti-invariants 18–20 (vault-executor.md): never overwrite/delete/trash — enforced by an automated anti-delete spy test (organize-run.test.ts, §7.9 v2.9) with the SC-007 E2E audit (quickstart scenario 8) as defense-in-depth |
| III.1 | Strict lifecycle | ✅ holds | R-02 poll via `registerInterval` created once, cleared in `hide()`, re-armed on `display()` (no duplicate intervals); R-07 trigger registered through the plugin lifecycle, cancelled on view close (existing `refreshDebounced.cancel()` pattern) |
| III.2/III.3 | TS strict, no `any`, single bundle | ✅ holds | R-01 narrow structural type instead of `as any`/`@ts-expect-error`; no new dependencies; esbuild bundle unchanged |
| III.7 / doc-quality | Documentation on functional changes; README + CHANGELOG quality | ✅ holds | T048 (phase 9) adds the README **Board files** section + **Settings** rows and a CHANGELOG `[Unreleased]/Added` entry; pre-spec §4.1 copy is the source (tasks.md Phase 9) |
| III.9 | TDD mandatory | ✅ holds | 7 of 8 contracts carry a Test obligations section (amendments-003.md is doc-only — its edits are verified by review of the applied changes, not tests); quickstart defines the red→green phase commits; no domain code without a failing test first |
| III.10 | Domain isolation, mockable adapters | ✅ holds | `file-organization.ts`/`file-naming.ts` pure (zero Obsidian imports); `OrganizerDeps` injects `app` + settings accessor; mock-vault harness extended (R-12) |
| IV | Native look & feel, accessibility, non-intrusive | ✅ holds | Pre-spec §4.1 copy verbatim; Cancel-left/Continue-right native order (round #8 finding); one report dialog per run, no Notice spam (IV.7); dialogs-and-notices.md Notices section (sparing emission) |
| V.1/V.2 | metadataCache; event-driven + debounce | ✅ holds | R-07/R-08: snapshot from metadataCache, no synchronous disk reads except where content bytes are required; 250 ms debounce reusing `src/domain/debounce.ts`; mocks must emit the events the wiring listens to (R-12) |
| VI/VII | Three-tier state; pure functions; strict layering | ✅ holds | data-model.md: presets tier 1 (`data.json`), frontmatter tier 2 (untouched except owned slots), indicator tier 3 (in-memory, FR-025); no journal/undo/persisted plans (D12/D4); domain/obsidian/ui boundaries per contract headers |
| Dependencies | Minimization; license compatibility | ✅ holds | Zero new packages — NFC normalization is standard JS (`String.prototype.normalize`); all helpers in-repo |
| Workflow | Use-case + impact documented; tests in PR; E2E | ✅ holds | Spec 006 = use-case record; amendments-003.md = impact record; quickstart phase commits bundle tests; E2E on `test-vault/` via the `usm-e2e` skill (scenarios 1–9, incl. the §7.5 slot-cascade guard) |

**Result: PASS — zero violations introduced by the design.** All three informed assumptions remain owner-veto-path with containment points isolated (R-14, R-15, FR-014 slot fill) — a veto would not re-open the architecture.

**Complexity Tracking: still empty.**
