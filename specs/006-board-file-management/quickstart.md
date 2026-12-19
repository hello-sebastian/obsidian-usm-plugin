# Quickstart: Validating Board File Management

**Feature**: `006-board-file-management` | **Audience**: implementer + reviewer + QA

This quickstart tells you how to build, test, and manually verify the feature end-to-end. Follow the phase commits; the test commands below must pass at every phase.

## Prerequisites

```bash
npm install          # deps already present in repo
npm run build        # esbuild bundle → main.js
npm run lint         # eslint clean
```

## Test pyramid (run at every phase)

```bash
npm test                          # full suite — must stay green
npm run test:unit                 # pure domain: planner, naming, settings validation
npm run test:integration          # mock-vault: executor, inline rename, creation
npm run test:perf                 # existing perf suite untouched
```

New test files per plan.md Project Structure: `tests/unit/file-organization.test.ts`, `tests/unit/file-naming.test.ts`, `tests/unit/settings.test.ts`, `tests/unit/settings-board-files.test.ts`, `tests/integration/organize-run.test.ts`. Modified (exist today): `tests/integration/inline-rename.test.ts` (pins 003 FR-033 frontmatter-only rename — ripple for the gate-on renameFile path, §7.8 QA MINOR 13), `tests/unit/board-file-writer.test.ts` (creation location, FR-030), `tests/integration/formatting-single-owner.test.ts` (createNote-signature ripple), `tests/unit/dialogs.test.ts` (006 dialogs), `tests/unit/templates.test.ts` (sanitizer hardening). Test infrastructure: `tests/helpers/obsidian-stub.ts` EXTEND (§7.9: Notice, Setting/PluginSettingTab/DropdownComponent, registerEvent ref-tracking, persistence seam — without it, settings/UI tests fail at import) and `tests/helpers/mock-board-vault.ts` EXTEND (canonical list in plan.md/R-12: gate mock read fresh per call, renameFile link-update mock, createFolder-throws, event emission, folder-aware getFirstLinkpathDest, failure-injection + persistence seams).

## Manual verification (test-vault, `usm-e2e` skill)

Work on the committed `test-vault/` only — never the private vault or the `deploy/` path (AGENTS.md). Per the manual-test convention (specs/002-e2e-test-env/contracts/task-convention.md:11–23), each scenario carries a mode marker (automatable / subjective / live interaction) and is wired into `specs/006-board-file-management/checklists/manual-validation.md` (created in T046, phase 9) referencing the `usm-e2e` skill by name.

### Scenario 1 — Structure organization, gate on

**Mode**: automatable.

1. Open the test vault in Obsidian with the built plugin; enable **Settings → Community plugins → User Story Map** if not enabled.
2. Settings → User Story Map → **Board files**: confirm defaults (File structure = None, File names = None, Notes on multiple boards = Keep one copy) and NO gate warning (gate should be on in the test profile).
3. Set **File structure → By note type**, click **Reorganize files**.
4. Verify: files land in `Release/`, `Activity/`, `Task/`, `Epic/`, `Story/` under the board's folder; `Undefined/` for untyped notes; no type folder deleted; collision dialog appeared first (Cancel = zero changes) with count + list + `Note → Note 2` example.
5. Verify the report dialog: one line per file, `old → new`, planner order.

### Scenario 2 — Naming action, gate on

**Mode**: automatable.

1. Same vault; set **File names → Full prefix**, click **Apply prefixes**.
2. Verify: full-type-name prefixes per the type table (`Story - <title>`, `Task - <title>`, `Epic - <title>`, `Activity - <title>`, `Release - <title>`); cross-type replacement works (`E - X` story → `Story - X`); names containing unknown ` - ` untouched; Undefined keeps name.
3. Verify board cards still render (re-render happened — no stale board).

### Scenario 3 — Copy strategy + re-point

**Mode**: automatable.

