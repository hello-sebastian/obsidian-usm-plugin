---

description: "Task list for board file management (settings section + gate, structure/naming/multi-board presets, Reorganize files + Apply prefixes actions, collision dialog, skipped-files dialog, run reports, interruption + stateless resume, inline-rename file operation, creation location)"
---

# Tasks: Board File Management

**Input**: Design documents from `/specs/006-board-file-management/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/ (8), quickstart.md

**Tests**: Test-first (Red→Green) is MANDATORY for every domain, executor, settings, dialog, and integration task (Constitution III.9; plan.md Testing). Red tasks must FAIL before their Green task runs. Manual verification runs through quickstart scenarios 1–9 via the `usm-e2e` skill (Phase 9), per the manual-test convention (`specs/002-e2e-test-env/contracts/task-convention.md`).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story. Phase order within P1 is dependency-driven: **US3 runs before US2** (FR-015 routes Apply-prefixes collisions through the US3 pre-flight flow, and the collision machinery gates every run of both actions — US3 why-priority). US1 builds the shared safe-run machinery (planner + executor + all three dialogs) because a reorganize run cannot ship without never-overwrite protection (Constitution II.7, FR-021) — this groups the first user-visible increment (planner + executor + settings section + gate + dialogs); the US3 phase then pins the US3 acceptance guarantees as dedicated tests.

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story?]**: Which user story this task belongs to (US1–US6 per spec.md); omitted for tasks not belonging to a user story (Setup / Foundational / Polish)
- Include exact file paths in descriptions

## Path Conventions

- **Single project**: `src/`, `tests/` at repository root; git working tree stays on `master` (no feature branch — plan.md, precedent 003)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the existing 003 pipeline is green before feature work begins

- [ ] T001 Baseline verification: `npm install`, `npm run build`, `npm test`, `npm run lint` all green on `master`; the 003 three-layer structure (`src/domain/`, `src/obsidian/`, `src/ui/`) loads and the map view renders in `test-vault/` (quickstart.md Prerequisites; package.json, README.md)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Test-infrastructure extensions + pure naming/type foundation + settings schema — everything every story builds on

**⚠️ CRITICAL**: No user story phase may begin until this phase is complete

- [ ] T002 [P] Extend the obsidian runtime stub — `Notice`, `Setting`, `PluginSettingTab`, `DropdownComponent` stubs, `registerEvent` ref-tracking, plugin persistence seam in `tests/helpers/obsidian-stub.ts` (settings/UI/dialog tests fail at import without it — vitest aliases `obsidian` → stub; plan.md tests/helpers, pre-spec §7.9, research R-12)
- [ ] T003 [P] Extend the mock-vault harness per the R-12 canonical list in `tests/helpers/mock-board-vault.ts` — gate config mock read fresh per call (`alwaysUpdateLinks`), `renameFile` link-update mock, `createFolder` throws-on-exists, `metadataCache` 'changed' event emission after rename/create (§7.6), folder-aware `getFirstLinkpathDest`, failure-injection seam (`vi.spyOn`), persistence seam
- [ ] T004 [P] Type tables (no behavior yet) — create `src/domain/file-naming.ts` with the pure constants/types: `NoteType` + `TypeTable` (data-model.md §2 NoteType/TypeTable) — fixed English folder names Story/Epic/Task/Activity/Release/Undefined (FR-009), letter map E/T/A/R/S + full-prefix map + ` - ` separator (FR-012)
- [ ] T005 Test-first RED — `tests/unit/file-naming.test.ts` (NEW): full `contracts/naming-helpers.md` surface — `sanitizeVaultName` per data-model.md §2 SanitizedNameRules (FR-029: forbidden chars `\ / : * ? " < > | # ^ [ ]`, trailing dots/spaces, Windows-reserved names → `Untitled` replacement preserving the extension (assumption A-8), 200-char basename cap (A-10)); `isPathEqual` + `comparePathCiNfc` (NFC + case-insensitive); `applyTypePrefix` (FR-012); `stripKnownPrefix` known-prefixes-only (FR-013); `nextSuffixName` (data-model.md §2 NumericSuffixAdapter; FR-020). Must FAIL
- [ ] T006 Test-first GREEN — implement `src/domain/file-naming.ts` functions per `contracts/naming-helpers.md`; harden `sanitizeFileName` in `src/domain/templates.ts` per research R-09 (keep the existing `tests/unit/templates.test.ts` pins green — they pin current behavior the hardening must not break; add hardening regressions for already-safe inputs per R-09 scoping); the 5 existing call sites in `src/obsidian/board-view.ts` (~:1140/:1236/:1316/:1441/:1768 — re-inventory at task time) keep working. Must PASS
- [ ] T007 Test-first RED — `tests/unit/settings.test.ts` (NEW): preset validation per data-model.md §1 + `contracts/persistence.md` — valid union members kept; unknown string / wrong type / `null` / missing → per-field default (structure `none`, naming `none`, multi-board `keep-one`); no partial writes (corrupted `data.json` → every invalid field defaults, valid fields kept) (FR-001/FR-006; research R-13). Must FAIL
- [ ] T008 [P] Test-first GREEN — `src/obsidian/settings.ts`: add `fileStructure`/`fileNaming`/`multiBoard` to `UsmSettings` + `DEFAULT_SETTINGS` (settings.ts:27 — single source of truth for the three FR-001 defaults; data-model.md §1 StructurePreset/NamingPreset/MultiBoardStrategy unions); `src/obsidian/main.ts` `loadSettings()` (main.ts:41) extends the `Object.assign({}, DEFAULT_SETTINGS, loaded)` pattern with per-field validation (`contracts/persistence.md`; R-13). Must PASS (parallel with T006 — different files)

