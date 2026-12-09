# Feature Specification: Board Editing & Interactions

**Feature Branch**: `003-board-editing`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description — drag & drop movement/reorder of stories, epics, tasks, activities, and releases (with children); adding new objects (story / epic / task / activity / release) via buttons, empty states, and context menus; inline rename (context menu + double-click); delete with children dialog; duplication (context menu + drag & drop + Alt/Option); split-view editing (left = board, right = Markdown editor); context menus; empty states; Space-panning; a single board-Markdown formatting module that preserves user notes.

## Clarifications

### Session 2026-11-27

- Q: How should the board file body represent hierarchy notes — a single interleaved ordered list, or a two-section body? → A: Single interleaved ordered list — hierarchy notes (releases, activities, tasks, epics) and story links interleaved in display order (one flat list).
- Q: How should existing 001-era boards be handled? → A: No migration, no legacy support — early development (no users), the board format is rewritten as a clean break; legacy story-only/text-attribute files are unsupported and require rebuilding.
- Q: For the "user order" sorting option, should it govern stories only, both axes, or all levels — and should it extend or replace the existing usm-release-order attribute? → A: All levels — body order is the display order everywhere (stories, epics, tasks, activities, releases); usm-release-order is removed entirely (clean break, early development).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Move stories, epics, tasks and activities with drag & drop (Priority: P1)

The user has a populated board and wants to reorder stories within their column, move a story across columns (to a different epic/task/activity), move it across rows (to a different release), or rearrange the column structure itself. They drag an object; the original drops to 30% opacity in place (epics/tasks/activities and their child stories move together as a unit), a ghost copy appears at the cursor, and a 3px purple accent line/border highlights the target slot under the cursor. On drop, the object appears in the new slot and the board file is updated to match.

**Why this priority**: Reordering/moving is the primary way users arrange a story map; without it, the board is read-only.

**Independent Test**: Create a board with 4+ releases, 3+ activities with 2+ tasks and 2+ epics in each, and stories in each; drag a story between two releases, between two columns, and within one column; drag an epic to a different task/activity, a task to a different activity, and an activity to a new position — verifying that the dragged object and all of its children (stories, epics, tasks) move together and the board file reflects the change.

**Acceptance Scenarios**:

1. **Given** a board with multiple releases, **When** a story is dragged between two release sections and dropped, **Then** the story appears in the new release section and the board file is updated to reflect the new release assignment.
2. **Given** a board with multiple columns, **When** a story is dragged between two epic columns and dropped, **Then** the story appears in the target column and the board file is updated.
3. **Given** several stories in the same column, **When** a story is dragged within the column and dropped between two other stories, **Then** the story appears in the new position (user-defined order changes).
4. **Given** an epic with child stories, **When** the epic is dragged to a different task/activity (or reordered within the same task) and dropped, **Then** the epic and all of its child stories move together, the epic's `task` relation updates to the new parent, the child stories' `task` relations and derived `activity` update to the new parent context, and the board file is updated to reflect the new parent relationships.
5. **Given** a task with child epics and stories, **When** the task is dragged to a different activity and dropped, **Then** the task, its epics and all of its stories move together, the task's `activity` relation updates to the new parent, the child stories' `activity` relations (and any stored optional `activity` wikilinks) update to the new parent context, and the board file is updated to reflect the new activity assignment.
6. **Given** an activity with child tasks, epics and stories, **When** the activity is dragged to a new position and dropped, **Then** the activity and all of its child objects move together, and the board file is updated.
7. **Given** an object is being dragged, **When** the cursor approaches the board edge, **Then** the board auto-scrolls in the cursor direction (visible/smooth, not instant).
8. **Given** an object is being dragged and the cursor is over a drop slot, **When** it is hovered, **Then** a 3px purple accent line/border highlights the slot and a ghost copy of the object is shown at the cursor.
9. **Given** a broken-link story card, **When** it is hovered or attempted to be dragged, **Then** it cannot be dragged (it may still be deleted or edited; the edit path degrades gracefully).

---

### User Story 2 - Move releases vertically (Priority: P1)

The user grabs the title bar of a release and drags it up/down the board; the whole release row — the release content, all child stories, their order and their assignment to activities/tasks/epics/release — moves with it, preserving everything. The drag handle is the release title bar, excluding interactive elements (e.g. buttons) that may be added later.

**Why this priority**: The release row is the primary vertical axis of the map; it is the most common way users reorganize it.

**Independent Test**: Create a board with 3+ releases and stories in each; drag a release between two other releases and verify the whole row, including stories, order, and assignments, follows.