1. Find (or create) a note linked from two boards in different folders.
2. Set **Notes on multiple boards → Copy to each board (experimental)**, run **Reorganize files**.
3. Verify: original per owner rule (owner folder wins, else alphabetically first board); one copy per non-owner board named `<name> (<board>)` or `<folder> - <board>` on identical basenames; the copy in the non-owner board body is re-pointed (every occurrence, aliases preserved); non-owner boards show the note's new name.
4. Verify byte-preservation: non-list lines of the board body unchanged (`git diff` or checksum on untouched lines).
5. Restart Obsidian and switch the strategy away from Copy → copies survive both (FR-019 lifecycle; no cleanup path exists this iteration).

### Scenario 4 — Gate off (fail-closed)

**Mode**: live interaction (real gate flips in Obsidian settings).

1. **Settings → Files and links → Automatically update internal links: OFF**.
2. Return to plugin settings → User Story Map: warning appears with the official path; all controls disabled; no action possible.
3. Toggle it ON while the section is open → warning clears without reopening settings (1 s poll).
4. Gate OFF again → controls re-disable. No writes happened.

### Scenario 5 — Inline rename (FR-027)

**Mode**: automatable.

1. Gate ON: rename a card inline (double-click a card, type a title).
2. Verify: file renamed/moved per preset (e.g. `Task/Task - Fix login.md` under By note type + Full prefix); collision → suffix + notice; confirmation notice names the new file; links updated (card still renders, board links intact).
3. Rename with an EMPTY title → no-op, no file change, no notice.
4. Gate OFF: rename a card → frontmatter title updates (003 cascade), file name unchanged, hint notice explains how to enable.
5. Shared note (linked from two boards) → lands in the owner board's folder; NO copies created by a single rename.

### Scenario 6 — Interruption + resume

**Mode**: live interaction (mid-run gate flip).

1. Gate ON, start **Reorganize files**, then mid-run flip **Automatically update internal links** OFF.
2. Verify: run stops immediately (≤ 1 file operation after the flip); notice names the action + files changed; interrupted indicator in the section.
3. Re-enable the gate; click **Run it again** → fresh plan from current state; copies from the first run are reused, not duplicated; second run completes with its own report.
4. Restart Obsidian → indicator gone (session state).

### Scenario 7 — Slot fill + creation (FR-014, FR-030)

**Mode**: automatable.

1. Create a note externally (outside the plugin) that is TYPED but has NO title slot and no alias — e.g. `My idea.md` with frontmatter `usm-object: story` only; link it from a board body manually. (An untyped note resolves to Undefined and never fills — the fixture must be typed.)
2. Set **File names → Full prefix**, click **Apply prefixes** → the `story` (or `title`) slot gets the pre-rename display title before the rename. FR-014 scopes the fill to the naming action (a rename keeps the display title stable); **Reorganize never fills** — structure never renames (FR-010) and FR-028 does not authorize slot writes outside the rename-scoped fill.
3. Create a note from the board with structure = By note type → it lands in the type folder, slot already written.
4. Verify plugin-created notes never trigger slot fill.

### Scenario 8 — 200-file report (SC-008) + anti-delete audit (SC-007)

**Mode**: automatable.

1. Generate the ~200-linked-note fixture with a script under `e2e/` (assigned task — no fixture exists today; it must not land in committed `test-vault/` state without a scenario update), or use a documented manual generation step.
2. Run both actions; verify the report covers all files, single interaction beyond click + collision confirmation.
3. Verify NO file was deleted or overwritten anywhere: every original file exists at its old or new path; no trash entries created by the plugin. Automated counterpart: the anti-delete spy test in `organize-run.test.ts` (§7.9 v2.9).
4. §7.13 measurement: with the debug panel on (`debugMode`), record the action's scan cost (`getFiles()` + `metadataCache` per file) — the pre-spec asks for a measurement, not a threshold; mobile E2E is skipped per §7.13 (harness emulation is UI/layout only).

### Scenario 9 — Slot-cascade guard (§7.5, SC-004)

**Mode**: automatable (fixture prep + gate pin via `app.json` + documented restart/eval).

