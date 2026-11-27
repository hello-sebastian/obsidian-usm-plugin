# Contract: Extended Board Fixture & Verification Baseline

**Feature**: `002-e2e-test-env` (consolidated with `003-manual-test-workflow`) | **Date**: 2026-11-27

Defines the committed layout of the extended board fixture in `test-vault/`
and the fixed rendered structure that serves as its verification baseline
(FR-003-009, US-003-03 scenario 2). The fixture is the "Test Board 2" board previously
used for the Iteration 2 layout checks (Q11–Q14); it is recreated from that
documented baseline because the original lives in the user's private vault,
which the workflow must never read (FR-003-010, research R-003-5).

The fixture is the **003 hierarchy-note format** (`specs/003-board-editing/contracts/`):
hierarchy notes carry an `usm-object` flag and wikilink relations; stories
reference hierarchy notes via wikilink frontmatter relations.

## Directory layout

```text
test-vault/
├── Board.md                  # unchanged — the Part 1 standard-verify target
├── S1.md … S6.md             # unchanged
└── boards/                   # separate-folder arrangement (FR-003-009)
    ├── Test Board 2.md       # the extended board fixture
    ├── Board 2 Onboarding.md, Board 2 Billing.md, Board 2 Mobile.md     # activity notes
    ├── Board 2 First run.md, Board 2 Settings.md, Board 2 Invoices.md,
    │   Board 2 Refunds.md, Board 2 Sync.md                               # task notes
    ├── Board 2 Onboarding flow.md, Board 2 Settings flow.md,
    │   Board 2 A very long epic title that must clamp within the fixed column width.md,
    │   Board 2 Payments.md, Board 2 Sync engine.md                        # epic notes
    ├── Board 2 1.0 MVP.md, Board 2 2.0.md, Board 2 3.0.md                 # release notes
    └── T1.md … T8.md         # its story notes (names distinct from S1–S6)
```

**Note naming is a hard rule**: Obsidian wikilinks resolve vault-wide, so the
extended board's story notes MUST use names that do not collide with the root
`S1`–`S6` set. `T1`–`T8` are the canonical names. Likewise, the extended board's
hierarchy notes are prefixed with `Board 2 ` so their titles/filenames never
collide with the root fixture's notes. Reusing `S1`–`S8` or un-prefixed
hierarchy titles would make the two boards share notes and would make
cross-board interference untestable (FR-003-009, US-003-03 scenario 5).

## Board file (`boards/Test Board 2.md`)

Conforms to `specs/003-board-editing/contracts/board-file-format.md`. Frontmatter: `usm-board: true`, `usm-view: map`. Body: an ordered wikilink list (display order) of the hierarchy notes (releases, then activities/tasks/epics) followed by the story notes — one duplicate of `T1` allowed to exercise duplicate-link rendering; no broken links in this fixture (the standard board already covers that case).

## Story notes (fixture set)

Conform to `specs/003-board-editing/contracts/story-file-format.md`. The set
MUST exercise the Iteration 2 layout characteristics that Q11–Q14 verified:
multiple releases, long epic titles (clamp check), and unassigned sections.

| Note | relations | Purpose |
|------|-----------|---------|
| `T1` | activity `[[Board 2 Onboarding]]`, task `[[Board 2 First run]]`, epic `[[Board 2 Onboarding flow]]`, release `[[Board 2 1.0 MVP]]` | Fully attributed; linked twice (duplicate). |
| `T2` | activity `[[Board 2 Onboarding]]`, task `[[Board 2 First run]]`, epic `[[Board 2 Onboarding flow]]`, release `[[Board 2 1.0 MVP]]` | Second card in the same cell. |
| `T3` | activity `[[Board 2 Onboarding]]`, task `[[Board 2 Settings]]`, epic `[[Board 2 Settings flow]]`, release `[[Board 2 1.0 MVP]]` | Third task under the same activity. |
| `T4` | activity `[[Board 2 Billing]]`, task `[[Board 2 Invoices]]`, epic `[[Board 2 A very long epic title that must clamp within the fixed column width]]`, release `[[Board 2 2.0]]` | Long epic title (Q13 clamp check). |
| `T5` | activity `[[Board 2 Billing]]`, task `[[Board 2 Invoices]]`, epic `[[Board 2 A very long epic title that must clamp within the fixed column width]]`, release `[[Board 2 2.0]]` | Second card in the long-epic column. |
| `T6` | activity `[[Board 2 Billing]]`, task `[[Board 2 Refunds]]`, epic `[[Board 2 Payments]]`, release `[[Board 2 2.0]]` | Third task under Billing. |
| `T7` | — | No frontmatter → Unassigned at every level (Q12). |
| `T8` | activity `[[Board 2 Mobile]]`, task `[[Board 2 Sync]]`, epic `[[Board 2 Sync engine]]`, release `[[Board 2 3.0]]` | Third release; exercises ≥ 3 release sections. |

## Verification baseline (expected rendered structure)

Derived from the fixture set under the 003 model (epic notes in body order, consecutive-grouped by epic→task→activity chain; stories placed by their epic chain + release row; Unassigned release row first):

| Metric | Expected value | DOM selector counted |
|--------|----------------|----------------------|
| Release sections | **4** (Unassigned first, then `1.0 MVP`, `2.0`, `3.0`) | `section.usm-release` |
| Story cards | **9** (8 notes + 1 duplicate `T1`) | `.usm-story-card` |
| Task columns | **6** | `.usm-board-header .usm-header-cell--task` |
| Activity columns | **4** (Onboarding, Billing, Mobile, Unassigned) | `.usm-board-header .usm-header-cell--activity` |
| Long-epic clamp | the long epic title clamps within the fixed column width | visual check (screenshot) |

Task column breakdown (Activity → Task):
1. Onboarding → First run (T1 ×2, T2)
2. Onboarding → Settings (T3)
3. Billing → Invoices (T4, T5)
4. Billing → Refunds (T6)
5. Mobile → Sync (T8)
6. Unassigned → Unassigned (T7)

Release sections (rendered order): `Unassigned` (auto-generated, always first),
then the assigned releases in appearance order: `1.0 MVP`, `2.0`, `3.0`.

## Multi-board coexistence baseline (FR-003-009, US-003-03 scenario 5)

With both boards present in the vault:

| Board | Expected when opened in map view |
|-------|----------------------------------|
| `Board.md` | the Part 1 baseline — `taskColumns: 3`, 8 cards (the 003 hierarchy-note format) |
| `boards/Test Board 2.md` | the extended baseline above — 4 release sections, 9 cards |

Opening each board in turn (and switching back and forth) MUST reproduce its
own baseline with no cross-board interference. The `usm-view` frontmatter
attribute is per-file, so view state cannot leak between boards.

## Same-folder arrangement (ad-hoc, R-003-6)

The committed vault uses the separate-folder arrangement. The same-folder
arrangement is verified ad-hoc: create a variant board file in the vault root
(distinct name, e.g. `Board variant.md`, referencing the `T` notes or a small
new set), verify it renders independently alongside `Board.md`, delete it, and
restore a clean tree. This step is documented in the skill and in
`quickstart.md`; it is not a committed fixture.

## Invariants

- **Reproducibility**: a fresh clone + `npm run e2e:setup` yields this exact
  structure.
- **Isolation**: nothing outside `test-vault/` is read or modified during a
  run (SC-003-003).
- **Baseline stability**: changing any fixture file changes the baseline and
  MUST update this contract in the same change (spec edge case: fixture
  drift).
