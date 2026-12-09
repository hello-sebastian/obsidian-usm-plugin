# Data Model: Board Editing & Interactions

**Feature**: `003-board-editing` | **Date**: 2026-11-27

The plugin owns no persistent state beyond the board note (frontmatter + body) and the individual notes in the vault (stories + hierarchy notes). The only persisted plugin-level settings remain the 001-era settings (`debugMode`). All runtime state (inline edit, drag session, focus) is ephemeral UI state, never persisted.

## E-01: Board note (source)

Markdown file in the vault, flagged `usm-board: true`.

| Aspect | Rule |
|--------|------|
| Flag | Frontmatter attribute `usm-board: true`. Without it, the file is a plain note — the plugin does not interfere. |
| Config | Frontmatter attributes: `usm-view` (`map` / `edit` / `preview`, default `map`). The 001-era `usm-release-order` attribute is **removed entirely** (clean break). Unknown frontmatter attributes are ignored. |
| Body | A single, interleaved, display-order list of wikilinks — hierarchy notes (releases, activities, tasks, epics) and stories together in one flat list, one link per line. The order IS the display order everywhere. Lines that are not wikilinks (headers, free-form text, comments) are preserved byte-for-byte and ignored for structure. |
| Portability | Plain Markdown without the plugin: readable, ordered, self-describing. |

## E-02: Story note (source)

Markdown file referenced by a wikilink in the board body.

| Aspect | Rule |
|--------|------|
| Relation | Relations are **wikilinks** to hierarchy notes: `epic`, `task`, `release` (required for placement; missing → Unassigned). `activity` is derived through the epic→task→activity chain (stored optionally as a wikilink; if present it must match the derived value — a mismatch places the story in the Unassigned epic/task group). |
| Title | Cascade: `story` → `title` → first alias → file name (unchanged from 001). |
| Body | Free-form; never rendered on the map; never modified by the formatting module. |
| Duplicates | No separate flag; the board file may list the same note multiple times (each occurrence renders a separate card, existing 001 semantics). |

## E-03: Release note (new)

| Aspect | Rule |
|--------|------|
| Flag | Frontmatter: `usm-object: release` (value = type). |
| Relations | None (top-level). |
| Title cascade | `title` → first alias → file name. |
| Position | Linked in the board body; body order determines row order. Stories whose `release` relation points to this note render in this row, in body order. |

## E-04: Activity note (new)

| Aspect | Rule |
|--------|------|
| Flag | Frontmatter: `usm-object: activity`. |
| Relations | None (top-level). |
| Title cascade | `title` → first alias → file name. |
| Position | Linked in the board body. Column order is determined by the body order of **epic** notes (see E-06); activity notes order the header block — the Activity/Task/Epic nesting is derived by consecutive-grouping the epics along their epic→task→activity chains, preserving the 001 section-based layout semantics. An activity note without epic descendants materializes as an empty header group after the epic-derived groups (FR-068). |

## E-05: Task note (new)

| Aspect | Rule |
|--------|------|
| Flag | Frontmatter: `usm-object: task`. |
| Relations | `activity: [[Activity]]` (parent). |
| Title cascade | `title` → first alias → file name. |
| Position | Linked in the board body (its epic children are linked after it in body order). A task note without epic descendants materializes as an empty task nested under its parent activity's group (FR-068). |

## E-06: Epic note (new)

| Aspect | Rule |
|--------|------|
| Flag | Frontmatter: `usm-object: epic`. |
| Relations | `task: [[Task]]` (parent). |
| Title cascade | `title` → first alias → file name. |
| Position | Linked in the board body; body order determines column order. Stories whose `epic: [[Epic]]` relation points to this note render in this column, in body order. |

## E-07: Board link list (derived)

One ordered list of entries per body line, parsed from the board file body:

| Field | Type | Derivation |
|-------|------|------------|
| `index` | `number` | Order of appearance in the body. |
| `targetPath` | `string` | Resolved note path (or `null` for broken links). |
| `kind` | `'story' \| 'release' \| 'activity' \| 'task' \| 'epic'` | `story` unless the note carries the `usm-object` flag, in which case the flag's value. |
| `displayText` | `string` | Link alias or file name. |
| `isBroken` | `boolean` | `true` when the target note does not exist. |

## E-08: Inline edit state (ephemeral)

| Field | Type | Notes |
|-------|------|-------|
| `targetPath` | `string` | Path of the note being renamed (or the first slot for inline creation). |
| `kind` | `'story' \| 'release' \| 'activity' \| 'task' \| 'epic'` | |
| `value` | `string` | Current input text. |

Discarded on Enter (committed), Escape (discarded), or outside click (committed); also discarded (no write) when the board DOM is torn down — view close, board re-render, or file unload. Never persisted.

## E-09: Drag session (ephemeral)

| Field | Type | Notes |
|-------|------|-------|
| `sourcePath` | `string` | Source object being dragged (story/epic/task/activity/release). |
| `mode` | `'move' \| 'copy'` | `copy` when Alt/Option is held. |
| `ghost` | `HTMLElement` | Preview clone glued to the cursor (grab offset frozen at drag begin; survives auto-scroll and source detachment). |
| `highlightedSlot` | `{index: number, kind: 'before-story' \| 'after-story' \| 'before-epic' \| 'after-epic' \| 'before-task' \| 'after-task' \| 'before-activity' \| 'after-activity' \| 'between-releases'}` | The drop slot currently targeted. |
| `autoScrollDirection` | `'up' \| 'down' \| 'left' \| 'right' \| null` | Edge-proximity state of the board's scroll region (the `view-content` area); band sized per R-02. |

Discarded on drop/cancel. Never persisted.

## E-10: Duplicate naming (pure function)

`computeDuplicateTitle(originalTitle, existingTitles) → newTitle`.

| Rule | Behavior |
|------|----------|
| Suffix | If the title ends in a number, increment it; else append ` 2`. |
| Uniqueness | Increment until the candidate is unique among the board note's folder siblings — scoped to their **titles and file names** (plus the board file's own name), since note creation enforces file-name uniqueness and a note's title can differ from its file name (the add and rename flows create such notes). A residual collision — a title whose sanitized form hits an existing file — refuses the duplicate and trashes the copies made so far; it never overwrites. |

## Validation rules

| Rule | Enforcement |
|------|-------------|
| Every hierarchy note MUST carry a valid `usm-object` flag with an accepted value (`release`, `activity`, `task`, `epic`); anything else is ignored for structure (treated as a story). | Parser-level validation at parse time. |
| Relations MUST be wikilinks to existing notes; missing relations fall back to Unassigned — no error, no crash. | Parser-level validation at parse time. |
| The board file body MUST contain only one flat list of links; a link to a missing note renders a broken placeholder but never blocks the board. | Defensive rendering. |
| All user-note content outside the link list MUST be preserved byte-for-byte by every write the plugin performs. | Formatter gate (single owner module). |

## Relationships

- Epic → Task → Activity: hierarchy chain (`epic.task → task.activity`).
- Story → Epic / Task / Release: story placement (`story.epic`, `story.task`, `story.release` — all wikilinks).
- Release: none (top-level).
- Activity: none (top-level).
- Board body → E-07 list → render model → DOM.