**Acceptance Scenarios**:

1. **Given** a board with 3+ releases, **When** a release title bar is dragged between two other release sections and dropped, **Then** the release appears in the new position and the entire content (all stories) moves with it, keeping each child's order and its assignment to activities/tasks/epics/release.
2. **Given** a release is being dragged, **When** the title bar's interactive elements (e.g. buttons) are hovered, **Then** the drag does not start from those elements.

---

### User Story 3 - Add new objects (Priority: P1)

The user adds new objects from the board UI:

- **Story**: via the full-width "+ Add story" button rendered directly below the cards in each epic-column container; each button adds a story to the column it belongs to and the release section it belongs to. A new story file is created per the story template, filled with the epic/task/activity/release relations; the link is added to the board file; and the new story immediately enters inline title editing.
- **Epic / Task / Activity**: via a context menu on the object, an "Add" empty-state button, or the hover/focus "+" button on the right side of the object; the new object is inserted directly to the right of the object it was triggered on. The md file is created with the hierarchy relations; the link is added to the board file; and the new object immediately enters inline title editing.
- **Release**: via the "+ Add release" button below the last release (left-aligned) or via the context menu on a release title bar; the new release is appended at the end (button) or created directly below the release whose menu was opened. The md file is created with the relations (where applicable); the link is added to the board file; and the new release immediately enters inline title editing.

After each addition, the viewport scrolls (visibly, smoothly — not instantly) so the inline-edit field is visible in the viewport.

**Why this priority**: Without creation, users can never build a board from scratch.

**Independent Test**: Create an empty board; add the first release; add activities, tasks, epics, and stories; verify each new object appears with a template-filled md file, the link is added to the board file, inline editing starts, and the viewport scrolls so the edit field is visible.

**Acceptance Scenarios**:

1. **Given** a board with releases and columns, **When** the user clicks "+ Add story" in an epic column, **Then** a new story file is created with the correct epic/task/activity/release relations, the link is added to the board file, the new card appears in the correct column and release section, and inline title editing starts.
2. **Given** a board with a task, **When** the user clicks the "+" button on the task's right side (hover/focus), **Then** a new task is inserted directly to the task's right in the same activity and release, its md file is created with the relations, the link is added to the board file, and inline title editing starts.
3. **Given** a board with releases, **When** the user clicks "+ Add release" below the last release, **Then** a new release is appended at the end, its md file is created, the link is added to the board file, and inline title editing starts.
4. **Given** the context menu on a release title bar, **When** the user chooses the release-creation action, **Then** a new release is created directly below that release (not appended at the end).
5. **Given** any addition action completes, **When** the edit field is not yet visible, **Then** the viewport scrolls (visibly, not instantly) until the edit field is inside the viewport.

---

### User Story 4 - Context menu on all object types (Priority: P1)

The user right-clicks (two-finger click on macOS touchpad, press-and-release on iOS/iPadOS, Android standard long-press) an object on the board and gets the context menu for its type:

- **Story**: Edit — opens the native Markdown editor of the file in the side-by-side layout (right pane); Rename; Duplicate — copies the story with an incremented numeric suffix, same epic/task/activity, user order directly adjacent to the original; Delete — deletes the note per Obsidian conventions and removes the link (the story disappears from the board).
- **Epic / Task / Activity**: Edit; Rename; Duplicate — copies with an incremented numeric suffix, same relations, user order directly to the right of the original, with a children-confirmation dialog (Duplicate empty / Duplicate with contents / Cancel); Delete — with a children-confirmation dialog (Delete with contents / Delete but keep contents / Cancel).
- **Release**: Edit; Add release (see User Story 3); Rename; Duplicate — same relations, direct below the original, with a children-confirmation dialog; Delete — with a children-confirmation dialog.

**Why this priority**: The context menu is the primary control surface for all the interaction features; it is the entry point to nearly everything else in the feature.

**Independent Test**: Right-click a story, an epic, a task, an activity, and a release; verify each menu contains the specified actions. The Edit and Add release menu actions are independently testable at P1: Edit opens the file in the side-by-side layout's right pane (User Story 8); Add release creates a release directly below the source (User Story 3, FR-024/025). The Rename, Duplicate and Delete menu actions depend on the US5/US6/US7 flows and are verified once those phases are complete.

**Acceptance Scenarios**:

1. **Given** a story card, **When** the user right-clicks it, **Then** the menu shows Edit, Rename, Duplicate, Delete.
2. **Given** an epic/task/activity, **When** the user right-clicks it, **Then** the menu shows Edit, Rename, Duplicate, Delete (and creation).
3. **Given** a release title bar, **When** the user right-clicks it, **Then** the menu shows Edit, Add release, Rename, Duplicate, Delete.
4. **Given** the menu's Edit action, **When** it is clicked, **Then** the file opens in the side-by-side layout's right pane (see User Story 8).

---

### User Story 5 - Inline rename (Priority: P2)

The user renames an object via the context menu or double-click (with a debounce to distinguish a single click from a double-click — e.g. by waiting out the second click briefly). The rename happens inline in the object on the board. While editing, keyboard shortcuts that affect deletion (Backspace/Delete), panning (Space), and other board-level shortcuts are disabled. On Enter, the md file's title and content are updated and the board re-renders; on click-outside the name is saved; on Escape the edit is cancelled with no save. If the edit field is outside the viewport, the board scrolls visibly (not instantly) until the field is visible.

**Why this priority**: Inline rename is the fastest way to name objects; it is required for the full-fidelity board to be usable day-to-day.

**Independent Test**: Double-click a story/epic/release; type a new name; press Enter and verify the md file is updated and the board reflects the change; cancel with Escape and verify no write occurs; click outside and verify the save occurs.

**Acceptance Scenarios**:

1. **Given** a story card, **When** the user double-clicks it, **Then** inline editing starts and the subsequent single-click path does not fire a duplicate action (debounce).
2. **Given** inline editing is active, **When** the user presses Enter, **Then** the md file's title and content are updated and the board re-renders with the new name.
3. **Given** inline editing is active, **When** the user presses Escape, **Then** the edit is cancelled and no write occurs.
4. **Given** inline editing is active, **When** the user clicks outside the field, **Then** the new name is saved and no other board interaction is triggered (the clicked object neither opens nor starts editing).
5. **Given** the edit field is outside the viewport, **When** inline editing starts, **Then** the viewport scrolls visibly until the field is visible.
6. **Given** inline editing is active, **When** the user presses Space or Backspace, **Then** neither panning nor deletion is triggered.
7. **Given** inline editing is active, **When** the user hovers any other board element, **Then** no hover affordance appears (no highlight, no pointer cursor) — the element reads as inert until the edit ends.

---

### User Story 6 - Delete with children-confirmation (Priority: P2)

The user deletes an object via the context menu; when the object has children (Epic, Task, Activity, Release), a dialog asks whether the children should be deleted or moved to Unassigned: Delete with contents / Delete but keep contents / Cancel. Story deletion (no children) proceeds directly, deleting the note per Obsidian conventions and removing the link — the story disappears from the board.

**Why this priority**: Safe deletion is a critical trust feature; a mis-delete of a whole release must never happen silently.

**Independent Test**: Delete a story (no dialog); delete an epic with stories and confirm the dialog lists both options; verify the resulting md files and board file reflect the chosen outcome.

**Acceptance Scenarios**:

1. **Given** a story, **When** the user chooses Delete, **Then** the story note is deleted (per Obsidian file-management conventions) and the link is removed from the board file; no dialog appears.
2. **Given** an epic with 5 stories, **When** the user chooses Delete, **Then** a dialog asks about the children; choosing "Delete with contents" deletes the epic and its stories; choosing "Delete but keep contents" deletes the epic but moves the stories to Unassigned.
3. **Given** a release with stories, **When** the user chooses Delete, **Then** the dialog offers the same two options; choosing "Delete but keep contents" clears the release attribute of the stories (moving them to the Unassigned release section).

---

### User Story 7 - Duplicate with children-confirmation (Priority: P2)

The user duplicates an object via the context menu or drag & drop with Alt/Option (respecting the drag & drop rules: 45% opacity ghost, 3px accent highlight, auto-scroll). For objects with children (Epic, Task, Activity, Release), a dialog asks whether the children should also be copied or an empty object should be created: Duplicate empty / Duplicate with contents / Cancel.

**Why this priority**: Duplication is a high-value productivity feature that avoids manual copy-paste.

**Independent Test**: Duplicate a story via the menu and verify the copy appears adjacent to the original with the same relations and an incremented suffix; duplicate an epic via drag & drop + Alt and verify the dialog appears; choosing "Duplicate with contents" copies the stories; choosing "Duplicate empty" copies only the epic.

**Acceptance Scenarios**:

1. **Given** a story, **When** the user chooses Duplicate from the menu, **Then** a copy appears directly adjacent to the original, with the same epic/task/activity, and the same release, with an incremented numeric suffix.
2. **Given** an epic with 5 stories, **When** the user chooses Duplicate, **Then** a dialog appears and the two options are Duplicate empty and Duplicate with contents; choosing either copies accordingly.
3. **Given** a release, **When** the user drags it with Alt/Option and drops between two other releases, **Then** the copy appears directly below the original (or at the drop position) with the same relations and preserved content.

---

### User Story 8 - Edit the file in a side-by-side layout (Priority: P2)

The user clicks an object (or chooses Edit in the context menu); the view switches to a side-by-side horizontal layout — left: the board, right: the native Markdown editor for that file. If the split view is already active, the file opens as a new tab in the right pane.

**Why this priority**: Editing in place beside the board is the central "application" experience; it makes the board a real tool.

**Independent Test**: Click a story card; verify the view splits horizontally with the board on the left and the story's md file on the right; click an epic; verify the epic's file opens as a new tab on the right pane when the split is already active.

**Acceptance Scenarios**:

1. **Given** the board in map view, **When** the user clicks a story card, **Then** the view switches to the side-by-side layout with the board on the left and the story's md file in the right pane.
2. **Given** the split view is already active, **When** the user clicks another object, **Then** the file opens as a new tab in the right pane.

---

### User Story 9 - Empty states (Priority: P3)

When the board has no Activity, a "+ Add activity" button appears at the position of the first Activity; when an Activity has no Task, a "+ Add task" button appears at the position of the first Task; when a Task has no Epic, a "+ Add epic" button appears at the position of the first Epic; when there are no Releases, the "+ Add release" button is visible at the position of the first Release (and the button moves below the last release once one is created).

**Why this priority**: Empty states make the board usable from a blank start; they are polish on top of the core interactions.

**Independent Test**: Create an empty board; verify the "+ Add release" button appears; create a release; verify the button moves below the last release; verify the "+ Add activity" button appears when the board has no activity, and so on for tasks and epics.

**Acceptance Scenarios**:

1. **Given** a board with no Activity, **When** the board renders, **Then** the "+ Add activity" button appears at the position of the first Activity.
2. **Given** an Activity with no Task, **When** the board renders, **Then** the "+ Add task" button appears at the position of the first Task.
3. **Given** a Task with no Epic, **When** the board renders, **Then** the "+ Add epic" button appears at the position of the first Epic.
4. **Given** a board with no Release, **When** it renders, **Then** the "+ Add release" button appears at the position of the first Release and moves below the last release after one is created.

---

### User Story 10 - Pan the board with Space (Priority: P3)

The user holds Space and drags; the cursor changes to a grab cursor and the board pans in both axes (like Figma/Illustrator).

**Why this priority**: Panning with Space is a standard board-canvas interaction; it is polish but high-value.

**Independent Test**: Hold Space; drag on the board; verify the cursor becomes a grab cursor and the board pans in both axes; release the Space key and verify panning stops.

**Acceptance Scenarios**:

1. **Given** the board, **When** the user holds Space, **Then** the cursor changes to a grab cursor.
2. **Given** the grab cursor, **When** the user drags, **Then** the board scrolls in both axes.
3. **Given** panning is active, **When** the user releases Space, **Then** panning stops.
4. **Given** pan mode is active (Space held), **When** the user left-clicks a story card or a hierarchy header — or right-clicks an object — **Then** only the panning runs: no note opens, no context menu appears; after releasing Space, clicks work again.
5. **Given** pan mode is active (Space held) or a drag & drop drag is in progress, **When** the pointer moves over a story card or hierarchy header, **Then** no hover styling appears on board elements; hover states return after the gesture ends.

---

### User Story 11 - Board-Markdown formatting module (Priority: P3)

One module owns all formatting and ordering of the board file's content: it arranges the links to all objects and any user notes to keep the file ordered and readable. When a new object is added, the module re-writes the link structure (order, groups, positioning) so the file stays organized. Critically, the module MUST NOT overwrite or delete the user's notes outside the link structure of the board (e.g. headers, free-form text, comments).

**Why this priority**: Keeping the board file clean and stable makes the plugin trustworthy; it is a quality and portability requirement.

**Independent Test**: Add objects, reorder with drag & drop, delete objects — in each case the board file reflects the final structure and the free-form user notes above/below the link list are byte-for-byte preserved.

**Acceptance Scenarios**:

1. **Given** a board file with a user header above the link list, **When** the user adds or moves an object, **Then** the header text is preserved byte-for-byte and the link list is re-ordered correctly.

---

### Edge Cases

