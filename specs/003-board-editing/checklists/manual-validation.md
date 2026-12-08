# Manual Validation Checklist — Board Editing & Interactions

**Feature**: `003-board-editing` | **Tasks**: T029, T037

Quickstart scenarios Q1–Q12 ([quickstart.md](../quickstart.md)) run against the
committed `test-vault/` fixture on the debuggable desktop instance, following
the `usm-e2e` skill (manual-assist protocol). Mobile confirmation for the split
view (Q8) and Q11 is noted for the E2E environment per T029. Outcomes are
recorded here immediately after each scenario, per
`specs/002-e2e-test-env/contracts/manual-checklist-format.md`. Evidence
screenshots are committed next to this file; the `e2e/output/` paths below are
the gitignored working copies.

## Setup (once)

- [x] `npm run e2e:setup` — build + install into the test vault (SHA-256 verified; build at commit `c625fd2`)
- [x] test-vault reset to the committed fixture (prior manual-session residue removed with the user's approval)
- [x] `npm run e2e:launch` — debuggable instance on port 9222 (second instance after the user quit their private Obsidian; `open -n` was absorbed by the single-instance lock)
- [x] `npm run e2e:verify` — baseline green (`taskColumns: 3`, 8 cards, reactivity 290 ms; first attempt failed on a startup race, re-run passed)

### Re-run (2026-12-08 — Phase 20 ghost-opacity refine, T029 final pass)

- [x] `npm run e2e:setup` — rebuilt (build `ae85f68` + the uncommitted Phase 20 refine fix; main.js sha256:4974abbe…, styles.css sha256:4cf169b6… = the 45% ghost version) and installed into the test vault
- [x] `npm run e2e:launch` — fresh instance on port 9222 after the user quit the session whose active vault had switched to their private vault; test-vault confirmed as the active vault before any operation (the private vault was never touched)
- [x] `npm run e2e:verify` — baseline green (`taskColumns: 3`, reactivity 372 ms; first attempt hit the known startup race, re-run passed)
- [x] Vault state clean: `git status test-vault/` shows only the installed plugin's `styles.css` (the refine change itself); no fixture residue from earlier runs; `e2e:verify` restores `Board.md` after its reactivity check

## Scenarios

- [x] **M1** — Add a story from the column button (Q1, US3) _(mode: automatable)_
      Evidence: `e2e/output/M1-add-story.png`; evals: new note with full cascade (`story`/`activity: [[Logowanie]]`/`task: [[Login]]`/`epic: [[Auth]]`), link inserted after the cell's last story (`- [[S4]]` → `- [[Untitled 6]]`), card renders in the Auth column, inline edit active with the field in the viewport.
      Observation: PASS. Empty-cell adds append at the body end (designed: no adjacent story to follow — `handleAddStory`); non-empty cells insert at the column position. Scroll-to-edit-field confirmed (field inside viewport after click).
- [x] **M2** — Add a hierarchy object from the hover "+" button (Q2, US3) _(mode: automatable)_
      Evidence: `e2e/output/M2-hover-add-epic.png`; evals: new epic note (`usm-object: epic`, `task: "[[Login]]"` = source's task), link inserted directly after `- [[Auth]]`, epic header order `… Auth, Untitled 7, Twin A …` (new column to the right), 3 release-section columns render, inline edit active in viewport.
      Observation: PASS — hover "+" adds a sibling in the same task/activity context; column placement follows the body link order.
- [x] **M3** — Drag & drop reorders/moves stories, epics, tasks and activities (Q3, US1) _(mode: live interaction; FR-068 leg agent-verified)_
      Evidence: `e2e/output/M3-vault-diff.txt` (board+note diffs after the user's first session); `e2e/output/M3-fr068-empty-activity.png` + eval `e2e/output/m3-fr068.mjs` (re-run); offline replay of `moveStoryInBoard` on the exact S4/S5 fixtures (all four plans preserve PL keys / replace in place).
      Observation: PASS — first session: steps 1–3 (S1 in-place reorder; S4 `task:` → `[[Login]]`; epic `Onboarding flow` First run → Login). Re-run after the fixes, user-confirmed + disk-verified: activity reorder (Logowanie chain moved before Onboarding, body order follows); S4 diagonal drag Auth/2.0 → ggg/1.0 MVP updated `epik:`+`wydanie:` keeping the PL key spellings byte-for-byte (M5 fix live); S5 dragged out of the chain → `task:`/`epic:` cleared, `release:` intact (Unassigned); new epic via "+" rendered in place (`Untitled.md`, title "ggg", `task: "[[Login]]"` inherited, link after `[[Auth]]`). FR-068 leg (agent): "+" on the Logowanie activity header → the new childless activity renders as an empty header cell (`span 1`, template `repeat(4)` → `repeat(5)` — one placeholder track), inline title editor opens focused (FR-023); cleanup via `handleMenuDelete` removed note + link cleanly. FR-007 opacity (user-confirmed, visual): the dropped source stays dimmed until the move lands. The three first-session issues (invisible empty parents, premature snap-back, S4/S5 canonicalization anomaly) are resolved or explained (the anomaly was an external writer; the re-run's PL-key preservation confirms the plugin side). Harness note: the agent's delete-after-Escape teardown sequence logged one `Uncaught` in a post-cleanup probe evaluate; disk + DOM verified clean, and the production flow cannot hit it (the editor's capture-phase outside-click commits before any menu action). Re-run note (2026-12-08, fresh instance on the Phase 20 build): live computed-style probe — the move-drag ghost renders at opacity **0.45** (the refine target; the first probe on the CSS-only change measured 0.3 because the ghost clone inherited `.usm-drag-source--ghosted` from the dimmed source and its later 0.3 rule won the cascade — fixed in `applyGhost` + regression test, T038), the source stays dimmed at 0.3, Escape cancels cleanly (ghost removed, class cleared). Evidence: `e2e/output/m3-ghost-45-fixed-eval.json`.
- [ ] **M4** — Drag & drop moves a release (Q4, US2) _(mode: live interaction)_
      Evidence: —
      Observation: pending user interaction.
- [x] **M5** — Duplicate via context menu with children confirmation (Q5, US4/US7) _(mode: automatable; the physical menu tap rides the user's live session)_
      Evidence: `e2e/output/M5-duplicate-pl-relation.png` (Auth 2 column after the duplicate); evals via the production `handleDuplicate` path: children dialog (`Duplicate empty / Duplicate with contents / Cancel`) → "Duplicate with contents" creates `Auth 2.md` (fresh title, `task: "[[Login]]"` preserved) + `Historia po polsku 2.md` (PL-key story), links inserted contiguously after `[[Auth]]`, Auth 2 column renders (3 cells).
      Observation: PASS — flow verified below the menu. Found + fixed a real bug en route: the relation-slot remap matched canonical keys only, so a copy of a note with PL synonym keys (`epik:`) kept pointing at the original (`[[Auth]]` instead of `[[Auth 2]]`) — an FR-047 violation. Fix: one synonym-aware slot lookup (`findSlotLine` over `canonicalRelationField`, FR-012) shared by the duplicate remap and the move/delete slot surgery (`setFrontmatterSlot`/`clearRelationSlot`); slots keep their own key spelling; regression tests in `duplicate-flow.test.ts` + `formatting-single-owner.test.ts` (suite 461/461). Limitation: CDP input cannot open Obsidian menus in this environment — even the native editor context menu never renders under `Input.dispatchMouseEvent` (control test) — so the right-click menu leg itself goes to the user's live session; the menu wiring is locked by `context-menu.test.ts`.
- [x] **M6** — Delete with children confirmation (Q6, US6) _(mode: automatable; the physical menu tap rides the user's live session)_
      Evidence: `e2e/output/M6-delete-keep-contents.png` (board after keep-contents); eval `e2e/output/m6-delete.mjs` via the production `handleMenuDelete` path: dialog (`Delete with contents / Delete but keep contents / Cancel`) → Cancel changes nothing (task, link, header, all four `task:` slots intact) → "Delete but keep contents" trashes `First run.md`, removes its board link, and clears only the `task:` line on all four direct children (S1, S5 with the lower-cased `[[first run]]` value, S6, Onboarding flow) — every other slot and the body survive byte-for-byte; board renders (10 cards, children in Unassigned).
      Observation: PASS. Q6 names the "Sign up" task, but the committed fixture's task with children is `First run` — same shape, same expectations. The "Delete with contents" leg is not re-run live (most destructive); it is locked by `delete-flow.test.ts` (T022). The M11 delete leg rides this write: the header survives byte-for-byte after the deletion.
- [x] **M7** — Inline rename via double-click (Q7, US5) _(mode: automatable)_
      Evidence: `e2e/output/M7-inline-rename.png`; evals: double-click sequence → editor; Enter commits `story: "M7 renamed story"` (cascade), card re-renders, file name untouched; Escape leaves the file unchanged; outside `pointerdown` commits (`story: "OUTSIDE SAVE"`); markdown leaf count unchanged across the double-click (debounce).
      Observation: PASS — commit/cancel/outside-save all behave per FR-030–035; the double-click never fires the single-click split path (the gate is a synthesized two-click window, not a native `dblclick`).
- [x] **M8** — Edit in side-by-side split layout, desktop (Q8, US8) _(mode: automatable)_
      Evidence: `e2e/output/M8-split-view.png`; evals: single card click → native Markdown leaf for the story created via `createLeafBySplit`; geometry board `{x:332,w:590}` / editor `{x:922,w:590}` at the same y — true side-by-side, board stays the left pane; epic-header click opens Auth.md in the right pane (pane reused, no new leaf).
      Observation: PASS. Note: "new tab in the right pane" is implemented as pane reuse — Obsidian `openFile` replaces the pane content rather than stacking a literal second tab; the split-view unit tests lock the reuse contract (no new leaf, board never moved). Mobile confirmation noted for the E2E environment (T029), not run now.
- [x] **M9** — Empty states offer add buttons (Q9, US9) _(mode: automatable)_
      Evidence: `e2e/output/M9-empty-board.png`; eval: empty board → 0 sections + "Add release" button; after two clicks → 2 release rows, 2 body links, button below the last row.
      Observation: PASS. Found + fixed a real bug: a board carrying release links but no epic columns rendered no release rows (renderer skipped `renderReleaseSections` when `epicColumns` was empty), so the first-added release never appeared. Fix: release sections now render without epic columns (`board-renderer.ts`); regression test added in `add-release-placement.test.ts` (RED→GREEN).
- [x] **M10** — Space panning (Q10, US10) _(mode: live interaction)_
      Evidence: user live gesture on the deployed test-vault instance (2026-12-07): "Działa, panning nie otwiera już edycji kart" — Space+drag+left-click on a story card pans without opening the card's note/editor; CDP leg evidence `e2e/output/q10-pan-isolation.png` (mid-pan clicks and right-clicks inert, both-axis drag, post-release click opens, 12 add-story buttons inert).
      Observation: PASS — user-confirmed live. The same session produced refinement T035 (hover suppression during gestures, Phase 18); hover itself was the one visible gap at confirmation time.
- [x] **M11** — Board-file formatting preserves user notes (Q11, US11) _(mode: live interaction; header + add/delete legs agent-run)_
      Evidence (agent leg): `e2e/output/M11-header-preserved.png`; eval `e2e/output/m11-header.mjs`: header inserted into the body right after the closing fence (above the link list) via `vault.process` → real add-story write → header present byte-for-byte (line 4, first link at line 7), new note + link created, board renders (12 cells).
      Observation: agent leg PASS. Move leg verified live: the user's M3 drags (~18 board writes: story reorder, story→other epic, epic→other task) left the `# M11 user header` line byte-identical at the top of the body. Delete leg verified the header survives the deletion write (see M6). Mobile confirmation noted for the E2E environment (T029).
- [x] **M12** — Per-note object identity: duplicate titles stay distinct (Q12, T021a refinement) _(mode: automatable)_
      Evidence: `e2e/output/M12-twin-identity.png` (twin release rows); evals: two epic headers "Twin" with distinct `data-usm-path` (`Twin A.md`/`Twin B.md`), Add-story relations `epic: "[[Twin A]]"`/`"[[Twin B]]"`, cards land in their own twin column; two release rows titled "Twin", each story card only in its own row.
      Observation: PASS — identity is the note path everywhere (columns, cells, relations, rows); duplicate titles never merge. Also fixed en route: `getDisplayText` crashed (`undefined.basename`) on a workspace-restored leaf whose file had not resolved yet — now a truthy check + regression tests in `view-routing.test.ts`.

- [x] **M13** — Duplicate-with-contents dodges title≠file-name collisions; residual collisions refuse without orphans (T036/T037, FR-045/E-10) _(mode: automatable; the physical menu tap rides the documented CDP limitation — the production `handleDuplicate` path is driven via eval, as in M5/M6)_
      Evidence: `e2e/output/M13-duplicate-title-vs-filename.png` (board after the reproducer: `Dup Epic 2` column holding the remapped copies); evals `e2e/output/m13-a-run.js`/`m13-a-assert.js`/`m13-b-run.js`/`m13-b-assert.js`: reproducer duplicate resolves and creates `Dup Epic 2.md` (`title: "Dup Epic 2"`), `Dup Untitled 3.md`/`Dup Untitled 4.md` (`epic: "[[Dup Epic 2]]"` remap), board list contiguous after the source, originals byte-identical, vault grew by exactly 3 files; refuse duplicate refuses with `USM: duplicate name taken: AB 2`, the epic copy made before the refusal is trashed (no orphan in the vault), board and file count unchanged.
      Observation: PASS — the T036 fix holds in production Obsidian (build `a5dfe02`): the planning set now dodges sibling file names, so the reproducer that crashed pre-fix copies cleanly; the sanitize-collision case refuses with cleanup instead of orphaning. Cleanup: all 10 fixture files hard-deleted via `vault.delete`, working tree back to its pre-run state; the trashed copy went to the OS trash via `FileManager.trashFile` (not shell-verifiable under macOS TCC).

- [x] **M14** — Auto-scroll zones anchor to the board area, not the window edge (T039, FR-010 refine) _(mode: live interaction; agent-run CDP leg + user live-drag confirmation)_
      Evidence: `e2e/output/m14-sidebar-autoscroll-eval.json` (raw probes); committed screenshot `M14-sidebar-autoscroll.png` (mid-drag, pointer in the left band, ghost visible). CDP leg (test-vault instance, left sidebar + split editor pane open): scroll region `{left:356, right:922}` inset from the 1234px window (the region==view-content assumption holds live); pointer in the board-area left band (x=371, bandX=56.6 = 10%×566, under the 60 cap) → 30 `scrollBy` calls `{left:-14}`; pointer over the sidebar (x=311) → 0 calls; right band (x=907) → 36 calls + real scroll `scrollLeft 0→194px`; Escape cancels cleanly (no vault write); stale-bundle check: x=30 (inside the OLD window band, over the panel) → 0 calls. Environment note: the first probe round was silent because the window was hidden (Chromium pauses RAF — `visibilityState:hidden`); `open -a Obsidian` restored it.
      Observation: PASS — user live session (2026-12-08): the zones themselves behaved correctly (board scrolls when the cursor is at the board area's edge; neutral when the cursor is over the side panel). The session surfaced a separate pre-existing defect — the drag ghost desyncs from the cursor while it leaves the board area (grab offset recomputed from the live source rect during auto-scroll) — recorded as a new refine, not an M14 failure. Cleanup: the user's verification drags wrote move-residue into 4 fixture files (Board.md, S5.md, boards/T3.md, boards/Test Board 2.md); restored to the committed state, working tree clean.

## Result

Status (as of this commit): M1–M3, M5–M14 PASS; **M4**
(+ the M5 physical-menu leg) await live interaction.

- [ ] All scenarios pass → mark T029 `[X]` in `tasks.md`.
- [ ] Any failure → record it here, fix, and re-run the affected scenario.
