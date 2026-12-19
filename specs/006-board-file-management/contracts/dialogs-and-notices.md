# Contract: Dialogs and Notices

**Feature**: `006-board-file-management` | **Module**: `src/ui/dialogs.ts` (MODIFY — three new Modals) + `src/ui/en.ts` (MODIFY) | **Layer**: `src/ui/` — Obsidian `Modal`/`Notice` components, existing `confirmDelete`/`confirmDuplicate` pattern

## Collision dialog (FR-020, US3)

- **Opens**: before ANY write, when `PlanResult.collisions` is non-empty.
- **Content**: number of affected files + list of colliding files + one automatic-numbering example (`Note` → `Note 2`).
- **Buttons — Obsidian-native order**: **Cancel** on the LEFT, **Continue** on the RIGHT as the primary action (pre-spec round #8, confirmed against Obsidian's own modal; FR-020).
- **Cancel** → resolve "cancelled" → executor makes ZERO changes (US3.2). **Continue** → apply suffixes, proceed (US3.3).
- Never file-by-file prompts (US3 narrative); nothing is ever overwritten.

## Skipped-files dialog (FR-022)

- **Opens**: at the end of a run that skipped ≥1 file, **after the run-report dialog has been dismissed** — the two dialogs are never stacked; the report (what changed) comes first, the skipped list second (review A-12). Including interrupted runs (combined with the partial report, US5.6).
- **Zero-change corner (review A-12)**: a run with 0 changes but ≥1 skips opens THIS dialog and suppresses the "Nothing to change" message — the skipped list is the run's outcome; FR-023's message covers runs with no changes and no skips.
- **Content**: every skipped file with its reason — exactly the three: source vanished / target occupied / folder collision.
- **Dismissal** does not alter vault state (informational).

## Run-report dialog (FR-024, SC-006)

- **Opens**: at the end of EVERY run with ≥1 change, including interrupted runs (then listing only that run's changes + the skipped list). The skipped-files dialog opens only after this dialog is dismissed — the two dialogs are never stacked (review A-12).
- **Format**: one line per file — `old path → new path`; created files and copies marked `→ new (new)`; rows in planner order (FR-020/FR-024).
- **Zero-change run**: NO dialog — a "Nothing to change" message instead (FR-023/FR-024).
- Counters count files, not links; current run only, never accumulating (FR-024/FR-025).

## Notices (executor-emitted, Constitution IV.7 — sparing)

| Notice | When | Copy source |
|--------|------|-------------|
| Interruption notice | run stopped (error or gate-off) | names the action + files changed; gate-off first asks to re-enable the setting (FR-025) |
| Rename confirmation | FR-027 gate-on rename succeeds | names the new file (US6.1) |
| Collision-suffix notice | FR-027 rename hit a collision | tells the user the file got a numbered suffix (US6.3) |
| Gate-off hint | FR-027 gate-off frontmatter-only path | explains the file was not renamed + how to enable it (US6.2) |
| Copy-drift helper | settings section helper text (not a Notice) | FR-019 disclosure lives in the section, not a popup |

## Rules

1. All three dialogs are `Modal` subclasses in `src/ui/dialogs.ts` following the existing pattern; rendered with Obsidian components + CSS variables; no inline visual styling (Constitution VII.3).
2. All strings via `t()` from `src/ui/en.ts`; EN copy verbatim from pre-spec §4.1 (sentence case, arrow notation for navigation paths).
3. DOM creation uses the container's document context (`containerEl.ownerDocument`) — popout-window safe (Constitution II.9/VII.4).
4. A dialog never blocks the plugin unload path; open modals are dismissed/ignored safely on `onunload` (existing lifecycle helpers).
5. The collision dialog's file list and the skipped-files dialog are copy requirements regardless of Figma mock status (spec Assumptions — mock gaps are deferred design work, not blockers).

## Test obligations

Owner file: extend `tests/unit/dialogs.test.ts` (existing 003 dialog suite; jsdom).

- Unit (jsdom): collision dialog — button order (Cancel left / Continue right primary), Cancel resolves cancelled, Continue resolves proceed; report modal — line format incl. `(new)` markers, **full report after a successful run AND partial report after an interrupted run (§7.9 v2.9 owner decision)**, zero-change → message not dialog; skipped dialog — lists exactly the reasons present (v2.9: three reasons → three assertions); **sequencing corners (review A-12): the skipped dialog opens only after the report is dismissed (never stacked); a 0-change run with ≥1 skips opens the skipped dialog and suppresses the "Nothing to change" message**.
- Copy assertions: dictionary keys resolve to §4.1 strings verbatim.
