# Feature Specification: Board File Management

**Feature Branch**: `006-board-file-management`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "docs/board-file-management.md" — the pre-spec report v2.9 ("Zarządzanie plikami tablicy / board file management"), which closed every product decision (D1–D15) across eight review rounds. This spec records those decisions as requirements. What remains are execution tasks for later phases and a few interpretation-level defaults this spec fills, each flagged in Assumptions as an informed assumption for owner review; no product decision is left open.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Organize note files into a clean structure (Priority: P1)

The user's board notes are scattered: some sit in the board's folder, some in stale type folders, some without any type at all. In the plugin settings they open the **Board files** section, choose a **File structure** preset — **None**, **Flat**, or **By note type** — and click **Reorganize files**. Every note linked from any board's body is moved into that board's folder according to the preset: untouched (None), directly in the board's folder (Flat), or into one folder per note type inside the board's folder — Story, Epic, Task, Activity, Release, and Undefined for notes whose type is missing or misspelled. All links across the vault keep working, board files are never moved, renamed, copied, or deleted (under **Copy to each board**, a non-owner board's list links may be re-pointed — FR-018), and a report lists every file the run moved.

**Why this priority**: Structure is the feature's core and the primary entry point; naming and multi-board handling operate on the layout it produces. Without it the feature has no value.

**Independent Test**: Build a test vault with one board and one note of every type plus one note without a type; set **By note type** and run **Reorganize files**; verify folder placement per type, zero broken-link cards on the board, the board file itself unchanged, and a per-file report. Delivers a tidy, predictable layout on its own.

**Acceptance Scenarios**:

1. **Given** a board in `Projects/Sprint-12/` linked to notes of every type and one untyped note, **When** the user sets **By note type** and runs the action, **Then** each typed note lands in its type folder (`Epic/`, `Task/`, `Activity/`, `Release/`, `Story/`), the untyped note lands in `Undefined/`, and the board file is untouched.
2. **Given** a vault where the action has already been applied, **When** the user runs it again, **Then** nothing changes and the user sees a "Nothing to change" message.
3. **Given** **File structure = None**, **When** the action runs, **Then** no file is moved — even notes previously sitting in type folders.
4. **Given** Obsidian's "Automatically update internal links" setting is off, **When** the user opens the section, **Then** every control is disabled and a single section-level warning explains how to turn the setting on (Settings → Files and links).
5. **Given** a note whose `usm-object` value is a typo (e.g. `epis`), **When** the action runs, **Then** the note is treated as untyped (Undefined folder, no prefix) — never silently treated as a known type.
6. **Given** a run in progress, **When** the user clicks the action button again, **Then** the second click is ignored and the controls stay disabled until the run finishes and reports.
7. **Given** a fresh install with no saved settings, **When** the user opens the section, **Then** the three presets show their defaults — structure = None, naming = None, multi-board = Keep one copy.
8. **Given** the user changed all three presets, **When** Obsidian restarts, **Then** the chosen values persist; a corrupted or invalid persisted value falls back to its default.
9. **Given** a naming preset is set, **When** **Reorganize files** runs, **Then** no file is renamed — naming is a separate action.
10. **Given** the vault contains no boards, **When** the user opens the section, **Then** all controls are disabled with a "no boards found" hint.
11. **Given** a note whose body contains free-form text and lines that are not links, **When** **Reorganize files** or **Apply prefixes** runs, **Then** the note's body is byte-identical — the only permitted content writes are the FR-014 slot fill and the FR-018 copy re-point (FR-028).

---

### User Story 2 - Give file names a type prefix (Priority: P1)

The user wants to recognize note types at a glance in the file explorer. They choose a **File names** preset — **None**, **Letter prefix**, or **Full prefix** — and click **Apply prefixes**. Typed notes gain their type's prefix: `E -`, `T -`, `A -`, `R -`, `S -` (letters) or `Epic -`, `Task -`, `Activity -`, `Release -`, `Story -` (full), separated by ` - `. Notes without a known type keep their name. Switching presets replaces any known prefix with the new one (`E - X` on a story becomes `Story - X` under Full prefix). Card titles on the board never change: when a note had no title of its own, the action writes the note's current display title into its title slot before renaming, so the rename is invisible on the board.

**Why this priority**: Naming is the second core action — independent of structure, sharing the same safety machinery (gate, collisions, report) — and it is the only action that rewrites file names.

**Independent Test**: Create notes of every type without title slots, run **Apply prefixes** with each preset, and verify file names, that Undefined notes keep their names, that every card's display title is unchanged, and that a second run changes nothing.

**Acceptance Scenarios**:

1. **Given** notes of every type without title slots, **When** the user applies **Letter prefix**, **Then** files become `E - …`, `T - …`, `A - …`, `R - …`, `S - …`, untyped notes keep their names, and every card's display title is unchanged.
2. **Given** a story named `E - X` with no title slot, **When** the user applies **Full prefix**, **Then** the file becomes `Story - X` (the known prefix is stripped, the note's own type prefix applied), the note's `story` slot holds `E - X` (the pre-rename display title), and the card still shows the title it showed before the run.
3. **Given** a note whose name contains ` - ` but no known prefix (e.g. `Roadmap - 2026`), **When** the action runs, **Then** the name is not stripped — only known prefixes from the type map are removable.
4. **Given** a note created through the plugin (which always writes its title slot), **When** the action runs, **Then** no slot is written — the existing title is kept as is.

---

### User Story 3 - Decide before anything is renamed into a duplicate (Priority: P1)

Before the first write, the action computes its full plan and checks every target name against the files that exist — case-insensitively, and against names inside the plan itself. If anything would collide, a dialog opens before any change: it shows how many files are affected and lists them, with an example of the automatic numbering (`Note` → `Note 2`). The buttons follow Obsidian's native order — **Cancel** on the left, **Continue** on the right as the primary action. Cancel changes nothing; Continue adds a number to each duplicate and proceeds. The user is never asked file-by-file, and nothing is ever overwritten.

**Why this priority**: Collision handling is the trust boundary of the whole feature — without it, organizing a vault could silently produce duplicate names or destroy work. It gates every run of both actions.

**Independent Test**: Prepare a vault where the planned move/rename would create duplicates (including a collision created inside the plan itself and one differing only by letter case); run the action; verify the dialog appears with count and list before any write, that Cancel leaves the vault byte-identical, and that Continue produces uniquely named files.

**Acceptance Scenarios**:

1. **Given** a plan where two files would end up named `Auth overhaul`, **When** the user runs the action, **Then** a dialog appears before any write showing the count and the list of colliding files, with **Cancel** (left) and **Continue** (right, primary).
2. **Given** the collision dialog is open, **When** the user clicks **Cancel**, **Then** zero files are changed.
3. **Given** the collision dialog is open, **When** the user clicks **Continue**, **Then** each duplicate gets a numeric suffix (` 2`, ` 3`, …), duplicate detection is case-insensitive, and the run completes with its report.
4. **Given** a target path that is occupied by a different file discovered during execution (after the pre-flight check), **When** the action reaches that move, **Then** the file is skipped with reason "target occupied" — it is never overwritten.
5. **Given** a target folder path occupied by an existing **file** (not a folder), **When** the action runs, **Then** the file is skipped with reason "folder collision", the skipped-files dialog lists it with that reason, and no other file is overwritten.

---

### User Story 4 - Control what happens to notes shared between boards (Priority: P2)

A note linked from two or more boards in different folders cannot live in every folder at once. The **Notes on multiple boards** setting lets the user decide: **Leave in place** (shared notes are not touched), **Keep one copy** (default — among the boards linking to the note, the file moves to the folder of the board that already contains it, or the alphabetically first such board when none does; links from all boards keep working), or **Copy to each board (experimental)** — the first board keeps the original with its clean name, and every other board gets its own copy named after it (`Auth overhaul (Archive).md`), with only that board's own list links re-pointed to its copy. Aliases and heading anchors survive the rewrite; links in other notes still point to the original. The setting's helper text warns that copies drift (edits in one copy do not propagate) and that copies stay until the user deletes them.

**Why this priority**: Multi-board handling prevents surprising moves for shared notes, but the default strategy is safe and the three strategies are refinements on top of the core actions. The copy strategy is the only path where the plugin rewrites board body content, so it carries the strictest scope rules.

**Independent Test**: With **File structure = By note type**, build two boards in different folders linking the same note; run the action under each of the three strategies; verify placement (move into the owner board's type folder vs. copies in each non-owner board's folder), that only the non-owner board's list link is re-pointed (alias and anchor preserved), that owner-board and other-note links still resolve to the original, and that a second run creates no duplicate copies.

**Acceptance Scenarios**:

1. **Given** **File structure = By note type** and a note linked from boards `Sprint-12` and `Archive` in different folders, **When** **Keep one copy** is active and the user runs the action, **Then** the file moves into the type folder of the owner board — among the boards linking to this note, the one whose folder already contains it, otherwise the alphabetically first such board — and links from both boards keep resolving.
2. **Given** the same setup, **When** **Copy to each board** is active and the user runs the action, **Then** `Archive`'s folder receives `Auth overhaul (Archive).md`, `Archive`'s body link points at the copy, the original keeps its clean name at the owner board, and links in `Sprint-12` and in any other note still point at the original.
3. **Given** two boards with the same file name (`Projects/Archive.md` and `Sprint/Archive.md`), **When** **Copy to each board** runs, **Then** the copies are qualified with their parent folder: `Note (Projects - Archive).md` and `Note (Sprint - Archive).md`.
4. **Given** **Copy to each board** with **File structure = None**, **When** the action runs, **Then** the original is untouched and copies are still created in each non-owner board's folder root (creating a copy is copy mechanics, not reorganization).
5. **Given** the copy was edited, **When** the user later switches the strategy away from **Copy to each board**, **Then** the existing copies remain — the plugin never deletes or consolidates them.
6. **Given** copies exist from a **Copy to each board** run, **When** Obsidian restarts, **Then** the copies remain on disk.

---

### User Story 5 - Finish an interrupted run safely (Priority: P2)

An action can stop partway: a file vanished or moved under it, a target was taken, or the user turned off Obsidian's link-updating setting mid-run. The run stops at the first such event — the vault stays in a consistent partially-organized state, nothing is rolled back, and nothing is lost. The user sees a notice naming the action and how many files changed, plus a persistent indicator on the settings section that survives until the run is finished. Clicking the action again ("Run it again") starts fresh: the plan is recomputed from the vault's current state, so files already moved are not touched twice, copies already created are reused instead of duplicated, and anything newly in the way triggers the collision dialog. If the user changed a preset in the meantime, the re-run follows the new presets.

**Why this priority**: Interruption recovery is the safety net that makes the forward-only design (no undo) acceptable: the user can always finish the job, and every change is listed in a report they can audit or revert by hand.

**Independent Test**: Inject a failure mid-run (delete a planned source file, or flip the link-updating setting); verify the run stops, the notice and indicator appear, and the partially-organized vault is **consistent** — every file from the plan exists at exactly one path (old or new, with no loss and no duplication), no board card is broken for any file that exists, and every completed move has its links updated (gate on); run the action again; verify the remainder completes with no duplicate files, no double suffixes, and a fresh report covering only the new run's changes.

**Acceptance Scenarios**:

1. **Given** a run interrupted after moving 5 of 10 files, **When** the user runs the action again, **Then** the remaining 5 files are processed, the already-moved 5 are not touched again, and the report lists only the new run's changes.
2. **Given** a copy-strategy run interrupted after creating some copies, **When** the user runs the action again, **Then** a copy sitting at its expected path is reused (no duplicate is created) and the board's link rewrite is a no-op if the link already points at the copy.
3. **Given** the link-updating setting was turned off mid-run, **When** the user looks at the settings, **Then** the controls stay disabled until the setting is back on, and the interruption notice asks for the setting to be re-enabled first.
4. **Given** the user changed a preset between the interruption and the re-run, **When** the re-run happens, **Then** it plans according to the current presets — there is no memory of the old plan.
5. **Given** Obsidian was restarted after an interruption, **When** the user reopens settings, **Then** the interrupted indicator is gone (session state), and running the action again still completes the work.
6. **Given** a run interrupted after three files were skipped, **When** the run stops, **Then** the report dialog opens listing only that run's changes plus each skipped file with its reason, and the counters count files (not links) for the current run only.
7. **Given** the interrupted indicator is showing, **When** the user runs the action again and it succeeds, **Then** the indicator disappears.

---

### User Story 6 - Rename a card title and keep file and card in sync (Priority: P2)

Renaming a card — inline edit or context menu — used to change only the note's frontmatter title. It now becomes a file operation: with Obsidian's link-updating on, the note's file is renamed and placed according to the full organization settings (target folder + prefix), the title slot receives the typed title, and the user gets a confirmation notice. If the target name is taken, the file gets a numeric suffix and the user is told. With link-updating off, only the frontmatter title is updated (as today) with a hint explaining why the file was not renamed. An empty title is a no-op in both entry points.

**Why this priority**: Inline rename is an existing interaction whose behavior changes with this feature; it must stay consistent with the new file organization, but it is a refinement of an established flow rather than the feature's core.

**Independent Test**: With the gate on, rename a card inline and via the context menu; verify the file lands in the type folder with the configured prefix, the card shows the typed title, and the confirmation notice appears; repeat with the gate off (frontmatter-only + hint); verify the suffix notice on collision and the no-op on empty input.

**Acceptance Scenarios**:

1. **Given** the link-updating setting is on and **By note type** + **Full prefix** are configured, **When** the user renames a task card to "Fix login", **Then** the file is renamed/moved to `Task/Task - Fix login.md` (collision-checked), the title slot holds "Fix login", and a confirmation notice names the new file.
2. **Given** the setting is off, **When** the user renames a card, **Then** only the frontmatter title is updated and a hint explains that the file was not renamed and how to enable it.
3. **Given** a file named exactly like the typed title already exists, **When** the rename runs, **Then** the file is saved under a numbered suffix and the user is told so.
4. **Given** the user submits an empty title (inline or menu), **When** the action completes, **Then** nothing changes — no write, no notice.
5. **Given** a note linked from two boards in different folders and the gate on, **When** the user renames its card, **Then** the file is renamed and placed per the FR-016 owner rule (among the boards linking to this note) with the structure preset applied within that folder, and the multi-board strategy creates no copies on a single rename.
6. **Given** the user types a title containing characters a file name cannot hold (e.g. `Fix login #bug`), **When** the rename runs, **Then** the file name is sanitized per FR-029 while the title slot receives the title exactly as typed.

---

### Edge Cases

- Two or more boards in the **same folder** are not a multi-board case — normal structure rules apply and the copy strategy does not fire.
- Boards with **identical file names** produce qualified copy suffixes (`parent folder - board name`); if those still collide, the numeric collision adapter applies.
- **Resume after interruption**: a file already at its target location is a no-op; a copy at its expected path is reused; a *different* file at a target path triggers the collision dialog; a vanished source is skipped with reason "source vanished".
- **Preset change between runs** takes effect on the re-run (the plan is never resumed from memory).
- **Copies survive** app restarts and strategy changes; there is no cleanup path in this iteration — disclosed in the setting's helper text.
- **Keep one copy + File structure = None** is a no-op for shared notes (consolidation requires a structure other than None; the helper text says so).
- **Leave in place + By note type**: shared notes stay in the board folder root; all other notes still move to their type folders.
- **Copy to each board + naming**: copies are ordinary note files and follow the naming presets — under **Apply prefixes** a copy carries the same type prefix as its original (`E - Auth overhaul (Archive)`), with the board suffix kept at the end.
- A name containing ` - ` **without a matching known prefix** is never stripped (only known prefixes are removable).
- **Cross-type prefix replacement**: a story named `E - X` under Full prefix becomes `Story - X` — any known prefix is stripped first, then the note's own type's prefix is applied.
- **Folder-scope limitation**: the same basename in different target folders is allowed; vault-wide `[[Name]]` ambiguity is a documented limitation, not resolved here.
- **Target occupied mid-execution** (someone grabs the path between plan and move) → skip with "target occupied"; **source vanished mid-execution** → skip with "source vanished" (a board link pointing at a non-existent file counts here — same fact: the file is gone).
- **Type folders differing only by letter case** (e.g. an existing `task/` vs the preset's `Task/`) are the same folder — contents merge into the preset's spelling; the empty leftover folder is never deleted (it may hold out-of-scope files).
- **`usm-object` matching** is case-insensitive after trimming, so `STORY` and ` task ` resolve to Story and Task; only a value that is not a known type (after trimming) is Undefined.
- **Gate toggled mid-run** → the run aborts; the vault stays in a consistent partial state; controls return only when the gate is back on.
- **Empty inline rename** → no-op at both entry points (inline editor and context menu).
- **Board files** (`usm-board: true`) are never moved, renamed, copied, or deleted, regardless of any setting.
- **Zero boards in the vault** → all controls disabled with a "no boards" hint; the gate warning takes second place in that state.
- **Attachments, embeds, and files not linked from any board** are out of scope and never touched.
- **Type folders left empty** by a move are never deleted (they may hold files outside this feature's scope).
- **Determinism**: two runs over the same vault state produce the same plan, the same numeric-suffix assignment, and the same report row order.
- **Board re-render after a run**: every affected board re-renders from the current vault state; re-rendering is debounced and never creates an event loop.

## Requirements *(mandatory)*

### Functional Requirements

**Settings and scope**

- **FR-001**: The plugin settings MUST provide a "Board files" section containing three dropdown groups — **File structure**, **File names**, and **Notes on multiple boards** — plus two independent action buttons: **Reorganize files** and **Apply prefixes**. Defaults: structure = None, naming = None, multi-board = Keep one copy.
- **FR-002**: The section MUST operate on **all boards in the vault**, not just the active one. Board files MUST be identified by the `usm-board: true` frontmatter flag (matched case-insensitively after trimming; never by file extension) and MUST never be moved, renamed, copied, or deleted.
- **FR-003**: The section MUST be gated on Obsidian's "Automatically update internal links" setting: when it is off — or when it cannot be read (treated as off) — every control MUST be disabled and a single section-level warning MUST be shown with the official path (Settings → Files and links). When it is on, controls MUST be enabled with no warning. The section MUST reflect the current gate state: when Obsidian's link-updating setting changes while the section is open, the controls and warning MUST update without requiring a manual reopen (the section re-renders on the settings change; the concrete event/debounce mechanism is a plan-level decision).
- **FR-004**: The gate MUST be re-read at the start of every action and before every single file operation; a gate change during a run MUST abort the run.
- **FR-005**: When the vault contains no boards, all controls MUST be disabled and a "no boards found" hint MUST be shown.
- **FR-006**: The three preset choices MUST persist across restarts; an invalid persisted value MUST fall back to its default.
- **FR-007**: During a run, all controls MUST be disabled and a second invocation MUST be ignored; the user learns the outcome from the run's report.

**Structure**

- **FR-008**: **Reorganize files** MUST move every note linked from any board's body (via wikilinks) into that board's folder according to the structure preset: **None** = no file touched; **Flat** = all notes directly in the board's folder (no type folders, no Undefined folder); **By note type** = exactly one folder per type inside the board's folder — Story, Epic, Task, Activity, Release, and Undefined for notes with missing or invalid type.
- **FR-009**: A note's type MUST be determined 1:1 from its `usm-object` value (release, activity, task, epic, story), matched case-insensitively after trimming so `STORY` and ` task ` resolve to Story and Task; a missing or invalid value (including typos) MUST mean Undefined. Folder names MUST be fixed English names; an existing folder that differs only by letter case MUST be treated as the same folder (contents merged, never duplicated or suffixed); empty type folders MUST never be deleted.
- **FR-010**: The structure action MUST NOT rename files — naming is a separate action.
- **FR-011**: Note detection and board rendering MUST NOT depend on folder location: notes are discovered through wikilinks in the board body, so moving a file never hides it from its board. After a run completes, every affected board MUST re-render from the current vault state; re-rendering MUST be debounced and MUST NOT create an event loop (the concrete event-registration mechanism is a plan-level decision).

**Naming**

- **FR-012**: **Apply prefixes** MUST rename note files according to the naming preset: **None** = no change; **Letter prefix** = single type letter + ` - ` (Epic→E, Task→T, Activity→A, Release→R, Story→S); **Full prefix** = full type name + ` - `. Notes of type Undefined MUST keep their name.
- **FR-013**: The rename algorithm MUST: determine the note's type; strip **any** known prefix (letter or full form, ` - ` separator) from the beginning of the file name; then apply the **note's own type's** prefix in the selected form. A name containing ` - ` that matches no known prefix MUST NOT be stripped. Example: story `E - X` + Full prefix → `Story - X`.
- **FR-014**: A rename MUST NOT change any card's display title: when a note has no non-empty value in its type's canonical title slot (`title` for hierarchy types — release, activity, task, epic; `story` for stories, with `title` as fallback) and no alias, the action MUST first write the note's current resolved display title (the file name as it stands at that moment) into that canonical slot.
- **FR-015**: Naming collisions MUST go through the same pre-flight collision flow as structure (FR-020).

**Multi-board**

- **FR-016**: A note linked from two or more boards in different folders MUST be handled per the selected strategy: **Leave in place** = shared notes untouched; **Keep one copy** (default) = among the boards that link to this note, the file moves to the folder of the board whose folder already contains it, otherwise the alphabetically first such board (key: board file name, case-insensitive; ties broken by path) — consolidation is a no-op when File structure is None; **Copy to each board** = FR-017. The structure preset applies within the owner (or non-owner) board's folder for every strategy.
- **FR-017**: **Copy to each board**: the original's owner is designated by the FR-016 rule (among the boards linking to this note); the original then sits according to the structure preset — under **None** it stays where it is (not moved), under **Flat**/**By note type** it lands in the owner board's structure target — under its clean name. Every other linked board MUST receive its own copy in its own folder (after structure is applied), named `<original name> (<board file name>)`. Boards with identical file names MUST use the qualified suffix `<parent folder name> - <board file name>`; further collisions MUST resolve through the numeric collision adapter. Copies are ordinary note files and follow the naming presets: under **Apply prefixes** a copy carries the same type prefix as its original, with the board suffix kept at the end.
- **FR-018**: When copying, only the list-item link matches in the non-owner board's body MUST be re-pointed to that board's copy. Existing aliases and heading/block anchors MUST be preserved; every occurrence MUST be rewritten; list markers and the raw bytes of untouched lines MUST be preserved. Links in the owner board and links in any other note MUST NOT be touched.
- **FR-019**: Copies MUST be real files that survive app restarts and strategy changes; the plugin MUST NOT delete, merge, or clean them up. The strategy's helper text MUST disclose copy drift (edits in one copy do not propagate) and this lifecycle.

**Collisions and safety**

- **FR-020**: Before the first write, every action MUST compute its full plan and detect collisions case-insensitively, including collisions inside the planned batch. When collisions exist, a dialog MUST open before any change showing the number of affected files and the list of colliding files, with buttons in Obsidian's native order — **Cancel** (left) and **Continue** (right, primary). Cancel MUST make zero changes; Continue MUST apply a numeric suffix (` 2`, ` 3`, …) to each duplicate, with case-insensitive duplicate detection that preserves the original spelling. The planner MUST process notes in a deterministic order — sorted by vault path, case-insensitive with NFC-normalized comparison, ties broken by title — and duplicate detection, numeric-suffix assignment, and report row order MUST follow that order, so two runs over the same vault state produce identical plans and reports.
- **FR-021**: The plugin MUST never overwrite, delete, or trash any file during any operation of this feature.
- **FR-022**: During execution: a target path occupied by a different file MUST be skipped with reason "target occupied" (never overwritten); a source that vanished between plan and execution MUST be skipped with reason "source vanished" — a board link pointing at a non-existent file MUST count here; a target folder path occupied by an existing **file** MUST be skipped with reason "folder collision", while an existing folder with the same case-insensitive name MUST be reused (merged), never duplicated or suffixed. The skipped-files dialog MUST list every skipped file with its reason; all counters MUST count files, not links.
- **FR-023**: Re-running an action on an already-organized vault MUST change nothing and MUST show a "Nothing to change" message; every action MUST be idempotent.

**Reporting and interruption**

- **FR-024**: Every run MUST end with a report listing every file the run changed — one line per file, `old path → new path`; created files and copies marked `(new)`. The report MUST open at the end of **every** run, including interrupted runs (then listing only that run's changes). A zero-change run MUST show a "Nothing to change" message instead of a report. All counters MUST count only the current run's changes and MUST NOT accumulate across runs. Report row order follows the planner's deterministic order (FR-020).
- **FR-025**: On the first error (or a gate change mid-run), the run MUST stop immediately, leaving the vault in a consistent partial state (the operational definition is in the US5 Independent Test). The interruption notice MUST name the action and the number of files changed; when the gate is off, it MUST first ask the user to re-enable the setting, and the controls MUST stay blocked until it returns. A persistent section-level indicator MUST show the interrupted state until a successful re-run; it is session state and MUST disappear after an Obsidian restart.
- **FR-026**: "Run it again" MUST be a fresh invocation: the plan MUST be recomputed from the vault's current state — a file already at its target location is a no-op; a copy at its expected path (copy strategy) is reused; a different file at a target path triggers the collision dialog; a vanished source is skipped with a reason. Preset changes made between the interruption and the re-run MUST take effect.

**Inline rename**

- **FR-027**: Renaming a card title (inline editor or context menu) MUST become a file operation: with the gate on, the note's file MUST be renamed and placed per the full organization settings (target folder + prefix) and the title slot MUST receive the typed title, with a confirmation notice naming the new file; on collision the file MUST get a numeric suffix with a notice; with the gate off, only the title slot MUST be updated (frontmatter only) with a hint notice; an empty title MUST be a no-op at both entry points. For a note linked from multiple boards, the rename targets the FR-016 owner folder (among the boards linking to this note) with the structure preset applied within it; the multi-board strategy creates no copies on a single rename.

**Boundary and integrity**

- **FR-028**: The plugin MUST NOT modify note or board file content beyond the FR-014 slot fill and the FR-018 copy re-point. Link updates on rename are performed by Obsidian itself (gate on), never by the plugin rewriting file bodies (pre-spec D8).
- **FR-029**: Every generated file name — the typed title (FR-027), type prefix (FR-012/FR-013), board-name suffix (FR-017), and numeric collision suffix (FR-020) — MUST pass through a sanitizer with a defined allowed-character set: characters a file name cannot hold (`\ / : * ? " < > | # ^ [ ]`), trailing dots and spaces, and Windows-reserved names MUST be removed or replaced. The title slot receives the title exactly as typed. Path and name comparisons MUST use NFC-normalized, case-insensitive matching; file names are stored exactly as the sanitizer produces them (pre-spec §7.1).
- **FR-030**: Notes created from a board MUST land according to the active structure preset — Flat → the board's folder; By note type → the type folder; None → the board's folder (the plugin's existing default per 003). Notes created outside a board are governed by Obsidian's own new-file settings, unchanged (pre-spec D10; amends 003 FR-027/FR-045).

### Key Entities

- **Board file**: a Markdown note carrying `usm-board: true`; its folder anchors the organization; never moved, renamed, copied, or deleted by this feature (FR-002) — its body is modified only by the FR-018 copy link re-point (FR-028).
- **Note file**: a Markdown note linked from a board's body via wikilinks; the unit of moving, renaming, and copying.
- **Note type**: release, activity, task, epic, or story — taken 1:1 from the note's `usm-object` value (matched case-insensitively after trimming); anything else is **Undefined** (the review queue: missing or misspelled type). Determines folder and prefix.
- **Owner board**: among the boards linking to a shared note, the one whose folder already contains the note; otherwise the alphabetically first such board (key: board file name, case-insensitive; ties broken by path). The owner anchors the note's single-copy placement (FR-016/FR-017).
- **File organization settings**: three persisted presets — structure, naming, multi-board strategy — with fixed defaults (None / None / Keep one copy).
- **Run plan**: the computed set of changes for one action (moves, renames, copies, skips), including the per-file report lines; produced in a deterministic order (FR-020).
- **Collision**: two files competing for the same name or folder, detected case-insensitively — at pre-flight (dialog) or mid-execution (skip).
- **Run report**: the per-file change list (`old → new`) emitted at the end of every run; partial for interrupted runs.
- **Skip reason**: source vanished / target occupied / folder collision — the only three reasons a file can be skipped.
- **Board copy**: a per-board duplicate created by the copy strategy, suffixed with its board's name; a real file with an independent life.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After **Reorganize files** under any structure preset, 100% of board-linked notes with a known type sit at their preset-defined path (collision-suffixed names per FR-020 included; FR-022 skips excluded and listed), and no broken-link cards appear as a result of the run.
- **SC-002**: After **Apply prefixes**, 100% of card display titles are unchanged from before the run, and 100% of renamed files match the selected prefix pattern.
- **SC-003**: Re-running either action on an already-organized vault reports "Nothing to change" with zero file modifications (idempotency).
- **SC-004**: With Obsidian's link-updating off, zero file renames, moves, copies, creations, or deletions occur through this feature — the FR-027 frontmatter title update is the only permitted gate-off modification; with it on, every rename keeps all links across the vault resolving — no broken-link cards appear as a result of a run.
- **SC-005**: After an interrupted run, "Run it again" completes the batch with zero duplicate files and zero unreported changes: every planned change is either applied or listed with a skip reason.
- **SC-006**: 100% of files changed by a run appear exactly once in that run's report — as `old → new` for moved or renamed files and as `→ new (new)` for created files and copies (FR-024).
- **SC-007**: Across every run of this feature, zero files are deleted or trashed (verifiable: no delete or trash operation is ever recorded during a run).
- **SC-008**: A run on a 200-file fixture presents a report listing every change, with no interaction beyond the initial click and any collision confirmation.

## Assumptions

- **All product decisions were resolved before this spec**: the pre-spec report v2.9 (`docs/board-file-management.md`) closed every product decision (D1–D15) across eight review rounds. This spec records those decisions as requirements. What remains are (a) execution tasks for the planning/implementation phase (contract amendments to 003, test mocks, Figma artifacts) and (b) a small number of interpretation-level defaults this spec fills, each flagged below as an informed assumption for owner review — none is a new product decision.
- **User-facing copy**: the approved English strings in the pre-spec §4.1 are the source of truth (sentence case, plain text, arrow notation for navigation); the UI MUST use them verbatim. The collision dialog's file list and the skipped-files dialog are copy requirements regardless of their Figma mock status.
- **Composition oracle**: the pre-spec §7.17 matrix (D1 structure × D13 multi-board × D2 naming) is the planner's and tests' composition oracle. This spec covers every cell via FR-008 (structure within the owner/non-owner folder), FR-016/FR-017 (strategies), and FR-012/FR-013 (naming applied to originals and copies); the edge cases and requirements list the non-obvious cells (e.g. (c)+None no-op, (a)+By note type shared in folder root, (b)+naming copies prefixed; (b)+None copies in root are covered by FR-017 and US4.4).
- **Informed assumption — slot-fill value (pre-spec §9 execution task)**: FR-014 writes the **pre-rename display title** (the file name as it stands at that moment) rather than a prefix-stripped variant, so the naming action provably never changes a card's visible title (SC-002). Rationale: the pre-spec pins the prefix as a decorative navigation aid (D2), and the card title is user-facing content; a slotless note's card currently shows its file name, so preserving exactly that value is the least-surprising behavior. The fill fires only when a note has no non-empty value in its canonical slot (or `title` fallback) and no alias — plugin-created notes always carry their slot, so the fill repairs notes created outside the plugin.
- **Informed assumption — creation location (D10)**: notes created from a board land according to the active structure preset (Flat → board folder; By note type → type folder; None → the board's folder, the plugin's existing default), now codified as FR-030; notes created outside a board are unaffected (Obsidian's own new-file settings govern). This is an interpretation of the pre-spec's recorded D10 decision — D10 states creation from a board follows the plugin's configuration, and mapping that to the structure preset is this spec's reading; it amends 003's FR-027/FR-045 and interacts with 003's FR-033. Test path: a 003 test asserting creation location per structure preset (D10).
- **Informed assumption — shared-note inline rename (extends D13)**: FR-027 renames a note linked from multiple boards into the FR-016 owner folder (among the boards linking to this note) with the structure preset applied within it, and the multi-board strategy creates no copies on a single rename. Rationale: a single rename is not an organizing run, so the copy strategy (whose purpose is per-board duplicates) does not fire; the owner rule is the only recorded rule that picks one folder for a shared note. One corner is explicitly flagged for owner review: under **Leave in place**, a shared note sitting outside every linking board's folder would still move to the owner folder on a single rename, although the organizing run would not touch it — the owner may prefer "rename in place, no move" for that strategy. Flagged for owner review (analogous to D13).
- **Dependencies — 003 contract amendments (conscious, recorded in the pre-spec)**: `hierarchy-note-format.md` ("File name … never rewritten by the plugin"), 003's FR-027, FR-033, FR-045/E-10 (creation location and duplicate scope); `board-file-format.md` clauses on byte-preserved non-link lines, duplicate links, the four wikilink forms, and "never overwrites user content outside the link list" (`board-file-format.md:57`) — the copy strategy's rewrite scope, FR-018; the plugin's "no persisted state" note (preset persistence, FR-006).
- **Defensive frontmatter matching (interpretation)**: FR-002/FR-009 match `usm-board` and `usm-object` case-insensitively after trimming. The pre-spec registers case-insensitive matching only for collisions, folders, owner keys, and sorting (D6/D13/§7); this is a defensive extension (constitution II — defensive data operations): a misspelled `usm-object` still means Undefined (D9), and a `USM-BOARD` flag still identifies a board.
- **Trusted Obsidian behavior**: Obsidian updates links on rename according to the gate — including frontmatter properties whose whole value is one link (the plugin's relation slots). This is guarded by an end-to-end test on the committed test vault; a deterministic slot-rewrite fallback is pre-approved if the test fails (pre-spec §7.5). No new product decision is needed either way.
- **Out of scope for this iteration**: undo (removed by owner decision — recovery is manual, via the run report); renaming/moving board files; attachments and embeds; files not linked from any board; empty-folder cleanup; copy cleanup after strategy changes; Polish localization (English-only UI and folder names, disclosed in release notes); mobile verification deferred to a later iteration — the feature introduces no desktop-only APIs, so multiplatform support (constitution I.4) is preserved; only verification, not support, is deferred.
- **Session state**: the interrupted-run indicator lives in memory only and disappears after an Obsidian restart — accepted by the owner (no persistence, by design).
- **Deferred design work (owner decision, does not block this spec)**: the collision file list in the Figma mock, three missing Figma states (interrupted state with section indicator, no-boards state, final per-file report), the skipped-files dialog in the mock inventory, and batch removal of hidden Undo nodes in the four build states. The concrete re-render event mechanism is also deferred to the plan (pre-spec §7.6 wanted a spec-level decision); FR-011 pins the testable contract — re-render after a run, debounced, no event loop — and the plan's mechanism must satisfy the §7.6 test obligations.