**Checkpoint**: Foundation ready — test infra, pure naming layer, and persisted settings schema exist; user story implementation can begin. **Commit (phase 2 boundary)**: this phase's changes + all phase-2 checkoffs in one commit.

---

## Phase 3: User Story 1 - Organize note files into a clean structure (Priority: P1) 🎯 MVP

**Goal**: The **Board files** settings section (three preset dropdowns, gate warning, no-boards hint) plus **Reorganize files** end-to-end: every note linked from any board's body moves into the board's folder per the structure preset; board files are never touched; links keep working; collisions/skips are handled safely; a per-file report opens at the end.

**Independent Test** (spec.md US1): Build a test vault with one board and one note of every type plus one note without a type; set **By note type** and run **Reorganize files**; verify folder placement per type, zero broken-link cards on the board, the board file itself unchanged, and a per-file report.

- [ ] T009 [US1] Test-first RED — `tests/unit/file-organization.test.ts` (NEW): planner structure branch — `VaultSnapshot`/`NoteRecord`/`BoardRecord` inputs (data-model.md §2); type resolution 1:1 from `usm-object`, case-insensitive after trimming, typo→Undefined (FR-009, D9); targets None/Flat/By-note-type (FR-008); reorganize NEVER emits rename items — basenames preserved even when a naming preset is set (FR-010; planner rule 4; US1 scenario 9); board exclusion + vault-root board + `usm-board: true` detection ci/trimmed, never by extension (FR-002); deterministic order — sorted by vault path ci+NFC, ties by title (FR-020; research R-08); collision detection incl. inside the planned batch and case-only (data-model.md §2 CollisionInfo; FR-020); `needsSlotFills` always empty for reorganize (`contracts/file-organization-planner.md` rule 5; assumption A-2 scope); embeds/attachments not linked from boards pinned out (Edge Cases:150). Must FAIL
- [ ] T010 [US1] Test-first GREEN — `src/domain/file-organization.ts` (NEW): `planAction()` reorganize branch + `PlanInput`/`PlanResult`/`PlanItem` per `contracts/file-organization-planner.md` + data-model.md §2 PlanItem + §3 RunPlan; ZERO Obsidian imports (Constitution III.10/VII.2; `src/domain/board-file.ts` `parseBoardLinks` reused for body links). Must PASS
- [ ] T011 [US1] Test-first RED — `tests/unit/settings-board-files.test.ts` (NEW, jsdom): `contracts/settings-section-ui.md` — gate off/unreadable → single section-level warning with the official path (Settings → Files and links) + every control disabled (FR-003; research R-01 fail-closed); zero boards → no-boards hint FIRST, gate warning second (FR-005; spec Edge Cases:149; pre-spec §4.1 `settings.no-boards`); gate change while the section is open → controls/warning update without manual reopen (FR-003; R-02); poll lifecycle — `display()`→`hide()`→`display()` leaves exactly one live interval (contract A-7; Constitution III.1); dropdown↔field binding + persistence (FR-001/FR-006); run in progress → controls disabled, second invocation ignored (FR-007); §4.1 verbatim copy strings via `t()` (`src/ui/en.ts`:71; research R-10). Must FAIL
- [ ] T012 [US1] Test-first GREEN — `src/ui/settings-board-files.ts` (NEW) + `src/ui/en.ts` strings + `src/obsidian/settings.ts` `display()` wiring + `src/obsidian/main.ts` minimal accessors: render the section per `contracts/settings-section-ui.md` — three preset dropdowns bound to `BoardFileSettings` (data-model.md §1), **Reorganize files** + **Apply prefixes** buttons (Reorganize wired via T017; Apply prefixes rendered, handler wired in US2 T025), gate read via narrow structural cast, fail-closed to off (R-01), gate poll lifecycle bound to `PluginSettingTab.hide()` (obsidian.d.ts:5739; R-02). Must PASS
- [ ] T013 [US1] Test-first RED — `tests/integration/organize-run.test.ts` (NEW): executor core on the mock vault — moves per preset (FR-008); Reorganize with a naming preset set leaves every file name unchanged (FR-010); board files never moved/renamed/copied/deleted + detection variants (FR-002); gate re-read before every single file op + gate change mid-run aborts (FR-004; R-01); case-insensitive folder merge + empty type folders never deleted (FR-009; R-04); anti-delete spy — never `vault.delete`/`fileManager.trashFile` (FR-021/SC-007; pre-spec §7.9 v2.9); note bodies byte-identical except FR-014 slot fill / FR-018 re-point (FR-028; US1 scenario 11); post-run board re-render debounced, bounded, no event loop (FR-011; R-07; existing `src/domain/debounce.ts`). Must FAIL
- [ ] T014 [US1] Test-first GREEN — `src/obsidian/board-file-organizer.ts` (NEW): snapshot build via `app.metadataCache` + `parseBoardLinks` (`src/domain/board-file.ts`:86); moves via `app.fileManager.renameFile` (R-03); folders via `vault.createFolder` with ci merge (R-04); gate re-read per op (R-01); TOCTOU re-checks producing `SkipReason` entries — closed enum ×3: target occupied / source vanished / folder collision (data-model.md §2 SkipReason; FR-022); `RunOutcome` + report emission (`contracts/vault-executor.md`); re-render trigger via `src/domain/debounce.ts` (R-07). Must PASS
- [ ] T015 [US1] Test-first RED — `tests/unit/dialogs.test.ts` (EXTEND): `contracts/dialogs-and-notices.md` + research R-11 — collision dialog: affected-file count + list + one numbering example (`Note` → `Note 2`), **Cancel** LEFT / **Continue** RIGHT primary (FR-020); skipped-files dialog: lists every skipped file with its reason (FR-022); run-report dialog: one line per file `old path → new path`, `(new)` markers for created/copied, per-run counters (FR-024 basic form; pre-spec §7.9 v2.9); ordering per contract A-12 — the skipped-files dialog opens only after the report is dismissed (never stacked), and 0 changes + ≥1 skip → skipped dialog only with the "Nothing to change" notice suppressed. Must FAIL
- [ ] T016 [US1] Test-first GREEN — `src/ui/dialogs.ts` (MODIFY): `CollisionDialog` / `SkippedFilesDialog` / `RunReportDialog` on the existing `ConfirmModal` pattern (dialogs.ts:35) + `src/ui/en.ts` strings (pre-spec §4.1 verbatim); resolutions: cancelled / continue / dismissed. Must PASS
- [ ] T017 [US1] Wire the safe-run flow — test-first inside: add integration tests (EXTEND `tests/integration/organize-run.test.ts`) then wire `src/obsidian/board-file-organizer.ts` + `src/ui/settings-board-files.ts` button handlers: plan → collisions non-empty → collision dialog BEFORE any write → Cancel = zero changes / Continue = numeric suffixes via `nextSuffixName` (original spelling preserved) → proceed; skipped items → skipped-files dialog at the end; 0 changes AND 0 skips → "Nothing to change" notice (FR-023); ≥1 skips → skipped-files dialog only, notice suppressed (dialogs contract A-12); completed run → report dialog (FR-024 basic); the **Reorganize files** handler is wired here and the flow is action-agnostic — the **Apply prefixes** handler joins the same flow in T025 (its planner branch does not exist until then); controls disabled + second click ignored during a run (FR-007)
- [ ] T018 [US1] Checkpoint — automated US1 Independent Test (spec.md US1, all 11 acceptance scenarios): by-type vault → type folders, untyped → `Undefined/`, zero broken-link cards, board file byte-unchanged, per-file report; `npm test` + `npm run lint` green; commit (phase 3 boundary)