- Empty board (no release/activity/task/epic/story) — the empty-state buttons appear and creation flows must not throw.
- Broken-link story card — the card cannot be dragged; deleting it removes the link only. Other operations on it (rename, duplicate, edit) are safely degraded or disabled.
- Dropping an object onto its own slot — treated as a cancel (no change).
- Drag & drop at the very first/last row of releases — the release highlights the first/last slot, auto-scrolls at the board-area edges, and the drop inserts or cancels accordingly.
- Double-click on an inline-edit field — the debounce must distinguish a double-click on the object from a single click on a card, so click-to-edit and double-click-to-rename do not fire simultaneously.
- The name of a duplicate collides with an existing name — a fresh numeric suffix (n+1) is used; collisions never overwrite.
- Two hierarchy notes share the same display title (e.g. two notes both titled `Untitled`, or titles differing only in case): they are distinct objects — each occupies its own release row / epic column, and stories, drops, adds, renames, duplicates, and deletes always act on the exact note targeted, never on every note with a matching title. Identity is the resolved note path, never the display title.
- An object whose file is deleted externally (outside the plugin) — the link is retained and the card renders as broken; the board never crashes.
- User notes in the board file body outside the link structure — never modified, re-ordered, or deleted by the formatting module.
- Unassigned states (story with no release, activity/task/epic/release without a parent) keep the existing "Unassigned" rendering.
- Auto-scroll near the board-area edge during a drag — the board scrolls visibly and smoothly; the visible highlight is always present near the cursor.
- Auto-scroll shifts the board under the cursor during a drag — the ghost stays glued to the cursor (its grab offset is frozen at drag begin), never drifts with the board content, and re-glues instantly when the cursor re-enters the board area.
- Side panel open during a drag — the activation bands stay inside the board's visible area; dragging the cursor over the panel is neutral (no auto-scroll).
- Release title bar interactive elements (e.g. buttons) — drag must not start from them.
- Keyboard focus — while inline editing or while the object has keyboard focus, Delete/Backspace and Space-pan must not be triggered.

## Requirements *(mandatory)*

### Functional Requirements

**Drag & drop — stories, epics, tasks, activities, releases (FR-001–FR-019)**

- **FR-001**: Story cards MUST be draggable vertically within a column (reorder), horizontally to a different epic column (re-assign epic), and vertically between release sections (re-assign release).
- **FR-002**: Epics MUST be draggable horizontally within the same task (reorder) and to the next task/activity column (re-assign task/activity); the epic and all of its child stories MUST move together. When an epic is moved across parents, its `task` relation MUST be updated to the new parent and every child story's `task` relation MUST be updated to the new parent context (the child stories' `activity` is re-derived from the new chain; any stored optional `activity` wikilink MUST match the derived value).
- **FR-003**: Tasks MUST be draggable horizontally within the same activity (reorder) and to the next activity column (re-assign activity); the task and all of its child stories and epics MUST move together. When a task is moved across parents, its `activity` relation MUST be updated to the new parent and every child story's `activity` relation MUST be updated to the new parent context (the child stories' `task` relation is unchanged — they still point to the same task; any stored optional `activity` wikilink MUST match the derived value).
- **FR-004**: Activities MUST be draggable horizontally within the same level (reorder); the activity and all of its child stories, epics, and tasks MUST move together.
- **FR-005**: Releases MUST be draggable vertically (via the title bar) between other release sections (reorder); the release and its entire content — all child stories — MUST move together, preserving each child's order and its assignment to activities/tasks/epics/release.
- **FR-006**: The drag handle MUST be the release's title bar, excluding any interactive elements (buttons added now or later).
- **FR-007**: During a move, the dragged object MUST render at 30% opacity in place; a ghost copy MUST appear at the cursor location at 45% opacity; the drop slot under the cursor MUST be highlighted with a 3px purple accent line/border (e.g. between two stories, between two releases).
- **FR-008**: During a copy (drag & drop + Alt/Option), the original MUST keep its opacity; a ghost copy MUST appear with 45% opacity at the cursor; the drop slot MUST be highlighted with a 3px purple accent line/border.
- **FR-009**: On drop, the object MUST appear in the new slot (or be copied), and the board file MUST be updated (single atomic write).
- **FR-010**: During a drag, the board MUST auto-scroll in the cursor direction when the cursor enters the activation band at the edge of the board's visible area (the `view-content` drag & drop area). The band is anchored to that area rather than to the window/screen — open side panels cannot push it off the board — and sized per axis as a percentage of the area's dimensions capped at 60px, preserving a neutral central field at any window size.
- **FR-011**: Dropping an object onto its own slot MUST be a no-op (cancel).
- **FR-012**: Broken-link story cards MUST NOT be draggable; they may still be deleted or edited (the edit path degrades gracefully when the note is missing).
- **FR-013**: Drag & drop MUST use pointer input (mouse/touch) and MUST respect mobile-touch patterns (long-press to start a drag where the platform requires it).
- **FR-014**: The board MUST NOT interfere with clicks on interactive elements inside the dragged object (e.g. buttons); a drag must not start from them.
- **FR-015**: After every drag & drop, the board MUST re-render the affected section deterministically (no stale state) and MUST preserve the scroll position.
- **FR-016**: The visual highlight and ghost copy MUST be shown consistently across desktop and mobile.
- **FR-017**: Drag & drop operations MUST be reversible by re-rendering from the board file (any visual error is self-healing).
- **FR-018**: A duplicated object (via drag & drop + Alt/Option) MUST follow the same placement and parent-relationship rules as a moved object, except it is inserted as a new object, not a move.
- **FR-019**: A drag & drop of a release with Alt/Option MUST copy the whole release content, not just the release link.