Pins the unverified Obsidian claim the whole rename design rests on: `fileManager.renameFile` with the gate ON rewrites frontmatter slots whose whole value is one link.

Fixtures (pre-spec §7.5 — real gaps verified in round #8; add during prep, restore after mutation batches):
- A board linking to `test-vault/S4.md` (today no board links to it; S4 already carries PL slot synonyms, lines 2–5).
- An alias fixture: a note referenced as `[[X|alias]]` in a board body (the writer produces this form on duplicate remap, board-file-writer.ts:262).
- Gate pinned explicitly in `test-vault/.obsidian/app.json` (today only `promptDelete: false`) with documented restart/eval.

Steps — rename X→Y via a plugin action with gate ON; assertions:
1. Canonical slot rewritten (per story-file-format.md).
2. One synonym per story-file-format.md:9–16 updated (e.g. `epik:` — synonyms live there, not in FR-012).
3. Alias case: `[[X|alias]]` reference updated, alias text preserved.
4. Board-body links updated + board renders without `isBroken` (board-parser.ts:228–247).

If assertion 1 or 2 fails: the pre-approved fallback activates (deterministic idempotent slot-rewrite pass, exact-match `[[oldBase]]` → `[[newBase]]` in slot fields incl. synonym keys, scoped to organization actions; no-op when Obsidian already updated) — no new decision round (pre-spec §7.5).

## Phase commits

Per AGENTS.md / constitution: one commit per tasks.md phase, tests included. Commit boundaries and task ranges are defined by `tasks.md` ("Commit protocol" — 8 commits, one per change-introducing phase; Phase 1 setup is verification-only and commits nothing); the list below describes each commit's content, keyed to tasks.md phase numbers:

1. **Phase 2 (foundational, T002–T008)**: test-infrastructure extensions (`obsidian-stub.ts` + `mock-board-vault.ts` per the §7.9/R-12 canonical list) + `data-model.md`-driven type tables + `file-naming.ts` + `templates.ts` hardening + settings schema/validation (TDD red→green) — no UI.
2. **Phase 3 (User Story 1, T009–T018)**: planner + executor + settings section + gate + dialogs — first user-visible increment.
3. **Phase 4 (User Story 3, T019–T023)**: collision/skip guarantees pinned over the US1 machinery.
4. **Phase 5 (User Story 2, T024–T027)**: type prefixes + slot-fill.
5. **Phase 6 (User Story 4, T028–T033)**: multi-board strategies + copy/link re-point.
6. **Phase 7 (User Story 5, T034–T038)**: run reports + interruption/resume.
7. **Phase 8 (User Story 6, T039–T043)**: inline rename + creation location.
8. **Phase 9 (polish, T044–T049)**: amendments-003 doc edits (incl. the AGENTS.md dead skill path §7.16 and code-comment updates §7.8), create `checklists/manual-validation.md` wiring scenarios 1–9 (`usm-e2e` skill), 003 spec cross-references, user-facing docs (README **Board files** section + Settings rows; CHANGELOG `[Unreleased]/Added`).

Each commit: `npm run lint && npm test` green before committing; phase's tasks.md checkoffs in the same commit (usm-task-protocol, applied from the implement phase).

## Done criteria for this feature

- All 30 FRs have at least one automated test or an E2E scenario above.
- 8 SCs validated (SC-008/SC-007 via E2E scenario 8; SC-004 via scenario 9).
- `test-vault/` scenarios 1–9 wired into `specs/006-board-file-management/checklists/manual-validation.md` (created in T046, phase 9) per the manual-test convention (specs/002-e2e-test-env/contracts/task-convention.md:11–23 — skill name, checklist+scenario, mode marker, test-vault target).
- README has a **Board files** section (+ **Settings** table rows for the new presets) and CHANGELOG has an `[Unreleased]/Added` entry for board file management (T048).
- 003 amendments applied; constitution re-check passed (plan.md).
- `npm run build` produces `main.js` without warnings; `manifest.json` untouched (no version bump in feature work — release bump is a separate step).