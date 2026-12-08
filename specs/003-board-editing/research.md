# Research: Board Editing & Interactions

**Feature**: `003-board-editing` | **Date**: 2026-11-27

No NEEDS CLARIFICATION items remain in the Technical Context (the spec was fully resolved in the clarification sessions, and all choices below are resolved against the official Obsidian API surface in `node_modules/obsidian/obsidian.d.ts` and the 001-era artifacts). This document records the key decisions, their rationale, and alternatives considered.

## R-01: Split-view editing (board left, native Markdown editor right)

- **Decision**: When an object is clicked (or the context menu's Edit action fires), open a side-by-side horizontal split: the current board leaf (left) and a new leaf to its right showing the file in Obsidian's **native Markdown editor**. Use `workspace.getLeaf('split', 'vertical')` ("If direction is `'vertical'`, the leaf will appear to the right") followed by the leaf's `openFile(file)`. When the split is already active, reuse the existing right leaf and call `leaf.openFile(file)` on it — this opens the file as a tab in that pane (FR-050). Editing never switches the board itself: the board leaf stays in place; the right pane holds the editor.
- **Rationale**: The constitution mandates reusing Obsidian's built-in views and the native view system rather than reimplementing a text editor (Principle I, Principle VII). This is the only mechanism that satisfies "the right pane is the native Markdown editor" while keeping the board live and synchronously reflecting external edits (Principle V). `getLeaf('split', 'vertical')` is the documented API for exactly this arrangement.
- **Alternatives considered**:
  - *Plugin-implemented text editor in the right pane*: rejected — it duplicates Obsidian's editor, violates the constitution, and cannot edit the 001-era board format contract.
  - *CSS-overlay split (two `FileView`s side by side)*: rejected — cannot create an Obsidian-native right-pane editor that picks up standard file lifecycle events; fragile.
  - *Reuse the `usm-view` attribute / view picker for split mode*: rejected — the picker switches the whole pane between map/edit/preview, not a side-by-side split; the feature explicitly requires a persistent split.
- **Caveat**: The split API is verified against the installed `obsidian.d.ts` (official types). Mobile-specific split behavior is not documented by the API — the E2E check (quickstart) must confirm the split on a mobile device/emulator.

## R-02: Drag & drop (pointer events, ghost, highlight, edge auto-scroll)

- **Decision**: Implement drag & drop with native Pointer Events (`pointerdown` / `pointermove` / `pointerup` / `pointercancel`), no third-party library. The source element renders at 30% opacity in place (move) or keeps its opacity (copy, via Alt/Option). A simplified ghost is cloned at the cursor (same title, no nested content) at 45% opacity, glued to the cursor through a grab offset frozen at drag begin — the live source rect is never read mid-drag, so auto-scroll and source detachment cannot desync it. The drop slot under the cursor shows a 3px accent-colored (purple, `var(--interactive-accent)`) line/border via a CSS class. Near the edge of the board's visible area (the scroll container filling `view-content`), the board auto-scrolls in the cursor direction at a constant per-frame speed (requestAnimationFrame); the activation band is `min(60px, 10% of the region dimension)` per axis, anchored to the region so open side panels cannot push it off the board — during which the gap is visually continuous, not instant. A `pointercancel`/`lostpointercapture` ends the session cleanly. Touch: long-press (≈250ms, standard Obsidian behavior) arms the drag.
- **Rationale**: Pointer Events unify mouse/touch/ pen; a cloned simplified ghost avoids re-render/layout work per frame; CSS classes keep styling in `styles.css` (constitution Principle VII — no inline visual styles); the 60px cap + proportional band sizing with constant per-frame scroll speed is the standard Figma-like behavior the feature description asks for.
- **Alternatives considered**:
  - *Native HTML5 drag & drop API*: rejected — poorly supported on touch (the feature explicitly targets iOS/Android) and supplies no cross-browser ghost semantics; Pointer Events + manual ghost is fully controlled and mobile-safe.
  - *Third-party drag library*: rejected — constitution Principle VII (no new dependencies for what native APIs do).
  - *Whole-model re-render per pointer move*: rejected — full re-render on every frame would make a drag unresponsive; the ghost/drop-slot are ephemeral UI state.

## R-03: Board-file formatting module (single owner of body edits)

- **Decision**: A single pure module (`src/domain/board-file.ts`) owns the board file's body: parse → edit → serialize. The body is a flat, interleaved, display-order list of links (stories and hierarchy notes). The module keeps everything outside the link list — headers, free-form text, comments — byte-for-byte untouched (FR-064). All writes go through one adapter (`src/obsidian/board-file-writer.ts`) that uses `vault.process()` (atomic, non-destructive, conflict-guarded) and never rewrites frontmatter beyond the plugin-owned attributes (`usm-board`, `usm-view`, and the new hierarchy-note flags on note files).
- **Rationale**: Constitution Principle VI (self-describing, portable board file) and the single-owner requirement in the feature description. `vault.process()` is Obsidian's atomic in-place edit — reads and writes cannot race silently, and user content cannot be truncated.
- **Alternatives considered**:
  - *App-level write patches (per-flow writes)*: rejected — multiple writers would race; the single module is the one contract.
  - *Direct `vault.modify`*: rejected — lost on concurrent external edits; not atomic w.r.t. the file.

## R-04: Inline editing (rename, add-in-progress)

- **Decision**: An inline input replaces the object's title while editing: Enter commits (frontmatter title updated — never the file name), Escape cancels with no write, click-outside saves. A 250ms click debounce distinguishes a single click (edit/split-view) from a double click (rename). While editing, board-level shortcuts (Space-pan, Backspace/Delete) are disabled. `scrollIntoView({behavior: 'smooth', block: 'nearest', inline: 'nearest'})` keeps the field in view — smooth, never instant.
- **Rationale**: Enter/Escape/click-outside are the standard Obsidian inline-edit pattern; `behavior: 'smooth'` satisfies "visibly, not instantly"; the debounce is the explicit contract in the feature description.
- **Alternatives considered**:
  - *Obsidian's native modal for renames*: rejected — the feature requires inline editing in the object on the board.
  - *Renaming the file*: rejected — would break wikilinks elsewhere; the rename is a title, not a path.

## R-05: Duplicate naming (incremented suffix)

- **Decision**: A pure function computes the copy title: parse the trailing numeric suffix of the original title (`Onboarding` → `Onboarding 2`; `Onboarding 2` → `Onboarding 3`); if none, append ` 2`; if the candidate exists, increment until unique. Duplicates place directly adjacent to the original (stories/epics/tasks/activities: next to it in user order; releases: directly below).
- **Rationale**: The feature description asks for name ending in `n+1`; a collision-proof pure function keeps this deterministic, testable (TDD), and collision-free.
- **Alternatives considered**:
  - *`(copy)` suffix*: rejected — the spec explicitly requires the numeric increment.
  - *Reading a global counter*: rejected — global counters aren't portable across vaults/sync.

## R-06: Delete semantics (note + link + Unassigned move)

- **Decision**: Story deletion uses `app.fileManager.trashFile` (respects Obsidian's file-management settings — the spec's "zgodny z ustawieniami Obsidian") and removes the link from the board file; no dialog. For objects with children (Epic/Task/Activity/Release), a modal dialog asks **Delete with contents** / **Delete but keep contents** / **Cancel**. "With contents" deletes the note, the link, and all child objects' notes+links recursively. "Keep contents" deletes the object and link; children (stories and child hierarchy) have their parent relation cleared (stories lose the parent assignment → Unassigned section/column, order preserved). Any file not found externally is handled gracefully (link removed; rendering never crashes).
- **Rationale**: Obsidian's official file-management API honors the user's trash/system settings; a pure recursive-deletion/keeping operation is TDD-able; Unassigned is the established fallback (FR-011 in the 001 contract).
- **Alternatives considered**:
  - *Permanent disk removal*: rejected — violates "zgodny z ustawieniami Obsidian" and is destructive.
  - *Only removing the link*: rejected — the feature says the note is deleted.

## R-07: Context menu (native Menu API)

- **Decision**: `new Menu()` (`showAtMouseEvent`) on a `contextmenu` event, `preventDefault()`. The same event covers right-click, two-finger touchpad click (macOS) and the standard long-press on touch platforms. Per-type item lists (Story: Edit/Rename/Duplicate/Delete; Epic/Task/Activity: Edit/Rename/Duplicate/Delete; Release: Edit/Add release/Rename/Duplicate/Delete). The menu is dismissed by click anywhere (standard Obsidian behavior).
- **Rationale**: The `Menu` API is the constitution-mandated native primitive. The `contextmenu` event is the documented native trigger for all listed platforms — no custom long-press timing per platform.
- **Alternatives considered**:
  - *Custom menu implementation*: rejected — reinvents the native menu and accessibility.
  - *Per-platform gesture handlers*: rejected — platform-specific timing is brittle and unnecessary.

## R-08: Hierarchy note representation (usm-object flag + wikilink relations)

- **Decision**: Hierarchy notes (release/activity/task/epic) carry a frontmatter attribute `usm-object: release|activity|task|epic` (value = the type; mirrors `usm-view`). A body link is a **hierarchy note** iff the linked note has this flag; otherwise it is a **story**. Hierarchy notes are the primary render structure: epic notes define columns (in body order), releases define rows, and stories group in cells via their `epic`/`release` wikilinks to hierarchy notes. The `usm-release-order` attribute is **removed entirely** (clean break) — body order IS display order at every level. Stories may also be un-linked from the body? No — all objects are linked in the body (required by the description).
- **Rationale**: The description explicitly requires hierarchy notes to be linked in the body; the 001 `usm-board` flag pattern shows the house style for typed flags. One flag with a typed value is self-describing and cheap to parse via `metadataCache`. Clean break (no legacy) keeps the parser simple and unambiguous.
- **Alternatives considered**:
  - *One boolean flag per type (`usm-release: true` …)*: rejected — redundant; four attributes for one concept.
  - *Direction-less body (only stories in body)*: rejected — explicitly contradicts the feature description.
  - *Frontmatter-only structure (no body links)*: rejected — the body is the ordered user order; the description requires the links.

## R-09: Relation model (stories → hierarchy notes)

- **Decision**: Story frontmatter carries wikilinks to hierarchy notes: `activity: [[Activity]]` (transitive via task/epic), `task: [[Task]]`, `epic: [[Epic]]`, `release: [[Release]]` (friend-of-epic/task: the story's epic/task/release links are only authoritative for placement; a story's `activity` is derived through its epic→task→activity chain, but the story may also carry an explicit activity wikilink — it must match the derived value, else the story renders in the Unassigned epic/task). Hierarchy notes carry parent links only: `task → activity`, `epic → task`. `release` is top-level (no parent). Story title cascade is unchanged: `story` → `title` → alias → filename.
- **Rationale**: Relations-as-wikilinks is the 001 pattern (they already render as clickable headers) extended to hierarchy. Stories keep a single relationship set; columns derive from the epic note; body order determines column order.
- **Alternatives considered**:
  - *Duplicate-parent (stories carry activity/task/epic directly)*: rejected — redundant; risks contradiction with the epic note's own parent links.

## R-10: Note creation

- **Decision**: New notes are created via `vault.create(path, content)` in the board note's folder (default; configurable later). The file name is derived from the title (sanitized; unique via the same uniqueness check as duplicates). Frontmatter is generated from the appropriate template with the relations filled in (epic/task/activity/release). **No overwrite** — collision is retried with a counter.
- **Rationale**: Keeps every object inside the vault; vault.create is the official API; no silent overwrites of user content.
- **Alternatives considered**:
  - *Creating notes in a subfolder*: rejected — no folder convention exists yet; the board-folder default is portable.

## R-11: Rendering model (columns/rows from body order)

- **Decision**: The map derives columns from **epic notes in body order**; nesting (Activity → Task → Epic) is computed from epic→task→activity chains (consecutive-grouping for the header block, same semantics as the 001 section-based renderer). Rows derive from **release notes in body order**; the **Unassigned release section** (stories with no release) always renders first. Stories render in a cell by their epic/release relations; their order within a cell is the body order. Broken-link cards render dimmed (unchanged from 001).
- **Rationale**: Body order is the display order (Q1 + Q3); the 001 renderer's consecutive-grouping pattern generalizes cleanly; stories group by relations so moving an epic automatically moves its stories (R-03).
- **Alternatives considered**:
  - *Stories-carry-attributes grouping (001 style)*: rejected — contradicts the new model (hierarchy = notes).
  - *Re-derive columns per release*: rejected — columns are release-agnostic; rows are release-specific.

## R-12: Empty states + "+" affordances

- **Decision**: Empty-state buttons render at the first-position of the empty section (activity/task/epic/release). The hover/focus "+" button renders inside each object's container on mouse hover/focus, adding a sibling to the right. Each empty-state button is tagged with the same trigger semantics as the "+" button (direct creation → inline edit).
- **Rationale**: Simplest consistent affordance set; hover/focus + CSS handles both.
- **Alternatives considered**: none — this is fully specified by the description.

## R-13: Re-render / reactivity

- **Decision**: Reuse the 001 pipeline: `metadataCache.on('changed')` + `vault.on('modify')`, filtered to the board file and linked files, debounced; on update, the map is rebuilt from the cache and re-rendered. Drag feedback and inline editing are ephemeral DOM state, never part of the model; scroll position is preserved across re-renders of the same board (the container is never rebuilt on drag frames).
- **Rationale**: The 001 renderer already proves non-blocking rebuilds; full rebuild is cheap at this scale (R-03).
- **Alternatives considered**:
  - *DOM diffing*: rejected — adds complexity for marginal gain (001 decision, unchanged).

## R-14: Space-panning

- **Decision**: Global keydown/keyup listener (registered with the component lifecycle). Space held → grab cursor (board container + the viewport), pointer-drag scrolls both axes; released Space → restores cursor. Ignored while inline editing or while a modal/menu is open.
- **Rationale**: Native, simple, standard (Figma/Illustrator).
- **Alternatives considered**:
  - *Custom pan library*: rejected — native pointer events suffice.

## R-15: Title cascade & rename write-path

- **Decision**: Rename writes the title to the note's frontmatter using the cascade's first active attribute for that note type: stories use `story` (fallback `title`, then `story`), hierarchy notes use `title`. The file name never changes. After the write, the board re-renders and the inline editor closes.
- **Rationale**: Keeps the 001 cascade contract unchanged; a dictation-style write is small and testable.
- **Alternatives considered**:
  - *Renaming the file to match*: rejected — wikilinks throughout the vault would break.
  - *Overwriting every alias*: rejected — aliases are out of scope of this feature.

## R-16: Scroll-into-view (additions & renames)

- **Decision**: `scrollIntoView({behavior: 'smooth', block: 'nearest', inline: 'nearest'})` on the inline-edit field after creation/rename. Smooth = visibly animated, not instant.
- **Rationale**: Directly implements the spec requirement (FR-026/FR-034); CSS smooth scroll is native and framework-free.
- **Alternatives considered**:
  - *Instant scrolling*: rejected — the feature explicitly requires the user to perceive the scroll.
- **Caveat**: On mobile browsers, `scrollIntoView` with smooth behavior is reliable inside a scroll container but may need a container-relative offset — verified in quickstart.
