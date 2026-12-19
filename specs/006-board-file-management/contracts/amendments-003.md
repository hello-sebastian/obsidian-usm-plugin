# Contract: Amendments to 003 (recorded, owner-approved in pre-spec)

**Feature**: `006-board-file-management` | **Date**: 2026-12-17 | **Amends**: `specs/003-board-editing/` contracts + spec

006 changes behaviors that 003 pinned. Each amendment below is a conscious decision recorded in pre-spec v2.9 (§9 execution tasks) and spec 006 Dependencies — the 003 documents are updated during the implementation phase (tasks.md carries the doc-update tasks), not silently.

## A. `hierarchy-note-format.md:29` — file name clause

**003 says**: "**File name**: derived from the title (sanitized); never rewritten by the plugin."

**006 amends to**: "File name: derived from the title (sanitized); never rewritten by the plugin **except through the Board File Management actions (006): structure moves, naming prefixes (FR-012/FR-013), collision suffixes (FR-020), and inline-rename file operations (FR-027). Outside those flows the name is still never rewritten.**"

**Scope guard**: the amendment applies to the four hierarchy types AND stories symmetrically (006 treats all board-linked notes uniformly); the 003 rendering cascades (title → alias → file name) are UNCHANGED — 006 only changes which file the cascade reads from.

## B. `hierarchy-note-format.md:11` + 003 FR-045/E-10 — duplicate naming

**003 says**: E-10 duplicate rule + `createNote` refusal (`board-file-writer.ts:74–85` returns null on collision).

**006 amends**: the E-10 suffix logic is PRESERVED for note creation; 006's NumericSuffixAdapter (FR-020) is the same convention (` 2`, ` 3`, …) applied by the organizer for runs and renames. No conflict — 006 references it, does not replace it. The 003 spec FR-045 wording gains a cross-reference to 006 FR-020.

## C. 003 FR-027 / FR-033 — creation location

**003 says**: notes created from a board land in the board's folder.

**006 amends (FR-030, informed assumption 2 — D10 interpretation, veto path)**: creation follows the structure preset — `none`/`flat` → board's folder (003 behavior preserved as the default); `by-type` → type folder inside it. Notes created outside a board are untouched (Obsidian's new-file settings govern). 003 FR-027/FR-045 gain the cross-reference.

## D. `board-file-format.md:47–49` — byte-preserved lines, duplicates, wikilink forms

**003 says**: non-link lines preserved byte-for-byte (:47); duplicates allowed (:48); four wikilink forms (:49).

**006 relies on, does not amend**: the copy strategy's re-point (FR-018) performs line surgery that MUST satisfy all three clauses for the non-owner board body — only the copied note's list-item link matches change; every occurrence; aliases/anchors preserved; all other lines byte-identical. The amendment record is a clarification entry: "006 FR-018 re-point is bound by :47–:49."

## E. `board-file-format.md:57` — never corrupts user content

**003 says**: "the plugin never overwrites or deletes user content outside the link list, and never mutates frontmatter beyond the attributes it owns."

**006 amends to**: "…never overwrites or deletes user content outside the link list, and never mutates frontmatter beyond the attributes it owns **(+ the 006 title-slot fill on note files, FR-014, and the copy re-point in board link lists, FR-018)**. Board files themselves are never moved, renamed, copied, or deleted by 006 (FR-002)."

## F. `board-file-format.md:55` — "nothing is stored in plugin settings" (portability)

**003 says**: "all board-level relationships live in the board note + hierarchy notes — nothing is stored in plugin settings."

**006 clarification (NOT an amendment)**: 006's presets ARE plugin settings (`data.json`), but they are organization **preferences**, not board-level relationships. The 003 guarantees hold: the map is fully reproducible from board files alone; reinstall-safe reproduction is unaffected (presets reset to defaults — the vault keeps the organization the user ran). Recorded so future readers don't see a conflict.

## G. 003 "no persisted state" note

**003 context**: the plugin persisted no state beyond `data.json` settings.

**006 amends**: `data.json` gains three preset fields (persistence.md); the interrupted-run indicator stays in-memory (FR-025). No other persistence — no journal, no run plans, no copy registry (pre-spec D12/D15; data-model.md §5).

## Implementation-phase doc tasks (for /speckit.tasks)

1. Apply A–C, E wording edits to `specs/003-board-editing/contracts/hierarchy-note-format.md` + `board-file-format.md` + 003 `spec.md` cross-references (FR-027/FR-033/FR-045).
2. Record F and G as clarification entries in the 003 contracts' changelog sections.
3. Update ALL code comments asserting "never rewrites the file name" (§7.8 arch-S8 full list): `templates.ts:12–13`, `board-file-writer.ts:6,88–92`, `board-view.ts:1209,1484–1487` — each gains the 006 exception reference.
4. `src/domain/types.ts:4–6` comment (referenced in spec Dependencies) — verified: it pins the no-*persisted-state* claim ("the only persisted state is the `debugMode` setting"), which §G amends; update it for the three persisted board-file presets and add the dropdown-persistence note (§7.8 v2.6).
5. Fix the dead skill path in `AGENTS.md` (§7.16): `.github/skills/usm-e2e/SKILL.md` → `.opencode/skills/usm-e2e/SKILL.md` (verified: `.github/skills/` does not exist).
