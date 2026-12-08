# Quickstart: Board Editing & Interactions

**Feature**: `003-board-editing` | **Date**: 2026-11-27

Runnable validation scenarios that prove the feature works end-to-end. Prerequisites and setup first; scenarios map to user stories / success criteria from [spec.md](spec.md) and file formats from [contracts/](contracts/).

## Prerequisites

- Node.js 18+ (LTS) and npm.
- A test Obsidian vault (Desktop) — the committed `test-vault/` in the repository is the manual-verification environment (per 002-e2e-test-env); mobile checks on iOS/Android via a synced vault.
- The plugin built and installed:

```bash
npm install
npm run build
mkdir -p "<Vault>/.obsidian/plugins/<plugin-id>"
cp main.js manifest.json styles.css "<Vault>/.obsidian/plugins/<plugin-id>/"
```

- In Obsidian: **Settings → Community plugins** → enable the plugin.

## Test fixture (minimal board)

1. `board.md` — a board note with the interleaved body (hierarchy + story links, display order):

```markdown
---
usm-board: true
usm-view: map
---

- [[Release: v1.0]]
- [[Activity: Onboarding]]
- [[Task: Sign up]]
- [[Epic: Registration]]
- [[Story: Validate email]]
- [[Story: Create account]]
```

2. `Release: v1.0.md` (`usm-object: release`, `title: v1.0`), `Activity: Onboarding.md`, `Task: Sign up.md` (`activity: [[Onboarding]]`), `Epic: Registration.md` (`task: [[Sign up]]`), `Story: Validate email.md` (relations + `story:` title), `Story: Create account.md` (same shape).

3. **Sanity**: open `board.md` in the visual map view — the model parses (no errors), the release row renders, one column (epic Registration) renders, both story cards render in that column and row.

## Scenarios

### Q1 — Add a story from the column button (User Story 3, FR-020–022, SC-002)

1. Open the board with the fixture. In the Registration column, click **+ Add story**.
2. **Expected**: a new story note appears (template-filled: `story:` cascade + relations), the link is inserted into the board body in the column position, the new card renders, inline title editing begins immediately, and the viewport scrolls visibly (smooth) until the edit field is in view.

### Q2 — Add an epic/task/activity from the hover "+" button (User Story 3, FR-022–023)

1. Hover (or focus) the **Registration** epic; click the "+" button at its right edge.
2. **Expected**: a new epic appears directly to the right of Registration in the same task/activity/release context, its md file is created (parent `task: [[Sign up]]`), the link is inserted in the body in the same column position, the new column renders, and inline title editing starts with a visible smooth scroll.

### Q3 — Drag & drop reorders/moves stories, epics, tasks and activities (User Story 1, FR-001..FR-004, SC-001)

1. Drag the "Validate email" card within the column, between "Create account" and the empty space.
2. **Expected (story)**: the source card drops to 30% opacity, the ghost stays glued to the cursor at 45% (grab offset frozen at drag begin — it never drifts with the board content while the board auto-scrolls), a 3px accent line highlights the slot, and the board auto-scrolls at edges. On drop, the cards reorder and the board file reflects the new body order.
3. Drag the **Registration** epic to a different task/activity and drop; drag the **Sign up** task to a different activity; drag the **Onboarding** activity to a new position.
4. **Expected (hierarchy)**: the dragged object and all of its children (stories, epics, tasks) move together; relation-changing moves (epic → different task/activity, task → different activity) update the frontmatter wikilinks; the board file reflects the new structure.
5. Open a side panel (or the native editor pane in split view — the board area is then narrower than the window in either case) and drag a card toward the panel.
6. **Expected (side panel)**: auto-scroll engages at the board area's edge, not the screen edge; dragging the cursor over the panel itself does not scroll the board.

### Q4 — Drag & drop moves a release (User Story 2, FR-005, SC-006)

1. Drag the **v1.0** title bar up/down.
2. **Expected**: the release row and all its content (order + assignments) move as a unit; interactive elements on the title bar do not start a drag; on drop, the board file reflects the new release order.

### Q5 — Duplicate via menu (User Story 4/7, FR-043–046, SC-001/002)