**Adding objects (FR-020–FR-029)**

- **FR-020**: A "+ Add story" button MUST be rendered full-width, directly below the cards in every epic-column container; it adds a story to the column and the release section it belongs to.
- **FR-021**: Adding a story MUST create a new md file per the story template, filled with the relations (epic / task / activity / release), link it in the board file, and enter inline title editing on the new story.
- **FR-022**: An "Add epic / task / activity" action MUST be available via (a) the context menu on the object, (b) an "Add activity / Add task / Add epic" empty-state button, and (c) the hover/focus "+" button on the right side inside the object.
- **FR-023**: Adding an epic/task/activity MUST insert the new object directly to the right of the object it was triggered on (within the same level / activity / task / release context), create its md file per the template with the relations, link it in the board file, and enter inline title editing.
- **FR-024**: A "+ Add release" button MUST appear below the last Release (left-aligned) and an "Add release" action MUST appear in the context menu of a release title bar.
- **FR-025**: Adding a release via the button MUST append the new release at the end of the list; via the context menu MUST create the new release directly below the release whose menu was opened. The md file MUST be created per the release template (releases carry no relations — top-level, no parent); the link MUST be added to the board file; the new release MUST enter inline title editing.
- **FR-026**: After each addition, the viewport MUST scroll (visibly, smoothly — not instantly) until the inline-edit field is visible in the viewport.
- **FR-027**: Newly created md files MUST be created in the board note's folder (default) and MUST NOT overwrite existing files/notes.
- **FR-028**: New objects MUST appear in the board immediately after creation (before the inline-edit focus).
- **FR-029**: All additions MUST preserve user order in the board file (the new link is inserted in the appropriate position, not silently appended).

**Inline rename (FR-030–FR-036)**