---

## Phase 4: User Story 3 - Decide before anything is renamed into a duplicate (Priority: P1)

**Goal**: Pin the US3 acceptance guarantees over the US1-built collision machinery: in-plan + case-insensitive collisions, native dialog ordering, Cancel = byte-identical vault, Continue = unique suffixes, execution-time skips ×3 with dialog, idempotent re-runs.

**Independent Test** (spec.md US3): Prepare a vault where the planned move/rename would create duplicates (including a collision created inside the plan itself and one differing only by letter case); run the action; verify the dialog appears with count and list before any write, that Cancel leaves the vault byte-identical, and that Continue produces uniquely named files.

**Note (pinning tests)**: T019–T022 pin guarantees over machinery already built in US1 — red-first where the guarantee is unmet; fix planner/executor/dialogs ONLY if a pinning test goes red (T019 pattern). No separate GREEN task exists because the implementation already landed in US1.

- [ ] T019 [US3] Test-first — EXTEND `tests/unit/file-organization.test.ts`: in-plan collisions (two files → same target name), case-only duplicate detection preserving the original spelling, determinism — two runs over the same vault state produce identical plans, identical numeric-suffix assignment, identical report row order (FR-020; data-model.md §2 CollisionInfo/NumericSuffixAdapter; research R-08; US3 IT). Fix the planner only if red
- [ ] T020 [US3] Test-first — EXTEND `tests/unit/dialogs.test.ts` + `tests/integration/organize-run.test.ts`: Cancel left / Continue right (primary) ordering; Cancel → vault byte-identical (zero writes); Continue → ` 2`/` 3` suffixes applied, run completes with its report (FR-020; US3 scenarios 1–3)
- [ ] T021 [US3] Test-first — EXTEND `tests/integration/organize-run.test.ts`: execution-time skips — target occupied (different file grabbed after pre-flight), source vanished (incl. a board link pointing at a non-existent file — same fact), folder collision (existing FILE at the folder path; ci-named existing folder reused/merged, never duplicated or suffixed); skipped-files dialog lists every skipped file with its reason; counters count files, not links (FR-022; data-model.md §2 SkipReason; US3 scenarios 4–5)
- [ ] T022 [US3] Test-first — EXTEND `tests/integration/organize-run.test.ts`: idempotency — re-running **Reorganize files** on an already-organized vault changes nothing and shows "Nothing to change" (FR-023; also covers US1 scenario 2). Apply-prefixes idempotency is pinned in T026 — the apply-prefixes planner branch lands in T025 (phase 5), after this phase
- [ ] T023 [US3] Checkpoint — automated US3 Independent Test; commit (phase 4 boundary)

