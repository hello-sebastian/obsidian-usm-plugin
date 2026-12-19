# Contract: Inline Rename Upgrade and Note Creation (FR-027, FR-030)

**Feature**: `006-board-file-management` | **Modules**: `src/obsidian/board-view.ts` (MODIFY), `src/obsidian/board-file-writer.ts` (MODIFY) | **Layer**: `src/obsidian/`

Upgrades two existing flows so they stay consistent with the new file organization. Both are refinements of established interactions — the contracts below pin behavior changes only; everything else about the flows is unchanged.

## A. Inline card rename (FR-027, US6)

**Today**: inline edit commit (board-view.ts `startInlineEditForPath` onCommit, :1174–1180) and the context-menu rename (board-view.ts:1532) call `renameTitle(app, file, value)` — frontmatter-only, file name never touched (003 contract). `renameTitle` has exactly **2 call sites** in board-view.ts (:1179 inline onCommit, :1532 context menu — inventoried at task time).

**New**: commits route through `renameCardTitle(deps, file, typedTitle)` (vault-executor.md):

1. **Empty title** → no-op at BOTH entry points (inline editor + context menu): no write, no notice (FR-027, US6.4).
2. **Gate on** →
   a. The typed title is written to the canonical slot for the type (`story` for stories with `title` fallback, `title` for hierarchy) **unconditionally** — FR-027 requires the slot to receive the typed title on every successful gate-on rename, including notes that already carry a slot value (review A-1: the FR-014 empty-and-no-alias condition scopes the naming-action pre-rename fill only; conditioning this write would also invert gate-on/gate-off, since the gate-off path's `renameTitle` writes unconditionally). `renameTitle`'s existing cascade (board-file-writer.ts:87–98 — unconditional slot write) is reused as the writer. Value = typed title exactly, unsanitized in the slot (FR-029 rule 7).
   b. File renamed/moved to the organization target: FR-016 owner folder for shared notes (assumption 3, veto path — incl. the flagged **Leave in place** corner), structure preset applied within that folder, naming preset prefix applied (FR-029 sanitized; US6.1: `Task/Task - Fix login.md` under By note type + Full prefix).
   c. Collision → numeric suffix + notice telling the user (US6.3).
   d. Confirmation notice naming the new file (US6.1).
   e. Link updates performed by Obsidian via `fileManager.renameFile` (gate on — R-03); the plugin never rewrites bodies (FR-028).
3. **Gate off** → frontmatter-only update (existing `renameTitle` behavior — the 003 cascade stays the fallback path) + hint notice explaining the file was not renamed and how to enable the setting (US6.2). SC-004: this is the ONLY permitted gate-off modification.
4. **Multi-board strategy does NOT create copies on a single rename** (FR-027; a rename is not an organizing run — assumption 3 rationale).
5. Board re-render after the rename follows FR-011/R-07 (existing wiring + debounced trigger).

**Unchanged**: the inline editor UI itself (`src/ui/inline-edit.ts`), the context menu, the 003 title cascade for rendering (`resolveStoryCascade`/`resolveHierarchyCascade`), `renameTitle`'s frontmatter surgery (reused as the gate-off path and slot-fill writer).

## B. Note creation location (FR-030, informed assumption 2 — D10 interpretation, veto path)

**Today**: `createNote(app, boardFile, name, content)` (board-file-writer.ts:74–85) ALWAYS creates in the board's folder (003 FR-027); 5 call sites in board-view.ts (`handleAddStory`, `handleAddHierarchy`, `handleAddRelease`, duplicate flow, etc.).

**New**: placement resolved from the structure preset:

| Preset | Creation location |
|--------|-------------------|
| `none` | board's folder (today's behavior — 003 default preserved) |
| `flat` | board's folder |
| `by-type` | `<board folder>/<TypeFolder>/` per TypeTable (story → no `usm-object` → `Story/`; hierarchy → its type folder) |

1. The 5 call sites pass the resolver result; folder ensured per vault-executor.md rule 5 (ci merge, guarded create).
2. Notes created OUTSIDE a board are unaffected — Obsidian's own new-file settings govern (FR-030).
3. Duplicate-name refusal behavior (existing `createNote` null-return + `createUniqueNote` E-10 suffix logic) is preserved — 003 FR-045/E-10 scope amended only for the folder, not the naming (amendments-003.md).
4. The created note still gets its title slot written (plugin-created notes always carry the slot → FR-014 fill never fires for them, US2.4).

**Unchanged**: note content templates (`buildStoryNoteContent`/`buildHierarchyNoteContent`), the add-link-to-board flow, inline-edit-after-add.

## Test obligations

- Integration: FR-027 both gate states; collision suffix + notice; empty-title no-op ×2 entry points; shared-note owner-folder target; no copies on rename; gate-off = frontmatter-only + hint; **renaming a note that already has a slot value updates it to the typed title** (unconditional write — review A-1).
- Integration: FR-030 placement ×3 presets; duplicate refusal preserved; slot written on creation.
- E2E (`usm-e2e`): rename a card on `test-vault/` with gate on → file lands per preset, card title unchanged; gate off → frontmatter-only + hint.
- Regression: existing 003 formatting tests (`tests/integration/formatting-single-owner.test.ts`, `tests/unit/board-file-writer.test.ts`) stay green — `renameTitle`/`createNote` signatures may gain parameters but existing behavior for gate-off/None is byte-identical.