- **FR-030**: Inline rename MUST be triggered by the context menu and by double-click (with a debounce that waits out the second click, so a single click never fires both edit and rename at once).
- **FR-031**: Inline rename MUST work for stories, epics, tasks, activities, and releases.
- **FR-032**: While inline editing is active, keyboard shortcuts affecting deletion (Backspace / Delete), panning (Space), and other board-level shortcuts MUST be disabled.
- **FR-033**: On Enter, the md file's title (frontmatter attribute) MUST be updated and the board re-rendered. The md file's body content is never modified by a rename. On click-outside, the name MUST be saved. On Escape, the edit MUST be cancelled with no write.
- **FR-034**: If the edit field is outside the viewport when inline editing starts, the board MUST scroll visibly (not instantly) until the field is visible.
- **FR-035**: While the inline editor is open, clicking outside the field saves the name and only exits the edit (see FR-033). The click that exits MUST NOT trigger any other board interaction: no linked note opens, no other object's editor opens, no add flow fires. While the editor is open, no other board element MUST display a hover affordance: highlights and pointer cursors read as inert until the edit ends, because they suggest interactivity the edit suppresses. The editor itself stays fully interactive.
- **FR-036**: Rename MUST be per-object (the appropriate md file is updated, not other objects' files).

**Delete (FR-037–FR-042)**

- **FR-037**: Deletion MUST be triggered by the context menu (and, in a later iteration, by the Delete / Backspace keys when the object has keyboard focus).
- **FR-038**: Deleting an object with children (Epic, Task, Activity, Release) MUST first present a dialog: Delete with contents / Delete but keep contents / Cancel.
- **FR-039**: Choosing "Delete with contents" MUST delete the object's md file, the link in the board file, and all of its child stories (and child epics/tasks for the hierarchy levels).
- **FR-040**: Choosing "Delete but keep contents" MUST delete the object's md file and link, and move the child stories to the Unassigned section (clearing the parent assignment), preserving their order.
- **FR-041**: Deleting a story MUST delete the note per Obsidian file-management conventions and remove the link; the story MUST disappear from the board; no dialog appears.
- **FR-042**: A delete MUST never write to any md file outside of the deleted object and its children.

**Duplicate (FR-043–FR-048)**

- **FR-043**: Duplication MUST be triggered by the context menu and by drag & drop with Alt/Option (respecting all drag & drop rules).
- **FR-044**: Objects with children MUST show a dialog before copying: Duplicate empty / Duplicate with contents / Cancel.
- **FR-045**: The duplicate's title MUST be the original title with an incremented numeric suffix (e.g. `Onboarding` → `Onboarding 2`; `Onboarding 2` → `Onboarding 3`), and the duplicate MUST be unique — the planned file name MUST NOT collide with an existing file name in the board folder (collisions never overwrite; a residual collision refuses the duplicate and removes the copies it had made).
- **FR-046**: The duplicate MUST carry the same relations (epic/task/activity/release; for releases — the same metadata) and MUST be placed directly adjacent to the original (stories: directly next to the original; epics/tasks/activities: directly to the right; releases: directly below).
- **FR-047**: "Duplicate with contents" MUST copy the children (stories, and the child hierarchy for objects with children) with fresh ids/titles and updated relations.
- **FR-048**: "Duplicate empty" MUST copy only the object itself (a fresh md file and link, no children).

**Edit / split view (FR-049–FR-051)**

- **FR-049**: Clicks on an object and the context menu's Edit action MUST open the file in a side-by-side horizontal view: board on the left, native Markdown editor on the right.
- **FR-050**: If the split view is already active, the file MUST open as a new tab in the right pane.
- **FR-051**: Editing MUST use Obsidian's native Markdown editor (not a plugin-implemented editor); the board on the left MUST reflect changes when they propagate.

**Context menu (FR-052–FR-054)**

- **FR-052**: The context menu MUST use Obsidian's standard triggers: right-click, two-finger touchpad click on macOS, press-and-release on iOS/iPadOS, and the Android standard long-press.
- **FR-053**: The Story menu MUST show: Edit, Rename, Duplicate, Delete.
- **FR-054**: The Epic/Task/Activity menu MUST show: Edit, Rename, Duplicate, Delete. The Release menu MUST show: Edit, Add release, Rename, Duplicate, Delete.

**Empty states (FR-055–FR-058)**

- **FR-055**: When the board has no Activity, a "+ Add activity" button MUST appear at the position of the first Activity.
- **FR-056**: When an Activity has no Task, a "+ Add task" button MUST appear at the position of the first Task.
- **FR-057**: When a Task has no Epic, a "+ Add epic" button MUST appear at the position of the first Epic.
- **FR-058**: When there are no Releases, the "+ Add release" button MUST appear at the position of the first Release; once a Release is created, the button MUST move below the last Release.

**Panning (FR-059–FR-061)**

- **FR-059**: Holding Space MUST change the cursor to a grab cursor and enable panning.
- **FR-060**: While the grab cursor is active, dragging the board MUST scroll both axes.
- **FR-061**: Releasing Space MUST stop panning and restore the cursor.

**Board file formatting (FR-062–FR-066)**

- **FR-062**: Exactly one module MUST own all formatting and ordering of the board file's content.
- **FR-063**: When a new object is added, the module MUST re-write the link structure (order, groups, positioning) so the file stays ordered and readable.
- **FR-064**: The module MUST NOT overwrite or delete the user's free-form notes outside the link structure (e.g. headers, text, comments).
- **FR-065**: All writes to the board file MUST be defensive (atomic and non-destructive), never truncate user content, and never modify attributes other than those the plugin owns.
- **FR-066**: The board file MUST remain readable plain Markdown without the plugin (no binary or opaque content).

**Backward compatibility (FR-067)**

- **FR-067**: 001-era boards (story links only, plain-text hierarchy attributes) are OUT OF SCOPE: no migration is performed and they are not supported. The board file format is rewritten to the interleaved hierarchy+story link list (FR-062); legacy files require rebuilding.

**Hierarchy rendering (FR-068)**

- **FR-068**: An activity or task note without epic descendants MUST render as an empty header group — an empty activity as its own placeholder column, an empty task nested under its parent activity's group — so the note stays visible right after it is added and after its last epic leaves. Empty groups follow the epic-derived groups and precede the trailing Unassigned group; a task whose parent activity does not resolve has no board position.

**Column surface (FR-069)**

- **FR-069**: Every epic-column container fills the full height of its release row — the height of the tallest column in the row (Figma "Task Column") — while the "+ Add story" button remains directly below the last card; the space below the button belongs to the column surface, never pinning the button to the column bottom.

**Pan-mode isolation (FR-070)**

- **FR-070**: While pan mode is active (Space held), panning MUST be the only board interaction: clicking a board element during panning MUST NOT open its note or show its context menu — the check happens when the action fires, so an action armed before or during the gesture (the double-click gate's deferred single-click) is suppressed while Space is held and runs again after release (FR-061). While a board gesture owns the pointer — Space-panning or an active drag & drop drag — hover states of board elements MUST NOT activate either: the board's elements stop hit-testing for the duration of the gesture and resume afterwards.

### Key Entities

- **Board note (existing)**: the source of truth; body = a single, interleaved, display-order list of links — hierarchy notes (releases, activities, tasks, epics) and story links interleaved together in one flat list, in the order the board renders. The order is the user's visual order on the board. Frontmatter holds board-level settings (`usm-board`, `usm-view`, plus new board-level settings); the 001-era `usm-release-order` attribute is removed (clean break).
- **Release note (new)**: an md file in the vault carrying the Release's metadata (title, relations where applicable). Linked from the board file in the release's user-defined position.
- **Activity / Task / Epic note (new)**: md files in the vault carrying the hierarchy relations (activity / task / epic / release). Linked from the board file in the object's user-defined position.
- **Story note (existing)**: an md file with relations (epic / task / activity / release). Linked from the board file; now the canonical source for the story's placement.
- **Board link list (existing, extended)**: the ordered list of links in the board file body; the order is the display order everywhere (stories, epics, tasks, activities, releases).
- **Inline edit state (ephemeral)**: the object currently being renamed, its field, and its focus/visibility lifecycle — never persisted.
- **Drag & drop session (ephemeral)**: the dragged object, the ghost, the highlighted slot, and the auto-scroll state — never persisted.
- **Unassigned sentinel (existing)**: the placeholder for stories/release/etc. with missing attributes; rendered as a dedicated section.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of drag & drop moves (stories, epics, tasks, activities, releases) complete within a single drag gesture and persist in the board file; user-defined order is stable across re-renders (no stale or duplicated order).
- **SC-002**: Adding a new object takes ≤ 10 seconds from the trigger to the new object entering inline title editing; after every addition, the inline-edit field is visible in the viewport (no user-initiated scroll required).
- **SC-003**: Rename completes with one Enter press; 100% of rename sessions end in exactly one of commit or cancel (no partial writes).
- **SC-004**: Deleting any object with children always presents the confirmation dialog (0 accidental deletions); 100% of confirmed deletes remove the md file and the link from the board file.
- **SC-005**: After every mutation, the board file remains readable plain Markdown; free-form user notes outside the link structure are preserved byte-for-byte (spot-checked).
- **SC-006**: During a drag, no drop session gets stuck because the target slot is outside the viewport — auto-scroll is engaged and the 3px highlight stays visible near the cursor.
- **SC-007**: From a blank board, the first release can be added via the empty-state button with no errors, and the "+ Add release" button moves below the last release after creation.

## Assumptions

- English UI labels, consistent with the plugin's existing `en` dictionary (multilingual support is a later iteration).
- New note files are created in the board note's folder (default; configurable later).
- Duplicate naming follows the incremented-suffix convention (e.g. `Onboarding 2` → `Onboarding 3`); a fresh number is chosen to avoid collisions.
- "User order" = the order of the links in the board file body; it governs stories, epics, tasks, activities and releases — body order IS display order. The existing `usm-release-order` attribute is removed entirely (clean break, early development); its appearance/alphabetical values are superseded by body order.
- The Unassigned release remains the first section for stories with no release (existing behavior).
- Keyboard-focus-based Delete / Backspace is a later iteration (per the feature description); the context-menu delete works now.
- Drag & drop works with pointer input (mouse/touch); the implementation is not dependent on a single platform.
- The feature builds on the 001-era board infrastructure (rendering, board-model domain, board parser). No new storage mechanism is introduced; all state remains in the vault.
- The board remains readable plain Markdown without the plugin (portability — constitution Principle VI); the formatting module preserves user content.
- The board file stores board-level settings only; story-level attributes live in the story notes' headers.