---

## Phase 5: User Story 2 - Give file names a type prefix (Priority: P1)

**Goal**: **Apply prefixes** renames note files per the naming preset (None/Letter/Full); Undefined notes keep their names; switching presets replaces any known prefix with the new one; card display titles never change (slot fill first when needed).

**Independent Test** (spec.md US2): Create notes of every type without title slots, run **Apply prefixes** with each preset, and verify file names, that Undefined notes keep their names, that every card's display title is unchanged, and that a second run changes nothing.

- [ ] T024 [US2] Test-first RED — EXTEND `tests/unit/file-organization.test.ts`: apply-prefixes branch — letter/full prefix map (FR-012); strip ANY known prefix (letter or full form, ` - ` separator) then apply the note's OWN type prefix, incl. cross-type `E - X` → `Story - X` (FR-013; data-model.md §2 PrefixTransformation); a name with ` - ` matching no known prefix is never stripped (US2 scenario 3); Undefined keeps its name (FR-012); slot-fill decision (FR-014; data-model.md §2 SlotFillDecision: canonical slot — `title` for hierarchy, `story` for stories with `title` fallback — empty AND no alias → write the note's current resolved display title, i.e. the pre-rename file name; plugin-created notes keep their existing slot — US2 scenario 4; `needsSlotFills` non-empty here, always empty for reorganize — A-2); collisions reuse the pre-flight flow (FR-015). Must FAIL
- [ ] T025 [US2] Test-first GREEN — `src/domain/file-organization.ts`: apply-prefixes branch per `contracts/file-organization-planner.md`; wire the **Apply prefixes** button handler (replacing the T012 stub) in `src/ui/settings-board-files.ts` → same safe-run flow (T017) with the slot-fill step before each rename via `vault.process` (FR-028; research R-06). Must PASS
- [ ] T026 [US2] Test-first — EXTEND `tests/integration/organize-run.test.ts`: prefix run renames files via `renameFile` (R-03); every card's display title unchanged after the run (US2 IT); the `story`/`title` slot holds the pre-rename display title (US2 scenario 2); second run changes nothing (FR-023); preset switch replaces the known prefix (US2 scenarios 1–2). Red first, then green
- [ ] T027 [US2] Checkpoint — automated US2 Independent Test; commit (phase 5 boundary)

---

## Phase 6: User Story 4 - Control what happens to notes shared between boards (Priority: P2)

**Goal**: The **Notes on multiple boards** setting decides the fate of notes linked from two or more boards in different folders: Leave in place / Keep one copy (default; owner rule) / Copy to each board (owner keeps the original; every other board gets its own copy with only its own list links re-pointed; aliases and anchors survive).

**Independent Test** (spec.md US4): With **File structure = By note type**, build two boards in different folders linking the same note; run the action under each of the three strategies; verify placement (move into the owner board's type folder vs. copies in each non-owner board's folder), that only the non-owner board's list link is re-pointed (alias and anchor preserved), that owner-board and other-note links still resolve to the original, and that a second run creates no duplicate copies.

