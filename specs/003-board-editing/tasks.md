---

description: "Task list for board editing & interactions (drag & drop, add, rename, delete, duplicate, split-view, context menus, empty states, Space-panning, formatting)"
---

# Tasks: Board Editing & Interactions

**Input**: Design documents from `/specs/003-board-editing/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/, quickstart.md

**Tests**: Domain logic (board-file, templates, board-model, duplicate naming) is test-first (Red-Green-Refactor) per the constitution — those tasks carry their own unit-test tasks. UI/wiring tasks are verified via the quickstart.md scenarios (Q1–Q11).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- **Single project**: `src/`, `tests/` at repository root

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the existing 001 pipeline is green before feature work begins

- [X] T001 Baseline verification: `npm install`, `npm run build`, `npm test` all green; the 001 three-layer structure (`src/domain/`, `src/obsidian/`, `src/ui/`) loads and the map view renders in `test-vault/` (package.json, README.md)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**⚠️ CRITICAL**: No user story phase may begin until this phase is complete

- [X] T002 [P] Implement the board-file module — pure body parser/serializer with byte-for-byte preservation of non-link lines, ordered link-list operations (insert/remove/move/reposition) in src/domain/board-file.ts; unit tests in tests/unit/board-file.test.ts ([E-01.body](#e-01), [E-07](#e-07))
- [X] T003 [P] Implement note templates — note content for story/release/activity/task/epic plus title-cascade helpers in src/domain/templates.ts; unit tests in tests/unit/templates.test.ts ([E-02](#e-02), [E-03](#e-03), [E-04](#e-04), [E-05](#e-05), [E-06](#e-06)); new note files are created in the board note's folder and never overwrite an existing file
- [X] T004 [P] Rework the grid model for hierarchy notes — columns from epic notes in body order (Activity→Task→Epic via epic→task→activity consecutive grouping), rows from release notes in body order (Unassigned first), story placement by epic/task/release/activity relations; src/domain/board-model.ts + src/domain/types.ts; unit tests in tests/unit/board-model.test.ts ([E-03](#e-03), [E-04](#e-04), [E-05](#e-05), [E-06](#e-06), [E-07](#e-07))
- [X] T005 Wire the board parser — typed parse of the body link list from metadataCache: entries with `kind` ('story'|'release'|'activity'|'task'|'epic'), `targetPath`, `displayText`, `isBroken`; story relations (epic/task/release wikilinks; optional stored `activity` wikilink that must match the derived value through the epic→task→activity chain — on mismatch the story renders in the Unassigned epic/task group) in src/obsidian/board-parser.ts ([E-02](#e-02), [E-07](#e-07))
- [X] T006 Implement the board-file writer — all vault mutations (create note, rename title, delete note, link insert/remove/move) via `vault.process()`/`vault.create()` (atomic, conflict-guarded) in src/obsidian/board-file-writer.ts; new notes are created in the board note's folder and must never overwrite existing files ([E-01](#e-01))
- [X] T007 [P] Implement the inline editor — debounced inline title editor (Enter commits, Escape cancels, outside-click saves, board shortcuts suppressed while active, smooth `scrollIntoView`) in src/ui/inline-edit.ts ([E-08](#e-08))
- [X] T008 [P] Implement the drag & drop engine — native Pointer Events: source card drops to 30% opacity in place **on move** (on copy the original keeps its opacity), cloned ghost at 45% at the cursor, 3px accent-line slot highlight, edge-proximity auto-scroll, long-press on touch, broken-link cards are never draggable, interactive elements inside the dragged object never start a drag in src/ui/drag-drop.ts ([E-09](#e-09))
- [X] T009 [P] Implement the split view — left = board leaf, right = native Markdown editor leaf; tab reuse in the existing right pane when the split is already active in src/ui/split-view.ts (research R-01)
- [X] T010 [P] Implement the confirmation dialogs — children-confirmation modal (Delete with contents / Delete but keep contents / Cancel; Duplicate empty / Duplicate with contents / Cancel) in src/ui/dialogs.ts
- [X] T011 [P] Extend the English labels and styles — new labels (add/rename/duplicate/delete/split/empty-state/panning) in src/ui/en.ts; CSS classes for drag ghost, accent line, inline-edit field, empty states, grab cursor, split layout in styles.css

**Checkpoint**: Foundation ready — user story implementation can now begin

---

## Phase 3: User Story 1 - Move stories, epics, tasks and activities with drag & drop (Priority: P1) 🎯 MVP

**Goal**: Drag a story within a column, across columns and across releases; drag an epic to a different task/activity or reorder it within its task (epic and all its child stories move together); drag a task to a different activity (task, its epics and all of its stories move together); drag an activity to a new position (activity, its tasks, epics and all of its stories move together). The original drops to 30% opacity, a ghost appears at the cursor, a 3px accent line highlights the slot, the board auto-scrolls at edges, and the board file reflects the new position.

**Independent Test**: Create a board with 4+ releases, 3+ activities (2+ tasks and 2+ epics each) and stories in each; drag a story between two releases, between two columns, and within one column; drag an epic to a different task/activity, a task to a different activity, and an activity to a new position — verifying that the dragged object and all of its children move together and the board file reflects the change.

- [X] T012 [US1] Wire story-card drag & drop to the board view — pointer handlers (via src/ui/drag-drop.ts) on story cards in src/ui/story-card.ts; drop computes the new position (body order; relation updates when the story moves across columns/releases) via src/obsidian/board-file-writer.ts; drop on the story's own slot is a cancel; Escape cancels mid-drag; broken-link cards are never draggable; a drag must not start from interactive elements inside the card; src/obsidian/board-view.ts handles the re-render preserving the scroll position ([E-09](#e-09), [E-07](#e-07))
- [X] T013 [US1] Wire epic drag & drop to the board view — pointer handlers via src/ui/drag-drop.ts on the epic header in src/ui/board-renderer.ts; drop re-assigns the epic's task/activity (or reorders it within the same task) — the epic and all of its child stories move together; when the epic moves across parents, its `task` relation updates to the new parent and every child story's `task` relation updates to the new parent context (the child stories' `activity` re-derives from the new chain; any stored optional `activity` wikilink must match the derived value) — via src/obsidian/board-file-writer.ts; drop on the epic's own slot is a cancel; src/obsidian/board-view.ts re-renders preserving the scroll position ([E-09](#e-09), [E-06](#e-06))
- [X] T014 [US1] Wire task drag & drop to the board view — pointer handlers via src/ui/drag-drop.ts on the task header in src/ui/board-renderer.ts; drop re-assigns the task's activity (or reorders it within the same activity) — the task, its epics and all of its stories move together; when the task moves across parents, its `activity` relation updates to the new parent and every child story's `activity` relation updates to the new parent context (the child stories' `task` relation is unchanged — they still point to the same task; any stored optional `activity` wikilink must match the derived value) — via src/obsidian/board-file-writer.ts; drop on the task's own slot is a cancel; src/obsidian/board-view.ts re-renders preserving the scroll position ([E-09](#e-09), [E-05](#e-05))
- [X] T015 [US1] Wire activity drag & drop to the board view — pointer handlers via src/ui/drag-drop.ts on the activity header in src/ui/board-renderer.ts; drop reorders the activity (or moves it to a new position) — the activity, its tasks, epics and all of its stories move together — via src/obsidian/board-file-writer.ts; drop on the activity's own slot is a cancel; src/obsidian/board-view.ts re-renders preserving the scroll position ([E-09](#e-09), [E-04](#e-04))

**Checkpoint**: User Story 1 is fully functional and testable independently

---

## Phase 4: User Story 2 - Move releases vertically (Priority: P1)

**Goal**: Drag a release title bar up/down the board; the entire release row (stories, order, assignments) moves as a unit; interactive elements on the title bar do not start a drag.

**Independent Test**: Create a board with 3+ releases and stories in each; drag a release between two other releases and verify the whole row — including stories, order, and assignments — follows.

- [X] T016 [US2] Wire release title-bar drag & drop — drag handle on the release title bar in src/ui/board-renderer.ts (excluding interactive elements); drop reorders the release note in the board body via src/obsidian/board-file-writer.ts; src/obsidian/board-view.ts re-renders preserving the scroll position ([E-09](#e-09), [E-03](#e-03))

**Checkpoint**: User Stories 1 AND 2 are both functional and independently testable

---

## Phase 5: User Story 3 - Add new objects (Priority: P1)

**Goal**: Add a story (via the "+ Add story" column button), an epic/task/activity (via hover/focus "+", context menu, or empty-state button), or a release (via the "+ Add release" button or the context menu); each new object gets a template-filled md file, a link inserted in the board body, inline title editing starts immediately, and the viewport scrolls smoothly until the edit field is visible.

**Independent Test**: Create an empty board; add the first release; add activities, tasks, epics, and stories; verify each new object appears with a template-filled md file, the link is added to the board file, inline editing starts, and the viewport scrolls so the edit field is visible.

- [X] T017 [US3] Implement the story addition flow — "+ Add story" button rendered full-width below the cards in each epic column in src/ui/board-renderer.ts; create the story file from src/domain/templates.ts with epic/task/activity/release relations (file created in the board note's folder, never overwriting an existing file); insert the link in the board body in the column/release position via src/obsidian/board-file-writer.ts; enter inline edit via src/ui/inline-edit.ts and smooth-scroll it into view (contracts/story-file-format.md, [E-02](#e-02), [E-07](#e-07))
- [X] T018 [US3] Implement the epic/task/activity addition flow — hover/focus "+" button on each object's right side plus the context-menu "Add" action; create the hierarchy file from src/domain/templates.ts (parent relations: task→activity, epic→task; file created in the board note's folder, never overwriting an existing file); insert the link directly to the right of the source in the same activity/release context via src/obsidian/board-file-writer.ts; enter inline edit and smooth-scroll (contracts/hierarchy-note-format.md, [E-05](#e-05), [E-06](#e-06))
- [X] T019 [US3] Implement the release addition flow — "+ Add release" button below the last release plus the context-menu "Add release" action on the release title bar; create the release file (no relations — top-level); insert the link appended at the end (button) or directly below the source (menu) via src/obsidian/board-file-writer.ts (file created in the board note's folder, never overwriting an existing file); enter inline edit and smooth-scroll (contracts/hierarchy-note-format.md, [E-03](#e-03))

**Checkpoint**: User Stories 1–3 are all functional and independently testable

---

## Phase 6: User Story 4 - Context menu on all object types (Priority: P1)

**Goal**: Right-click/two-finger-click/touch long-press an object and get its typed menu — Story: Edit/Rename/Duplicate/Delete; Epic/Task/Activity: Edit/Rename/Duplicate/Delete (+Add); Release: Edit/Add release/Rename/Duplicate/Delete — with the Edit action opening the file in the split view's right pane.

**Independent Test**: Right-click a story, an epic, a task, an activity, and a release; verify each menu contains the specified actions. **Edit and Add-release menu actions are independently testable at P1** — they behave as specified without any other story. **Rename/Duplicate/Delete menu actions depend on the US5/US6/US7 flows** (T021/T022/T024) and are verified once those phases are complete.

- [X] T020 [US4] Implement the context menu module — per-type native `Menu` builder (Story / Epic-Task-Activity / Release item lists) and wiring in src/obsidian/board-view.ts: `contextmenu` event → `preventDefault()` → `Menu.showAtMouseEvent`; Edit opens the file via src/ui/split-view.ts (T009); Add release calls the release-addition flow from US3 (T019); Rename/Duplicate/Delete call the flows wired in US5/US6/US7 (T021/T022/T024) (research R-07, [R-01](#r-01))

**Checkpoint**: User Story 4 is functional for Edit and Add-release; Rename/Duplicate/Delete complete with US5/US6/US7

---

## Phase 7: User Story 5 - Inline rename (Priority: P2)

**Goal**: Double-click (debounced against single click) or choose Rename from the context menu; rename inline in the object on the board; Enter commits (frontmatter title, never the file name), Escape cancels with no write, click-outside saves; board shortcuts (Space-pan, Backspace/Delete) are disabled while editing; smooth-scroll the field into view.

**Independent Test**: Double-click a story/epic/release; type a new name; press Enter and verify the md file is updated and the board reflects the change; cancel with Escape and verify no write occurs; click outside and verify the save occurs.

- [X] T021 [US5] Implement the rename flow — double-click + context-menu Rename handlers in src/ui/story-card.ts and src/ui/board-renderer.ts reusing src/ui/inline-edit.ts; Enter writes the title (story cascade `story`→`title`→alias→file name; hierarchy notes use `title`) via src/obsidian/board-file-writer.ts (the md body is never modified); Escape discards; outside click saves; board shortcuts suppressed; smooth scroll-into-view (contracts/story-file-format.md [E-08](#e-08), [E-02](#e-02))

**Checkpoint**: User Stories 1–5 are all functional and independently testable

---

## Phase 7b: Refinement — per-note object identity (manual-test fix)

**Goal**: Two hierarchy notes that share a display title (e.g. two `Untitled` notes, or titles differing only in case) are distinct objects: each renders its own release row / epic column, and every story placement, drop target, add target, rename, duplicate, and delete acts on exactly the note it targets. Object identity is the resolved note path (`targetPath`); display titles are labels only.

**Independent Test**: Add two epic notes titled `Untitled` (different files) and link both to the board; add one story to each via its column's **Add story** button; verify each story renders only under its own epic column. Add two releases titled `Untitled`; verify each story assigned to one renders in that release's own row and both rows appear.

- [X] T021a [refinement] Fix object identity across the grid pipeline — identity by `targetPath`, labels for display: src/domain/types.ts (LabelledNote entries for activities/tasks/epics/releases; headerLinks removed), src/domain/board-model.ts (rows/columns/cells keyed by note path; no title dedup), src/ui/board-renderer.ts (EpicColumnInfo keys are paths; drag/add/header-link wiring uses the entry path), src/obsidian/board-view.ts (drop/add target matching by `targetPath`); repro tests first per constitution Principle III (data-model E-03/E-06)

---

## Phase 8: User Story 6 - Delete with children-confirmation (Priority: P2)

**Goal**: Delete via the context menu — stories proceed directly (delete note via `app.fileManager.trashFile`, remove the link, no dialog); objects with children (Epic/Task/Activity/Release) show the children-confirmation dialog (Delete with contents / Delete but keep contents / Cancel) via src/ui/dialogs.ts.

**Independent Test**: Delete a story (no dialog); delete an epic with stories and confirm the dialog lists both options; verify the resulting md files and board file reflect the chosen outcome.

- [X] T022 [US6] Implement the deletion flow — story deletion (no dialog) and the children-confirmation flow for Epic/Task/Activity/Release in src/obsidian/board-view.ts + src/obsidian/board-file-writer.ts: with-contents deletes the note, the link, and all child objects recursively; keep-contents deletes the object and link and moves children (stories and child hierarchy) to Unassigned with order preserved — releases keep "keep contents" by clearing the `release` attribute on the stories; via `app.fileManager.trashFile` (research R-06, [E-01](#e-01))

**Checkpoint**: User Stories 1–6 are all functional and independently testable

---

## Phase 9: User Story 7 - Duplicate with children-confirmation (Priority: P2)

**Goal**: Duplicate via the context menu or drag & drop with Alt/Option — a story copies directly adjacent to the original with the same relations and an incremented numeric suffix; objects with children show the dialog (Duplicate empty / Duplicate with contents / Cancel); releases duplicate directly below the original.

**Independent Test**: Duplicate a story via the menu and verify the copy appears adjacent to the original with the same relations and an incremented suffix; duplicate an epic via drag & drop + Alt and verify the dialog appears; choosing "Duplicate with contents" copies the stories; choosing "Duplicate empty" copies only the epic.

- [X] T023 [US7] Implement duplicate naming — src/domain/duplicate.ts: trailing-number increment (`Onboarding` → `Onboarding 2`), collision-proof uniqueness by incrementing until the candidate is unique among the note titles in the board note's folder; unit tests in tests/unit/duplicate.test.ts ([E-10](#e-10))
- [X] T024 [US7] Implement the duplicate flow — menu Duplicate action + Alt/Option drag & drop (via src/ui/drag-drop.ts copy mode) wired in src/ui/story-card.ts / src/ui/board-renderer.ts / src/obsidian/board-view.ts; children-confirmation via src/ui/dialogs.ts; duplicate empty copies only the object (fresh md file + link, incremented suffix); duplicate with contents copies the children recursively — stories, epics, tasks with **fresh ids/titles** and updated relations; a drag & drop Alt/Option copy of a release copies the **whole release content** (all child stories and their assignments), not just the release link; copies are placed directly adjacent (stories) / to the right (hierarchy) / directly below (releases) via src/obsidian/board-file-writer.ts ([E-10](#e-10), [E-09](#e-09), [E-02](#e-02))

**Checkpoint**: User Stories 1–7 are all functional and independently testable

---

## Phase 10: User Story 8 - Edit the file in a side-by-side layout (Priority: P2)

**Goal**: Click an object (or choose Edit in the context menu); the view switches to a side-by-side horizontal layout — board on the left, the file in the right pane (native Markdown editor); if the split is already active, the file opens as a new tab in the right pane.

**Independent Test**: Click a story card; verify the view splits horizontally with the board on the left and the story's md file on the right; click an epic; verify the epic's file opens as a new tab on the right pane when the split is already active.

- [X] T025 [US8] Wire the side-by-side split-view — click-to-edit and context-menu Edit call src/ui/split-view.ts from src/ui/story-card.ts / src/ui/board-renderer.ts / src/obsidian/board-view.ts: reuse the existing right leaf (tab) when the split is active, otherwise `workspace.getLeaf('split','vertical')` + `leaf.openFile(file)`; the board leaf stays in place (research R-01, [R-01](#r-01)). Note: the Edit action is the same split-view action as the US4 menu path — T009 (split-view module) and T020 (menu Edit) are the single implementations of this behavior; do not duplicate it here

**Checkpoint**: User Stories 1–8 are all functional and independently testable

---

## Phase 11: User Story 9 - Empty states (Priority: P3)

**Goal**: When the board has no Activity, a "+ Add activity" button appears at the position of the first Activity; when an Activity has no Task, a "+ Add task" button appears at the position of the first Task; when a Task has no Epic, a "+ Add epic" button appears at the position of the first Epic; when there are no Releases, the "+ Add release" button is visible at the position of the first Release (and moves below the last release once one is created).

**Independent Test**: Create an empty board; verify the "+ Add release" button appears; create a release; verify the button moves below the last release; verify the "+ Add activity" button appears when the board has no activity, and so on for tasks and epics.

- [X] T026 [US9] Implement the empty-state buttons — render "+ Add activity"/"+ Add task"/"+ Add epic" at the first-position of their level when empty, and "+ Add release" at the position of the first Release (moving below the last release once one exists), in src/ui/board-renderer.ts, wired to the addition flows from US3 (T017–T019)

**Checkpoint**: User Stories 1–9 are all functional and independently testable

---

## Phase 12: User Story 10 - Pan the board with Space (Priority: P3)

**Goal**: Hold Space; the cursor changes to a grab cursor; dragging pans the board in both axes; release Space to stop.

**Independent Test**: Hold Space; drag on the board; verify the cursor becomes a grab cursor and the board pans in both axes; release the Space key and verify panning stops.

- [X] T027 [US10] Implement Space-panning — src/ui/panning.ts: global keydown/keyup listener (registered with the component lifecycle), grab cursor on Space hold, pointer-drag scrolls both axes, ignore while inline editing or a modal/menu is open; wired in src/obsidian/board-view.ts (research R-14)

**Checkpoint**: User Stories 1–10 are all functional and independently testable

---

## Phase 13: User Story 11 - Board-Markdown formatting module (Priority: P3)

**Goal**: One module (src/domain/board-file.ts, wired via src/obsidian/board-file-writer.ts) owns all formatting and ordering of the board file — order, groups, positioning — and never overwrites or deletes user notes outside the link structure.

**Independent Test**: Add objects, reorder with drag & drop, delete objects — in each case the board file reflects the final structure and the free-form user notes above/below the link list are byte-for-byte preserved; a visual error is self-healing by re-rendering from the board file.

- [x] T028 [US11] Verify the formatting module is the single owner — every board-file mutation (add, move, rename, delete, duplicate) routes through src/obsidian/board-file-writer.ts and src/domain/board-file.ts; confirm user notes outside the link list are preserved byte-for-byte across those operations; confirm the map self-heals by re-rendering from the board file (contracts/board-file-format.md, [E-01](#e-01), [E-07](#e-07))

**Checkpoint**: User Stories 1–11 are all functional and independently testable

---

## Phase 14: Polish & Cross-Cutting Concerns

**Purpose**: Improvements that affect multiple user stories

- [X] T029 Run the quickstart.md validation scenarios (Q1–Q11, plus Q12 per the quickstart expected outcome) against the committed `test-vault/` — desktop first; mobile confirmation for the split view (Q8) and Q11 noted for the E2E environment (quickstart.md). Skill: `usm-e2e` (environment preparation + manual-assist protocol sections). Modes: automatable (Q1, Q2, Q5–Q9, Q12), live interaction (Q3, Q4, Q10, Q11). Checklist: update `specs/003-board-editing/checklists/manual-validation.md`, scenarios M1–M12 (status + evidence + one-line observation each).
- [X] T030 Final verification — `npm run build`, `npm test`, `npm run lint` green; main.js/manifest.json/styles.css present at the plugin root; README.md updated for the new editing interactions

---

## Phase 15: Refine — empty hierarchy group rendering (Priority: P3)

**Purpose**: Approved `/speckit.refine` fix — an activity/task note with zero epics had no rendering position (columns were derived from epics only), violating US2/FR-023 ("each new object appears"). FR-068 materializes empty groups.

- [x] T031 [US2] Materialize empty activity/task groups in `buildGridModel` ([FR-068](spec.md), [E-04](data-model.md), [E-05](data-model.md)) — activities/tasks covered by healthy epic chains never need an empty group; uncovered activity notes are appended as empty groups after the epic-derived groups and before Unassigned; empty tasks nest under their resolved parent activity; tasks with an unresolved parent are omitted (broken-chain rule) — unit tests in `tests/unit/board-model.test.ts`
- [x] T032 [US2] Renderer geometry for empty groups ([FR-068](spec.md)) — `totalTracks`/`gridCols` count placeholder tracks (one per empty cell), the header block renders whenever `model.activities.length > 0`, `renderHeaderBlock` spans tile the template exactly; `flattenEpicColumns` and the release sections are unchanged — integration tests in `tests/integration/section-layout.test.ts` + updated `empty-states.test.ts` expectations

**Checkpoint**: An activity or task added through any flow renders immediately as an empty header group; removing its last epic keeps it visible; the board file and drag/drop wiring are unaffected

---

## Phase 16: Refine — full-height epic column surfaces (Priority: P3)

**Purpose**: Approved `/speckit.refine` fix — the epic-column container hugged its content (`.usm-release-grid` used `align-items: start`), so a column with fewer stories than the release's tallest column rendered shorter than the row instead of filling it (Figma "Task Column"). FR-069: every epic-column surface fills the full release-row height while the "+ Add story" button stays directly below the last card.

- [x] T033 [US3] Epic column surfaces fill the release row ([FR-069](spec.md)) — `styles.css`: `.usm-release-grid` switches to `align-items: stretch` (the column surface fills the row height; the `.usm-release-grid`, `.usm-epic-column` and `.usm-add-story-btn` comments updated); the "+ Add story" button stays directly below the last card (top-aligned flex column, no bottom pinning); structural CSS assertions updated in `tests/integration/add-story-btn.test.ts` (stretch + a `justify-content: flex-end` regression guard on the column) — verification: tsc + lint + build green; full test suite 889/891 (2 failures pre-existing and unrelated — catalog determinism gate, render-perf budget — proven by re-running both suites with the phase diff stashed); visual confirmation by the user in their running Obsidian instance

**Checkpoint**: Every column in a release row renders at the row's full height; the Add story button stays below the last card; the board file and drag/drop wiring are unaffected

---

## Phase 17: Refine — pan-mode interaction isolation (Priority: P3)

**Purpose**: Approved `/speckit.refine` fix — while Space-panning was active, a left click on an interactive board element (story card, activity/task/epic header) also ran the element's action: the note opened in the split view while the board kept panning (the capture-phase click suppression did not hold in production). FR-070: while pan mode is active, panning is the only board interaction.

- [x] T034 [US10] Pan-mode action isolation ([FR-070](spec.md)) — src/ui/panning.ts: `registerSpacePanning` returns `{ dispose, isPanning }` (the Space-hold state exposed as a predicate) and `contextmenu` joins the capture-phase suppression set; src/obsidian/board-view.ts: `openLink` no-ops while `isPanning()` — an action-time guard covering every click path into the split view (card click, header click, and the double-click gate's deferred single-click, which survives a re-render detaching the suppression target); tests: unit (return shape, `isPanning` lifecycle, contextmenu suppression) + integration `tests/integration/pan-mode-isolation.test.ts` (a card click during pan never opens the note; a gate-armed click is suppressed while Space is held and runs after release; a contextmenu during pan never reaches the card handler — capture-ordering catcher, red-proven by temporarily dropping the flag) — verification: tsc + targeted tests green; full suite 894/896 (the 2 failures pre-existing, proven by stash re-run); lint 0 errors; build OK; production confirmation via quickstart Q10 — PASSED 2026-12-07 on the test-vault CDP instance (`usm-e2e`, automatable leg): card + hierarchy-header clicks and right-click mid-pan open nothing, drag pans both axes, post-release clicks open normally (evidence `e2e/output/q10-pan-isolation.png`; add-level button not rendered on this board, add-story buttons (12) exercised mid-pan and inert — no note created; M10 live-interaction ledger entry awaits the user's judgment)

**Checkpoint**: While Space is held, clicks on cards/headers open nothing and right-clicks show no menu; the board pans; after releasing Space, clicks open normally; the board file and drag/drop wiring are unaffected

---

## Phase 18: Refine — unified gesture-surface hover suppression (Priority: P3)

**Purpose**: User-requested refinement of FR-070 — during Space-panning the interactive board elements still showed hover styling, and a d&d drag left hover noise under the cursor. Unification decision (ponytail review): the pan and d&d suppression closures are NOT duplicated code (session-persistent vs one-shot self-removing, different gates and event sets; pan additionally needs the action-time guard because a gate-deferred click is a timer, not an event) and stay untouched as defense-in-depth; the unified seam is the CSS gesture-surface layer — both gestures already toggle body classes, and `usm-dragging` (set/cleared by the drag engine) previously had no CSS rule at all. One rule keyed on both classes zeroes hit-testing on the map's descendants, so no `:hover` state fires and no stray click/contextmenu lands on board elements while a gesture owns the pointer.

- [x] T035 [US10] Gesture-surface hover suppression ([FR-070](spec.md)) — `styles.css`: single rule `body.usm-pan-active .usm-board-map *, body.usm-dragging .usm-board-map * { pointer-events: none; }`, scoped to descendants so the map container keeps pointer-events for the gesture's own pointerdown/scroll; safety verified: d&d move/up listeners live on document and slot detection is coordinate-based (no `elementFromPoint` anywhere in src), and the rule is added only once a gesture is active (pointerdown on sources fires before the class lands); test: CSS structural assertion in `tests/integration/pan-mode-isolation.test.ts` (both selectors present and descendant-scoped; regression guards against a bare-`*` pointer-events rule under either gesture class) — verification: tsc + targeted tests green; full suite 895/897 (the 2 failures pre-existing); lint 0 errors; build OK; production confirmation via quickstart Q10 steps 5-6

**Checkpoint**: During Space-pan and during a d&d drag no hover styling appears on board elements and hover returns after the gesture; pan and drag still work; after release everything behaves as before

---

## Phase 19: Refine — duplicate naming vs file-name uniqueness (Priority: P2)

**Purpose**: User-reported crash "duplicate name taken: Untitled 2" when duplicating with contents. Root cause: `duplicateTree` planned uniqueness from frontmatter **titles** while `createNote` enforces file-**name** uniqueness — a note whose title differs from its file name (the add flow writes title "Untitled" into `Untitled.md` / `Untitled 2.md`) let the plan collide with an existing FILE, so the copy crashed mid-flow and left unlinked orphans. Fix: the planning set now seeds each sibling's title AND file name (plus the board file's own name) — `folderNoteNames` replaces `folderNoteTitles`; the planning loop also blocks each candidate's sanitized name (`taken.add(name)`), closing the in-run sanitize-divergence class; and the create pass refuses the whole duplicate with cleanup — the copies made so far are trashed via the existing `deleteNote` helper instead of being orphaned. Residual collisions (a title whose sanitized form hits an existing file, cross-file sanitize, case-insensitive filesystems) end in refusal-without-overwrite, never a crash-onto-existing.

- [X] T036 [US7] Duplicate naming vs file-name uniqueness ([FR-045](spec.md), [E-10](data-model.md)) — `src/obsidian/board-view.ts`: `folderNoteTitles` → `folderNoteNames` (seed every sibling's title AND basename + the board file's own basename), `taken.add(sanitizeFileName(title))` in the planning loop, try/catch around the create pass trashing the `created` copies via `deleteNote` before re-throw; tests: two integration tests in `tests/integration/duplicate-flow.test.ts` (reproducer: epic with children titled "Untitled" in `Untitled.md`/`Untitled 2.md` copies onto `Epic 2`/`Untitled 3`/`Untitled 4`, board list intact, no console.error; refuse-path: child "A/B 1" whose sanitized name hits existing `AB 2.md` refuses and the copy made before refusal is trashed — both assert vault state + a console.error spy, not "no throw", since the error is swallowed at all six call sites) — verification: targeted 16/16 green (both new tests proven red on the old code for the predicted reasons); tsc + esbuild build OK; lint 0 errors (the two board-view warnings are pre-existing, lines 1139/1392); full suite 898/899 (the 1 failure is the pre-existing catalog-residue check, unrelated)

- [X] T037 — Manual verification: duplicate-with-contents dodges title≠file-name collisions and refuses residual collisions without orphans
  - Mode: automatable
  - Skill: `usm-e2e` (environment preparation + ad-hoc inspection).
  - Fixture: ad-hoc board `test-vault/Dup E2E.md` (deleted after the run; not a committed fixture) — epic `DupE2E Epic.md` with two stories titled "Dup Untitled" in `Dup Untitled.md`/`Dup Untitled 2.md`, and epic `DupE2E REpic.md` with a story titled "A/B 1" in `Dup Src.md` beside an existing `AB 2.md`.
  - Checklist: update `specs/003-board-editing/checklists/manual-validation.md`, scenario M13 (status + evidence + one-line observation).
  - Expected: the reproducer duplicate creates `Dup Epic 2`/`Dup Untitled 3`/`Dup Untitled 4` with the board list contiguous and originals untouched; the refuse duplicate refuses with "USM: duplicate name taken: AB 2" and leaves no orphan (T036, FR-045, E-10).
  - Verification: run on the debuggable instance with build `a5dfe02` — both legs pass; evidence `e2e/output/M13-duplicate-title-vs-filename.png` + evals `e2e/output/m13-*.js`; fixtures hard-deleted, working tree back to its pre-run state.

**Checkpoint**: Duplicating an object with contents whose child titles differ from their file names succeeds — copies land on free names, the board list stays intact, originals are untouched; a duplicate that cannot find a free name fails with an error, leaves no orphan copies, and never overwrites

---

## Phase 20: Refine — drag ghost opacity 45% (Priority: P3)

**Purpose**: User-reported: the drag ghost (the clone following the cursor) is hard to see at 30% opacity. Fix: `.usm-drag-ghost` in `styles.css` raises to `opacity: 0.45`; the move-mode source dimming (`.usm-drag-source--ghosted`, 0.3, FR-007) and the copy-mode original (full opacity, FR-008) stay unchanged. Live e2e verification on the test vault exposed a latent specificity bug: `beginDrag` dims the source *before* `applyGhost` clones it, so the ghost inherited `usm-drag-source--ghosted` — its 0.3 rule comes later in the sheet and silently overrode the ghost's 0.45 on every move drag (invisible while both values were 0.3). Fix: `applyGhost` strips the inherited class from the clone; regression test added (red before the fix, green after).

- [X] T038 [US1] Refine — drag ghost opacity 30% → 45% ([FR-007](spec.md), [FR-008](spec.md), [E-09](data-model.md)) — `styles.css`: `.usm-drag-ghost` `opacity: 0.45` + comment; `src/ui/drag-drop.ts`: `applyGhost` removes the inherited `usm-drag-source--ghosted` class from the ghost clone (latent specificity bug caught by live verification — the 0.3 source-dimming rule outranked the 0.45 ghost rule on move drags); tests: `tests/unit/drag-drop.test.ts` regression test asserts the ghost clone does not carry the dimming class while the source still does (proven red on the unfixed code); SSOT synced: spec.md FR-007/FR-008 + duplicate story, quickstart.md Q1, research.md R-02, tasks.md T008 — verification: targeted drag-drop suite green (20/20), build + install into the test vault, live probe on the debuggable instance: computed ghost opacity **0.45**, source 0.3 (dimmed), Escape cancels cleanly — evidence `e2e/output/m3-ghost-45-fixed-eval.json`; the design-system catalog page still embeds the old rule and is refreshed by the next `usm-figma-sync` run (regenerating it here would drop Figma metadata — `.cache/` is empty)

**Checkpoint**: During move and copy drags the ghost at the cursor renders at 45% opacity; the move-mode source stays dimmed at 30% and the copy-mode original at full opacity; the 003 spec docs, quickstart and research carry no stale 30% ghost references

---

## Phase 21: Refine — drag auto-scroll zones confined to the board area (Priority: P3)

**Purpose**: User-reported: the drag & drop auto-scroll activation zones were anchored to the window/screen edge, so with a side panel open the bands sat over the panel and the board could not auto-scroll from its own visible area. Fix: zones anchor to the scroll region's viewport-clipped rect (`.usm-board-map`, the container filling the view's `view-content` area); band per axis = `min(60px cap, 10% × region dimension)`; strict pointer containment (over a panel = neutral); window-viewport fallback when no scroll container exists; geometry re-resolved per frame. Four regression tests (side panel, proportional shrink, 60px cap, viewport clipping/degenerate region) proven red on the unfixed window-anchored engine, green after.

- [x] T039 [US1] Refine — auto-scroll zones anchored to the board area, not the window edge ([FR-010](spec.md), [E-09](data-model.md)) — `src/ui/drag-drop.ts`: `AUTO_SCROLL_EDGE_PCT` (0.1) added, `AUTO_SCROLL_EDGE` re-documented as a cap, pure helpers `scrollBounds`/`edgeDirection`, `autoScrollStep` rewritten (per-frame region rect clipped to the viewport, band `min(cap, 10%·dim)`, strict containment); tests: `tests/unit/drag-drop.test.ts` — four zone regression tests (proven red before the fix) + the window-fallback test kept green under the uniform formula; SSOT synced: spec.md FR-010 + Edge Cases (side-panel bullet), research.md R-02 (Decision + Rationale), data-model.md E-09, quickstart.md Q3 — verification: targeted drag-drop suite green (24/24), full suite 904/904, build + lint clean; live side-panel verification: M14 PASS (test-vault, sidebar + split pane open — region inset from window, in-band activation with real 194px scroll, neutral over the panel; user live-drag confirmed; see [checklists/manual-validation.md](checklists/manual-validation.md) M14)

**Checkpoint**: With a side panel open, auto-scroll engages at the board area's edge (not the screen edge) and dragging over the panel is neutral; the 003 spec docs, quickstart and research carry no window-edge auto-scroll claims

---

## Phase 22: Refine — drag ghost stays glued to the cursor through auto-scroll (Priority: P3)

**Purpose**: User-reported: during drag & drop with auto-scroll the ghost desynced from the cursor — the source element's viewport rect shifts as the board scrolls, and `syncGhost` recomputed the grab offset from that LIVE rect on every pointermove, so the scroll delta leaked into the ghost position and froze as a permanent offset once the cursor left the activation band. Fix: the grab offset is captured once at drag begin (from the begin rect `applyGhost` already receives) and reused frozen; `syncGhost` never reads the live source rect — auto-scroll, source detachment and mid-drag re-renders cannot desync it, and the ghost re-glues instantly on cursor re-entry. One regression test (ghost glued under source-rect movement: initial glue → unchanged after rect shift → re-glued on cursor return) proven red on the unfixed engine, green after.

- [x] T040 [US1] Refine — drag ghost glued to the cursor through auto-scroll ([FR-007](spec.md), [FR-008](spec.md)) — `src/ui/drag-drop.ts`: `grabDX`/`grabDY` captured in `applyGhost` from the begin rect and reused frozen in `syncGhost`, the live `getBoundingClientRect()` read dropped; tests: `tests/unit/drag-drop.test.ts` — one ghost-glue regression test (proven red before the fix); SSOT synced: spec.md Edge Cases (ghost-glue bullet), research.md R-02 (Decision), data-model.md E-09, quickstart.md Q3 — verification: targeted drag-drop suite green (25/25), full suite 905/905, build + lint clean; live verification: M15 PASS (test-vault — ghost−cursor delta constant across scroll frames, re-glue on re-entry; user live-drag confirmed; see [checklists/manual-validation.md](checklists/manual-validation.md) M15)

**Checkpoint**: During a drag with auto-scroll the ghost stays glued to the cursor (frozen grab offset) — no drift while the board scrolls, no permanent offset after cursor re-entry; the 003 spec docs, quickstart and research carry no ghost-desync claims

---

## Phase 23: Refine — exiting an inline edit consumes the trailing click (Priority: P3)

**Purpose**: User-reported: while inline editing was active, clicking another interactive object — with the intention of only exiting the edit — also triggered that object's action (e.g. clicking another card opened that card's editor). Root cause: `click` is a separate synthesized event — the capture-phase `pointerdown` suppressor commits and stops the press, but cancelling `pointerdown` does not cancel the click that follows, so the trailing click still reached the board's handlers (card gate → open-note / double-click rename). Fix: after the outside-press commit, a one-shot document-capture click suppressor swallows the click completing the exiting press (stopPropagation + preventDefault + self-removal, 300 ms cleanup timeout), mirroring the drag engine's trailing-click suppression; clicks inside the field are untouched. Two regression tests (unit: the trailing click never reaches a board listener + inside-input clicks pass through; integration: a full press on a second card only exits the edit, with the board tree attached to `document.body` so the document-capture listener receives the press) proven red on the unfixed module.

- [X] T041 [US5] Refine — exiting an inline edit triggers no other board interaction ([FR-033](spec.md), [FR-035](spec.md), [E-08](data-model.md)) — `src/ui/inline-edit.ts`: `onPointerDown` registers a one-shot document-capture click suppressor after the outside-press commit (module header comment corrected to the consumption contract); tests: `tests/unit/inline-edit.test.ts` — trailing-click consumption + inside-input pass-through guard, `tests/integration/inline-rename.test.ts` — reported-scenario regression (both proven red before the fix); SSOT synced: spec.md FR-035 + US5 acceptance scenario 4 — verification: targeted suites green (21/21), full suite 907/907, build + lint clean (0 errors)

**Checkpoint**: While an inline edit is active, the click completing an outside press only ends the edit — no linked note opens, no other object's editor opens, no add flow fires; inside-field clicks (caret placement) unaffected; the 003 spec carries the consumption clause in FR-035 and acceptance scenario 4

---

## Phase 24: Refine — inline edit leaves the board inert (no hover affordances) (Priority: P3)

**Purpose**: User-reported: while inline editing was active, hover affordances on all other board elements kept firing (card border accents, hover-revealed add buttons, header-link backgrounds, pointer cursors), suggesting those elements were interactive even though the edit suppresses every interaction except exiting. Root cause: no state hook existed for inline edit — the repo already owns the exact mechanism for the other two board modes (Space-pan, d&d): a body-class hook plus `pointer-events: none` on `.usm-board-map` descendants (the FR-070 gesture surface). Fix: the session adds `usm-inline-editing` to `<body>` at start and removes it in `teardown()` (the single chokepoint every terminal path passes through); CSS turns every map descendant except the editor inert (the input keeps `pointer-events: auto` — the property is inherited, so the exemption must be explicit). Lifecycle hygiene folded in: inline-edit sessions were fire-and-forget, so the view now retains the active session and disposes it wherever the board DOM is torn down (`renderMap`, `cleanupRender`, `onClose`, the `render()` null-file branch — mirroring the `pan?.dispose()` precedent, plus a defensive dispose before each re-assignment); mid-edit teardown discards the edit with no write, retiring the pre-existing zombie session that committed a stray write on the next press anywhere. Seven tests (unit: class lifecycle presence-first on commit / Escape / destroy; integration: close, live-update re-render and unload leak guards + a static CSS rule assertion with a bare-`*` regression guard) proven red on the unfixed module.

- [x] T042 [US5] Refine — inline edit leaves the board inert while editing ([FR-035](spec.md), [E-08](data-model.md)) — `src/ui/inline-edit.ts`: body class `usm-inline-editing` added at session start, removed in `teardown()`; `src/obsidian/board-view.ts`: `inlineEditSession` retained at both `startInlineEdit` call sites (defensive dispose before each re-assignment), disposed at every board-DOM teardown site (`renderMap()`, `cleanupRender()`, `onClose()`, the `render()` null-file branch); `styles.css`: FR-035 inert rule pair (scoped `pointer-events: none` excluding `.usm-inline-edit` + explicit `auto` exemption) after the FR-070 gesture-surface rule; tests: `tests/unit/inline-edit.test.ts` (3 class-lifecycle cases, presence-first) + `tests/integration/inline-rename.test.ts` (3 leak guards + static CSS assertion; both files' cleanup hooks reset the class) — proven red before the fix; SSOT synced: spec.md FR-035 + US5 acceptance scenario 7, data-model.md E-08 discard paths — verification: targeted suites green (28/28), full suite 914/914, build + lint clean (0 errors)

**Checkpoint**: While an inline edit is active, no other board element shows a hover affordance (highlights and pointer cursors read as inert) and the editor stays fully interactive; affordances resume on every end path (commit, Escape, outside press, destroy) and on view close / re-render / file unload; the 003 spec carries the hover clause in FR-035 and acceptance scenario 7

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 — BLOCKS all user stories
- **User Stories (Phase 3+)**: All depend on Phase 2 completion
  - US1, US2, US3, US4 (P1) can proceed in parallel once Phase 2 completes — in practice they share src/ui/board-renderer.ts, so implement sequentially in priority order (P1 → P2 → P3)
  - US5, US6, US7, US8 (P2), US9 (P3): after Phase 2; US9 depends on US3's addition flows (T017–T019); US4 depends on US5/US6/US7 for its Rename/Duplicate/Delete menu actions (T021/T022/T024)
  - US11 (P3): after US1 + US3 + US6 + US7 (all write paths) — verifies the single-owner pipeline end-to-end
- **Polish (Phase 14)**: Depends on all desired user stories being complete
- **Refine (Phase 15)**: Independent of Phase 14 — the empty-group rendering fix (FR-068) is offline-complete and commits separately
- **Refine (Phase 16)**: Independent of Phase 14 — the full-height column surface fix (FR-069) is offline-complete and commits separately
- **Refine (Phase 17)**: Independent of Phase 14 — the pan-mode isolation fix (FR-070) is offline-complete and commits separately

### User Story Dependencies

- **User Story 1 (P1)**: After Phase 2 — No dependencies on other stories
- **User Story 2 (P1)**: After Phase 2 — No dependencies on other stories
- **User Story 3 (P1)**: After Phase 2 — No dependencies on other stories
- **User Story 4 (P1)**: After Phase 2 — Edit and Add-release actions are independent (T009, T019); Rename/Duplicate/Delete depend on US5/US6/US7 (T021/T022/T024)
- **User Story 5 (P2)**: After Phase 2 (reuses the foundational inline editor T007) — No dependencies on other stories
- **User Story 6 (P2)**: After Phase 2 (reuses the foundational dialog module T010) — No dependencies on other stories
- **User Story 7 (P2)**: After Phase 2 (reuses the foundational dialog module T010 and the foundational drag & drop engine T008) — No dependencies on other stories
- **User Story 8 (P2)**: After Phase 2 (reuses the foundational split-view module T009) — No dependencies on other stories
- **User Story 9 (P3)**: After Phase 2 AND after US3 (T017–T019) — renders empty-state buttons wired to the addition flows
- **User Story 10 (P3)**: After Phase 2 — No dependencies on other stories
- **User Story 11 (P3)**: After US1 + US3 + US6 + US7 — verifies every write path goes through the single-owner formatting pipeline

### Within Each User Story

- Domain logic tests (Phase 2 and T023) are written FIRST and MUST FAIL before implementation
- Implementation of each story follows its specification's acceptance scenarios
- Story complete before moving to the next priority

### Parallel Opportunities

- All Phase 2 tasks marked [P] can run in parallel (T002, T003, T004, T007, T008, T009, T010, T011) once Phase 1 completes
- Once Phase 2 completes, US1–US8 can be started by different developers in parallel — with the caveat that US1/US2/US3/US9 and US5/US8 all touch src/ui/board-renderer.ts, so sequential implementation in priority order avoids file conflicts
- Within a story, pure domain tasks marked [P] can run in parallel

---

## Parallel Example: Phase 2 (Foundational)

```bash
# Launch all independent pure/adapter modules together:
Task: "Implement the board-file module — src/domain/board-file.ts"
Task: "Implement note templates — src/domain/templates.ts"
Task: "Rework the grid model — src/domain/board-model.ts + src/domain/types.ts"
Task: "Implement the inline editor — src/ui/inline-edit.ts"
Task: "Implement the drag & drop engine — src/ui/drag-drop.ts"
Task: "Implement the split view — src/ui/split-view.ts"
Task: "Implement the confirmation dialogs — src/ui/dialogs.ts"
Task: "Extend the English labels and styles — src/ui/en.ts + styles.css"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1 — story/epic/task/activity drag & drop
4. **STOP and VALIDATE**: Test User Story 1 independently
5. Deploy/demo if ready

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add US1 (drag & drop, stories + epics + tasks + activities) → Test → this is the MVP
3. Add US2 (release move) + US3 (add objects) → Test → P1 complete (US4's Edit works here too)
4. Add US4 (context menu) → Test → P1 surface complete; Rename/Duplicate/Delete actions complete with US5–US7
5. Add US5–US8 (rename, delete, duplicate, split-view) → Test each → P2 complete
6. Add US9–US11 (empty states, panning, formatting verification) → Test → P3 complete
7. Polish phase → quickstart Q1–Q11 → release

### Parallel Team Strategy

With multiple developers:

1. Team completes Phase 1 + Phase 2 together
2. Once Phase 2 is done:
   - Developer A: User Story 1 + User Story 2 (drag & drop)
   - Developer B: User Story 3 + User Story 4 (additions + context menu)
   - Developer C: User Story 5–US8 (rename, delete, duplicate, split-view) + US9–US11
3. Stories complete and integrate independently — note the shared renderer (src/ui/board-renderer.ts) and sequence in priority order if files conflict

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story is independently completable and testable
- Domain logic tests (Phase 2: board-file, templates, board-model; Phase 9: duplicate) are written and FAIL before implementation
- Commit per phase (one commit at each phase's checkpoint, after all of the phase's tasks are checked off)
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence

---

## Appendix: data-model.md field citations

- [E-01](#e-01) Board note: interleaved body list (display order) + user notes preserved byte-for-byte + usm-object flag validation — used by T002, T006, T022, T028
- [E-02](#e-02) Story note: relations are wikilinks (epic/task/release required for placement; activity derived) + title cascade — used by T003, T005, T017, T021, T024
- [E-03](#e-03) Release note: flag + no relations + body order = row order — used by T003, T004, T016, T019
- [E-04](#e-04) Activity note: flag + no relations; order the header nesting (columns derive from epic notes; childless activities materialize as empty groups, FR-068) — used by T003, T004, T015, T031
- [E-05](#e-05) Task note: flag + `activity` parent relation + body order (epics linked after it; childless tasks nest under their parent activity as empty groups, FR-068) — used by T003, T004, T018, T031
- [E-06](#e-06) Epic note: flag + `task` parent relation; body order determines column order — used by T003, T004, T018, T013
- [E-07](#e-07) Board link list: kind ('story'|'release'|'activity'|'task'|'epic'), targetPath, displayText, isBroken, index — used by T002, T004, T005, T012, T017, T028
- [E-08](#e-08) Inline edit state — used by T007, T021
- [E-09](#e-09) Drag session — used by T008, T012, T013, T014, T015, T016, T024
- [E-10](#e-10) Duplicate naming — used by T023, T024
- [R-01](#r-01) Split-view decision — used by T009, T020, T025
- [R-06](#r-06) Delete semantics — used by T022
- [R-07](#r-07) Context menu — used by T020
- [R-14](#r-14) Space-panning — used by T027

<!-- anchors -->
<a id="e-01"></a><a id="e-02"></a><a id="e-03"></a><a id="e-04"></a><a id="e-05"></a><a id="e-06"></a><a id="e-07"></a><a id="e-08"></a><a id="e-09"></a><a id="e-10"></a><a id="r-01"></a><a id="r-06"></a><a id="r-07"></a><a id="r-14"></a>