1. Right-click the **Registration** epic → **Duplicate**.
2. **Expected**: a children-confirmation dialog appears (Duplicate empty / Duplicate with contents / Cancel); choosing "Duplicate with contents" creates a copy directly to the right (`Registration 2`) with a fresh md file and duplicated stories (re-titled, fresh relations) placed adjacently; choosing "Duplicate empty" creates a fresh epic with no stories; choosing Cancel changes nothing.

### Q6 — Delete with children-confirmation (User Story 6, FR-037–041, SC-004)

1. Right-click the **Sign up** task → **Delete**.
2. **Expected**: a dialog appears; choosing "Delete but keep contents" deletes the task note + link and moves its stories/epics to Unassigned (not deleted); choosing "Delete with contents" deletes them; Cancel changes nothing.

### Q7 — Inline rename (User Story 5, FR-030–034, SC-003)

1. Double-click the **Validate email** card (or right-click → Rename) and type a new name, press Enter.
2. **Expected**: the md file's title attribute updates (cascade) and the card re-renders with the new name — no file rename. Escape cancels with no write; click-outside saves; a double-click never fires the single-click split-view path (debounce).

### Q8 — Edit in side-by-side layout (User Story 8, FR-049–050)

1. Click the **Validate email** card (or right-click → Edit).
2. **Expected**: the view switches to a side-by-side horizontal split — board on the left, native Markdown editor for the story on the right. Clicking an epic opens that file as a new tab in the right pane (split already active). Verify the same on mobile (screen orientation/layout may differ — flag in E2E).

### Q9 — Empty states (User Story 9, FR-055–058)

1. Create a blank board note (flag + empty body).
2. **Expected**: the "+ Add release" button renders at the first Release position; after adding one, the button moves below the last release (and "+ Add activity"/"+ Add task"/"+ Add epic" render at the first-position of their level when empty).

### Q10 — Space panning (User Story 10, FR-059–061, FR-070)

1. Hold Space; drag the board.
2. **Expected**: cursor changes to a grab cursor and the board pans on both axes; releasing Space restores the cursor. Space/Backspace are inactive while inline editing is active.
3. While still holding Space (mid-pan), left-click a story card and a hierarchy header; then right-click an object.
4. **Expected**: only the panning runs — no note opens in the split view, no context menu appears (FR-070); after releasing Space, a click opens the note normally.
5. Hold Space and sweep the pointer over story cards and headers **without** clicking; then start a drag & drop drag and move the pointer over the board.
6. **Expected**: no hover styling (card lift/shadow, header underline, revealed "+" buttons) appears on board elements during either gesture; hover states return after the gesture ends.

### Q11 — Board-file formatting preserves user notes (User Story 11, FR-062–066, SC-005)

1. Add a user header/text above the link list in the board file; add/move/delete objects.
2. **Expected**: the header text is preserved byte-for-byte; the link list is re-ordered correctly; no other content is modified.

### Q12 — Per-note object identity: duplicate titles stay distinct (refinement T021a)

1. Create two epic notes with the same title (e.g. both `Untitled`, different files) and link both to the board; add one story to each via **Add story**.
2. **Expected**: each story appears only under its own epic column and dragging a story onto the other epic targets the correct column; repeat with two releases titled `Untitled` — each gets its own row and each story renders only in its own row.

## Expected outcome summary

All 12 scenarios pass on the desktop test-vault, with Q11 and Q8 verified on mobile in the E2E environment. Success criteria: SC-001 (moves persist, order stable across re-renders), SC-002 (additions ≤ 10s; edit field always visible), SC-003 (rename = one Enter; one of commit/cancel), SC-004 (children dialog always shown; 100% deletes remove file + link), SC-005 (user notes preserved byte-for-byte), SC-006 (auto-scroll; 3px highlight visible), SC-007 (blank board → first release added cleanly).

## Known limitations (intentional)

- Keyboard-focus-driven Delete/Backspace is deferred to a later iteration (per the feature description).
- Keyboard navigation over the board is not in scope.
- Numeric suffix for duplicates uses the increment convention (`Onboarding 2` → `Onboarding 3`); non-suffixed titles get ` 2`.
- Mobile split-view behavior may need E2E confirmation (layout/API parity).