- [ ] T028 [US4] Test-first RED — EXTEND `tests/unit/file-organization.test.ts`: owner rule (FR-016; data-model.md §2 OwnerBoardResolution — among the boards linking to the note: the one whose folder already contains it, otherwise the alphabetically first such board, key = board file name ci, ties by path); Leave-in-place untouched; Keep-one consolidation is a no-op under structure None (Edge Cases:137); copy naming (FR-017; data-model.md §2 CopyNameBuilder: `<original name> (<board file name>)`, qualified `<parent folder name> - <board file name>` for boards with identical file names — US4 scenario 3, further collisions → numeric adapter; copies follow the naming presets — Edge Cases:139); boards in the SAME folder are not a multi-board case (Edge Cases:132); copy strategy under structure None → copies in each non-owner board's folder ROOT (US4 scenario 4). Must FAIL
- [ ] T029 [US4] Test-first GREEN — `src/domain/file-organization.ts`: multi-board branch for BOTH actions per `contracts/file-organization-planner.md` (structure preset applies within the owner/non-owner board's folder for every strategy — FR-016). Must PASS
- [ ] T030 [US4] Test-first RED — EXTEND `tests/integration/organize-run.test.ts` (named link-rewrite suite, pre-spec §7.9 v2.6): copy creation (research R-05); re-point ONLY the non-owner board's list-item link matches — existing aliases and heading/block anchors preserved, every occurrence rewritten, list markers and the raw bytes of untouched lines preserved (FR-018; R-06 via `src/domain/board-file.ts` parse/serialize); links in the owner board and in any other note still resolve to the original (US4 scenario 2); copies survive strategy switch and app restart — the plugin has NO cleanup/delete/merge path (FR-019; US4 scenarios 5–6); a second run creates no duplicate copies (US4 IT). Must FAIL
- [ ] T031 [US4] Test-first GREEN — `src/obsidian/board-file-organizer.ts`: copy branch — `vault.create` + body re-point via `vault.process` (R-05/R-06; `contracts/vault-executor.md`; Constitution II.7). Must PASS
- [ ] T032 [US4] Settings helper text — copy-drift + lifecycle disclosure under the multi-board dropdown (FR-019; research R-10): `src/ui/en.ts` strings + `src/ui/settings-board-files.ts`; test-first inside `tests/unit/settings-board-files.test.ts`
- [ ] T033 [US4] Checkpoint — automated US4 Independent Test (two boards, different folders, all three strategies); commit (phase 6 boundary)

---

## Phase 7: User Story 5 - Finish an interrupted run safely (Priority: P2)

**Goal**: Every run ends with a report (including interrupted runs — then only that run's changes); interruption stops at the first error/gate change with a notice + persistent session indicator; "Run it again" is a fresh, stateless invocation that completes the work without duplicates.

**Independent Test** (spec.md US5): Inject a failure mid-run (delete a planned source file, or flip the link-updating setting); verify the run stops, the notice and indicator appear, and the partially-organized vault is consistent — every file from the plan exists at exactly one path (no loss, no duplication), no board card is broken for any file that exists, and every completed move has its links updated (gate on); run the action again; verify the remainder completes with no duplicate files, no double suffixes, and a fresh report covering only the new run's changes.

- [ ] T034 [US5] Test-first RED — EXTEND `tests/integration/organize-run.test.ts` + `tests/unit/dialogs.test.ts`: report opens at the end of EVERY run including interrupted — then listing only that run's changes (FR-024; data-model.md §3 ReportLine); counters count only the current run and never accumulate; `(new)` markers for created/copied files; interruption notice names the action + number of files changed; gate-off interruption notice asks the user to re-enable the setting first and controls stay blocked until it returns (FR-025; US5 scenario 3); persistent section-level indicator until a successful re-run, gone after restart (session state; US5 scenarios 5, 7) — failure injection via the T003 seam. Must FAIL
- [ ] T035 [US5] Test-first GREEN — `src/obsidian/board-file-organizer.ts`: run lifecycle — stop at first error / gate change, `interrupted` status, report emission incl. the skipped list, `RunSessionState` in-memory tier-3 adapter-owned state (data-model.md §3 RunSessionState + Run lifecycle transitions; Constitution VI.5/VII.5); indicator wiring in `src/ui/settings-board-files.ts`. Must PASS
- [ ] T036 [US5] Test-first RED — EXTEND `tests/integration/organize-run.test.ts`: stateless resume (FR-026; pre-spec D15 Model A) — re-run recomputes the plan from the vault's CURRENT state: a file already at its target is a no-op (US5 scenario 1); a copy at its expected path is reused and the board's link rewrite is a no-op if the link already points at the copy (US5 scenario 2); a DIFFERENT file at a target path triggers the collision dialog; a vanished source is skipped with a reason (Edge Cases:134); a preset changed between the interruption and the re-run takes effect — no memory of the old plan (US5 scenario 4); the report covers only the new run's changes (US5 scenarios 1, 6). Must FAIL
- [ ] T037 [US5] Test-first GREEN — `src/obsidian/board-file-organizer.ts`: resume = a fresh `planAction` call on the current snapshot; the executor keeps NO plan memory between runs (stateless — `contracts/file-organization-planner.md` rule 9 + pre-spec D15 Model A; FR-026). Must PASS
- [ ] T038 [US5] Checkpoint — automated US5 Independent Test (mid-run failure injection → consistency invariants + successful re-run); commit (phase 7 boundary)

---

## Phase 8: User Story 6 - Rename a card title and keep file and card in sync (Priority: P2)

**Goal**: Inline/context-menu rename becomes a gate-aware file operation (rename + place per the full organization settings + title slot + confirmation notice; collision → numeric suffix; gate off → frontmatter-only + hint; empty → no-op at both entry points), and notes created from a board land per the active structure preset.

**Independent Test** (spec.md US6): With the gate on, rename a card inline and via the context menu; verify the file lands in the type folder with the configured prefix, the card shows the typed title, and the confirmation notice appears; repeat with the gate off (frontmatter-only + hint); verify the suffix notice on collision and the no-op on empty input.

- [ ] T039 [US6] Test-first RED — EXTEND `tests/integration/inline-rename.test.ts` (EXISTS today and pins the 003 frontmatter-only rename — re-pin per `contracts/amendments-003.md` + `contracts/inline-rename-and-creation.md`): gate-on inline + context-menu rename → file renamed AND placed per the full organization settings (target folder + prefix — US6 scenario 1; FR-027), title slot receives the typed title, confirmation notice names the new file; collision → numeric suffix + notice (US6 scenario 3); gate-off → frontmatter-only update + hint notice explaining how to enable (US6 scenario 2); empty title → no-op at BOTH entry points, no write no notice (US6 scenario 4); note linked from two boards → rename targets the FR-016 owner folder with the structure preset applied, the multi-board strategy creates no copies (US6 scenario 5); typed title with forbidden chars (e.g. `Fix login #bug`) → file name sanitized per FR-029 while the title slot receives the title exactly as typed (US6 scenario 6). Must FAIL
- [ ] T040 [US6] Test-first GREEN — `src/obsidian/board-view.ts`: BOTH `renameTitle` call sites (inline onCommit ~:1179, context menu ~:1532 — re-inventory at task time; `renameTitle` itself lives in `src/obsidian/board-file-writer.ts`:94) route through `renameCardTitle(deps, file, typedTitle)` per `contracts/vault-executor.md` + `contracts/inline-rename-and-creation.md` (FR-027; research R-14); slot-fill helper reused from `src/obsidian/board-file-writer.ts`; empty-title no-op at both entry points. Must PASS (ripple: `tests/integration/formatting-single-owner.test.ts` if a signature moves)
- [ ] T041 [US6] Test-first RED — EXTEND `tests/unit/board-file-writer.test.ts`: `createNote` placement per the structure preset (FR-030; research R-15; pre-spec D10 — Flat → board folder; By note type → type folder; None → board folder = the existing 003 default); notes created OUTSIDE a board remain governed by Obsidian's own new-file settings, unchanged. Must FAIL
- [ ] T042 [US6] Test-first GREEN — `src/obsidian/board-file-writer.ts` `createNote` (board-file-writer.ts:74) placement + the 5 `createNote` call sites in `src/obsidian/board-view.ts` per `contracts/inline-rename-and-creation.md` §B — incl. the DIRECT call in the duplicate flow (~:1796), not only the 3 `createUniqueNote` ad-handlers (~:1236/:1316/:1441 — re-inventory at task time); EXTEND `tests/integration/formatting-single-owner.test.ts` + `tests/integration/duplicate-flow.test.ts` for the createNote-signature ripple (plan.md test tree). Must PASS
- [ ] T043 [US6] Checkpoint — automated US6 Independent Test (gate on: inline + menu rename → type folder + prefix, card shows the typed title, notice; gate off: frontmatter + hint; collision suffix notice; empty no-op); commit (phase 8 boundary)

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Doc amendments, manual-validation wiring, E2E execution, user-facing docs (README/CHANGELOG), final verification (quickstart Done criteria)

- [ ] T044 Apply `contracts/amendments-003.md` to the 003 documents — `specs/003-board-editing/contracts/hierarchy-note-format.md`:29 file-name clause + every other amendment listed in the contract (owner-approved in pre-spec §9); add 006 cross-references in `specs/003-board-editing/spec.md` (quickstart Done criteria)
- [ ] T045 Code-comment + doc fixes per pre-spec — §7.8: update code comments that pin 003 behavior to describe the 006 behavior, per the exhaustive list in `contracts/amendments-003.md` doc-tasks 3–4 (`src/obsidian/board-view.ts` rename flow, `src/obsidian/board-file-writer.ts` createNote/renameTitle docs, `src/domain/templates.ts`:12–13, `src/domain/types.ts`:4–6 — re-inventory line numbers at task time); §7.16: fix the dead skill path in `AGENTS.md`
- [ ] T046 Create `specs/006-board-file-management/checklists/manual-validation.md` wiring quickstart scenarios 1–9 per the manual-test convention (`specs/002-e2e-test-env/contracts/task-convention.md`): reference the `usm-e2e` skill BY NAME, name the checklist file + scenario per task, mark each scenario's mode (`automatable` / `subjective` / `live interaction`), target `test-vault/` ONLY (never the private vault or the `deploy` path). Generate the scenario-8 (~200-note scale fixture) and scenario-9 (slot-cascade guard) fixtures per quickstart.md — ADD new files only; do NOT modify existing uncommitted `test-vault/` changes
- [ ] T047 Execute the automatable manual scenarios via the `usm-e2e` skill on `test-vault/` (quickstart scenarios 1–9, automatable subset): record results in `specs/006-board-file-management/checklists/manual-validation.md`; scenario 9 (slot-cascade guard, SC-004) — if assertions 1–2 fail, activate the PRE-APPROVED fallback (pre-spec §7.5; no new decision round) as a dedicated test-first sub-flow per Constitution III.9: (1) RED — extend `tests/integration/organize-run.test.ts`: deterministic idempotent slot-rewrite pass, exact-match `[[oldBase]]` → `[[newBase]]` in slot fields incl. synonym keys, scoped to organization actions, second pass is a no-op; (2) GREEN — implement the pass in `src/obsidian/board-file-organizer.ts` reusing the `vault.process` non-destructive write (R-06); (3) re-run scenario 9 until assertions 1–2 pass. Then queue the subjective / live-interaction scenarios for the user with exact steps
- [ ] T048 Update user-facing documentation (Constitution III.7 documentation-on-functional-changes + Additional-req documentation-quality): `README.md` — add a **Board files** subsection under **Usage** (Reorganize files / Apply prefixes, the three file-structure presets, type prefixes, the Notes-on-multiple-boards strategies, and the link-updating gate warning) and add **File structure** / **File naming** / **Notes on multiple boards** rows to the **Settings** table (today only **Debug mode**); `CHANGELOG.md` — an `[Unreleased] / Added` entry for board file management. Copy per pre-spec §4.1 (sentence case; official path **Settings → Files and links**). Docs only — no code changes
- [ ] T049 Final verification + Done criteria (quickstart.md): `npm run build` produces `main.js` without warnings; `npm run lint` + `npm test` fully green; `manifest.json` untouched (no version bump in feature work); every FR-001–FR-030 has ≥1 automated test or an E2E scenario; all 8 SCs validated (SC-007/SC-008 via scenario 8, SC-004 via scenario 9); README/CHANGELOG updated (T048); constitution re-check per plan.md. Commit (phase 9 boundary — final)

**Checkpoint**: Feature complete — all phases committed, manual-validation checklist wired, done criteria met

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (T001)** → before everything (green baseline)
- **Foundational (T002–T008)** → BLOCKS all user story phases (test infra + naming layer + settings schema)
- **US1 (T009–T018)** → blocks US3, US2, US4, US5, US6 (planner + executor + dialogs + section are the shared machinery)
- **US3 (T019–T023)** → before US2 (FR-015: prefix collisions route through the US3-pinned pre-flight flow)
- **US2 (T024–T027)** → before US4 (copies follow the naming presets — Edge Cases:139)
- **US4 (T028–T033)** → before US5 (resume reuses copies — US5 scenario 2)
- **US5 (T034–T038)** → before US6 only for the report/indicator patterns US6 consumes; US6 mainly depends on US1+US2
- **US6 (T039–T043)** → before Polish (amendments-003 doc edits describe the shipped behavior)
- **Polish (T044–T049)** → last

### Commit protocol (one commit per tasks.md phase)

Per AGENTS.md ("Commit per phase ... the phase's tasks.md checkoffs in a single commit"), each change-introducing tasks.md phase lands as ONE commit carrying its checkoffs. This protocol supersedes the coarser bundling in quickstart.md's earlier "Phase commits" list — that section is synced to it.

| Commit | Phase | Tasks | Content |
|--------|-------|-------|---------|
| 1 | Phase 2 Foundational | T002–T008 | test infra + naming layer + settings schema/validation (TDD) — no UI |
| 2 | Phase 3 US1 | T009–T018 | planner + executor + settings section + gate + dialogs — first user-visible increment |
| 3 | Phase 4 US3 | T019–T023 | collision/skip guarantees pinned over the US1 machinery |
| 4 | Phase 5 US2 | T024–T027 | type prefixes + slot-fill |
| 5 | Phase 6 US4 | T028–T033 | multi-board strategies + copy/link re-point |
| 6 | Phase 7 US5 | T034–T038 | run reports + interruption/resume |
| 7 | Phase 8 US6 | T039–T043 | inline rename + creation location |
| 8 | Phase 9 Polish | T044–T049 | amendments-003, manual-validation.md, E2E, README/CHANGELOG, final verification |

Phase 1 (Setup, T001) is baseline verification only — no changes, no commit.

Each commit: `npm run lint && npm test` green before committing; the phase's tasks.md checkoffs go in the SAME commit (usm-task-protocol — Logical Atomicity Protocol, applied from the implement phase via the `before_implement` hook in `.specify/extensions.yml`).

### Within a phase

- Test-first pairs: every RED task precedes its GREEN task (same module — sequential)
- Parallel chains inside US1: planner (T009→T010) ∥ settings UI (T011→T012) ∥ executor (T013→T014) ∥ dialogs (T015→T016); T017 wires them (needs all four). EXCEPTION: T012 and T016 both edit `src/ui/en.ts` — serialize the dictionary edits (settings-UI strings before dialog strings, or merge into one edit); the rest of the chains touch different files

### Parallel opportunities

- Foundational: T002 ∥ T003 ∥ T004 first, then T005→T006 ∥ T007→T008 — T004 creates `src/domain/file-naming.ts`, which T005's RED imports and T006 implements in, so serialize on that file (T004 before the T005→T006 chain); T007→T008 (settings) is independent of it
- US3: T019 touches `tests/unit/file-organization.test.ts`; T020–T022 all extend `tests/integration/organize-run.test.ts` — serialize on that file (T020 also touches `tests/unit/dialogs.test.ts`)
- US4: planner chain (T028→T029) ∥ executor copy chain (T030→T031) after the planner lands
- US6: inline-rename chain (T039→T040) ∥ creation chain (T041→T042); EXCEPTION: T040 and T042 both edit `src/obsidian/board-view.ts` (renameTitle vs createNote call sites) — serialize the board-view.ts edits (T040 before T042), as with the `en.ts` exception in US1

---

## Notes

- [P] tasks = different files, no dependencies on incomplete tasks
- [US#] labels map tasks to spec.md user stories for traceability (Setup / Foundational / Polish tasks carry no story label)
- Each user story is independently completable and testable — stop at any checkpoint and validate
- Domain/executor/settings/dialog logic is written test-FIRST and the RED test must FAIL before the GREEN implementation (Constitution III.9)
- **Immediate checkoff**: mark a task `[X]` in this file the moment it is implemented AND verified — never batch checkoffs (Logical Atomicity Protocol, Constitution; `.specify/extensions.yml` `before_implement` hook `usm.task-protocol`); commit per phase boundary (table above), with the phase's checkoffs in the same commit
- Never touch uncommitted `test-vault/` changes; fixture work ADDS new files only (T046)
- Call-site line numbers (`board-view.ts`, `board-file-writer.ts`, `main.ts`, `settings.ts`, `en.ts`) were inventoried at plan time — re-inventory at task time before editing
- A-# labels (`review A-8`, `assumption A-2`, `contract A-7/A-12`, etc.) are identifiers from the plan-phase review record, which lives outside this package; each is restated inline at its use site, so no external lookup is needed to execute. Distinguish `review A-#` (review findings) from `contract A-#` (labels inside `contracts/`)
- Avoid: vague tasks, same-file conflicts, cross-story dependencies that break independence

---

## Appendix: data-model.md field citations

Every constrained entity is cited by at least one implementing task:

- §1 StructurePreset / NamingPreset / MultiBoardStrategy (unions + defaults) — T007, T008, T011, T012, T028
- §1 BoardFileSettings — T012, T032
- §2 NoteType + TypeTable — T004, T005, T006, T009, T024
- §2 NoteRecord — T009, T010, T013
- §2 BoardRecord — T009, T010, T013, T028
- §2 OwnerBoardResolution — T028, T029, T039
- §2 VaultSnapshot — T009, T010, T013, T014, T036
- §2 PlanItem (discriminated union) — T010, T024, T029
- §2 SkipReason (closed enum — exactly three) — T013, T014, T021
- §2 CollisionInfo — T009, T010, T015, T017, T019
- §2 NumericSuffixAdapter — T005, T006, T017, T020, T028
- §2 SanitizedNameRules — T005, T006, T039
- §2 PrefixTransformation — T005, T006, T024
- §2 SlotFillDecision — T024, T025 (T040 pins the EXCLUSION: inline rename writes the slot unconditionally via its own path — review A-1 — and does NOT consume SlotFillDecision)
- §2 CopyNameBuilder — T028, T029
- §3 RunPlan — T010, T014, T037
- §3 ReportLine — T015, T034
- §3 RunSessionState — T034, T035
- §3 Run lifecycle (state transitions) — T035, T037

## Appendix: research.md decision register → tasks

- R-01 gate read (narrow structural cast, fail-closed off) — T011, T012, T013, T014
- R-02 gate observation while open (poll bound to `PluginSettingTab.hide()`) — T011, T012
- R-03 rename/move API (`renameFile`) — T014, T026
- R-04 folder creation + ci merge — T013, T014
- R-05 copy mechanics — T030, T031
- R-06 non-destructive content writes (`vault.process`) — T025, T030, T031
- R-07 board re-render after a run — T013, T014
- R-08 planner determinism — T009, T019
- R-09 sanitizer hardening — T006
- R-10 settings UI placement + i18n — T011, T012, T032
- R-11 dialogs (collision / skipped / report) — T015, T016
- R-12 test strategy (TDD + mock canonical list) — T002, T003, T037
- R-13 settings persistence + validation — T007, T008
- R-14 inline-rename upgrade — T039, T040
- R-15 note creation location — T041, T042

## Appendix: contracts → tasks

- `contracts/file-organization-planner.md` — T009, T010, T024, T025, T029, T037 (rule 9: no plan memory)
- `contracts/naming-helpers.md` — T005, T006
- `contracts/vault-executor.md` — T014, T031, T040
- `contracts/settings-section-ui.md` — T011, T012
- `contracts/dialogs-and-notices.md` — T015, T016, T017 (A-12 ordering/suppression)
- `contracts/inline-rename-and-creation.md` — T039, T040, T042 (§B: 5 createNote call sites)
- `contracts/persistence.md` — T007, T008
- `contracts/amendments-003.md` — T039, T044, T045