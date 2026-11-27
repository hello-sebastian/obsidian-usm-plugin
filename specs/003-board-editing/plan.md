# Implementation Plan: Board Editing & Interactions

**Branch**: `003-board-editing` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-board-editing/spec.md`

## Summary

The board gains a full manipulation layer: drag & drop reordering/moving (stories, epics, tasks, activities, releases — with children), creation of new objects (story/epic/task/activity/release) via buttons, the hover + button, empty states and context menus, inline rename, delete with children-confirmation dialogs, duplicate via the menu or drag & drop + Alt/Option, click-to-split-view editing (board left, native Markdown editor right), Space-panning, empty states, and a single board-Markdown formatting module that orders the links without ever touching user notes outside the link structure.

The architectural pillar: **epics, tasks, activities and releases become first-class notes** (linked from the board file body, interleaved in display order, with `usm-object` frontmatter flags and wikilink relations). Stories keep being notes, but their hierarchy relations become wikilinks to hierarchy notes instead of text values. The 001 appearance-based grouping and `usm-release-order` are superseded by body-order-is-display-order (clean break — early development, no users, no migration).

## Technical Context

**Language/Version**: TypeScript 5.8 (strict), Node.js LTS (build toolchain), bundled with esbuild → single `main.js`

**Primary Dependencies**: Obsidian API (installed, no new runtime dependencies — constitution Principle I & VII), Vitest + jsdom for tests, esbuild for bundling. Native APIs only (Pointer Events, CSS classes, Obsidian APIs); no drag & drop library.

**Storage**: Vault Markdown files. A board note (frontmatter `usm-board` / `usm-view` + body ordered link list). Hierarchy/story notes carry relations as frontmatter wikilinks. Reads exclusively via `metadataCache`; writes exclusively via the Vault API (`vault.create`, `vault.process`), one owning module for board-file writes.

**Testing**: Vitest (unit + integration + performance) in `tests/`, plus the manual/E2E environment defined by 002-e2e-test-env (committed `test-vault/`) for human-facing interactions (drag & drop ghosts, smooth scroll, dialogs, split view). New domain logic follows TDD (constitution Principle III).

**Target Platform**: Obsidian Desktop and Mobile (iOS/Android) — multiplatform; `isDesktopOnly: false`.

**Project Type**: Obsidian community plugin (dual-mode: visual map view + native Markdown editor, plus the new side-by-side split editing).

**Performance Goals**: Interaction-level feedback (ghost/highlight/auto-scroll) must feel immediate (no perceptible lag); full model rebuild + re-render within ~2s of an external change (same bound as 001); smooth (non-instant) viewport scrolling on additions/renames; no full re-render per pointer-move frame (event-driven re-render only).

**Constraints**: 100% local (no network, no telemetry); native Obsidian look & feel (no inline styles — visual styling in `styles.css` with Obsidian CSS variables; only structural geometry via CSS custom properties); zero XSS (text nodes only, no innerHTML); single-module board-file formatting; atomic, non-destructive writes; no overwriting or deleting user content; no keyboard-focus delete/pan beyond the scoped behavior (focus-driven delete is deferred).

**Scale/Scope**: Hundreds of stories and a few dozen releases; unassigned states at every level; per-object inline editing; no hard scale limit (same policy as 001).

## Constitution Check

*GATE: must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Gate | Status | Notes |
|------|--------|-------|
| I — Official Obsidian API only; no Node/Electron APIs | ✅ | All file ops via `vault`/`metadataCache`; no `fs`. Split view via `workspace.getLeaf` / `leaf.openFile` (official). |
| I — Native look & feel; reuse Obsidian UI | ✅ | Native `Modal`/`Menu`/`FileView`/`workspace` APIs; CSS variables in `styles.css`. No plugin-implemented text editor; the right pane is Obsidian's native Markdown view. |
| II — Locality, privacy, XSS, fault tolerance | ✅ | No network; text-node insertion only; atomic `vault.process` writes; defensive handling of broken links and missing files. |
| III — Lifecycle & cleanup | ✅ | All events/intervals/listeners registered via register* / component APIs. |
| III — TS strict | ✅ | `strict: true`; no `any`. |
| III — TDD for domain logic | ✅ | Board-file formatting, object templates, duplicate naming, grid-model derivation — all new pure logic get failing tests first. |
| IV — UX/UI accessibility & theme | ✅ | Obsidian color variables; keyboard-focus-driven delete deferred by the feature spec itself (documented). |
| IV — 2D navigation & empty states | ✅ | Overflow scroll in both axes; empty states per spec. |
| V — metadataCache-only reads | ✅ | No disk reads for render; reuse 001's event pipeline (`metadataCache` + `vault`, debounced). |
| V — Native layout, no per-frame re-render | ✅ | CSS Grid layout; drag feedback via cloned DOM/CSS classes, no model rebuild per pointer-move frame. |
| VI — Self-describing, portable, readable board file | ✅ | Body is a flat ordered link list; frontmatter holds board-level settings; user notes preserved byte-for-byte. |
| VII — Pure functions, three-layer structure | ✅ | New pure logic lives in `src/domain/`; Obsidian adapters in `src/obsidian/`; DOM/UI in `src/ui/`. |

**Result: no violations — proceed to Phase 0.**

## Project Structure

### Documentation (this feature)

```text
specs/003-board-editing/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── contracts/
│   ├── board-file-format.md      # Rewritten board-file contract (body interleaved + hierarchy notes; usm-release-order removed)
│   ├── hierarchy-note-format.md  # New contract: usm-object flag + title cascade + parent relations
│   └── story-file-format.md      # Amended contract: relations are wikilinks to hierarchy notes
└── quickstart.md        # Phase 1 output
```

### Source Code (repository root)

```text
src/
├── domain/
│   ├── board-file.ts         # NEW: pure parse/serialize of the body (interleaved link list), user-note preservation, structural placement
│   ├── templates.ts          # NEW: note templates for story/release/activity/task/epic + title cascade helpers
│   ├── duplicate.ts          # NEW: duplicate title logic (incremented suffix, uniqueness)
│   └── (existing) board-model.ts, debounce.ts, sanitize.ts, types.ts
├── obsidian/
│   ├── board-file-writer.ts  # NEW: all vault mutations (create, rename, delete, move, duplicate, update link position) via vault.create/vault.process
│   └── (existing) board-parser.ts, board-view.ts, main.ts, settings.ts, story-attributes.ts
├── ui/
│   ├── drag-drop.ts          # NEW: pointer-driven drag & drop (ghost, 3px accent highlight, edge auto-scroll)
│   ├── panning.ts            # NEW: Space-panning (grab cursor, both axes)
│   ├── inline-edit.ts        # NEW: inline title editor (debounce, Enter/Escape/click-outside, smooth scroll-into-view)
│   ├── context-menu.ts       # NEW: per-type context menu builder (native Menu)
│   ├── dialogs.ts            # NEW: delete/duplicate confirmation modals
│   ├── split-view.ts         # NEW: side-by-side split-view editing (left = board, right = native Markdown)
│   └── (existing) board-renderer.ts, story-card.ts, debug-panel.ts, en.ts
└── styles.css             # extended: drag ghost/highlight, panning cursor, inline-edit field, empty states, split layout
```

**Structure Decision**: Single Obsidian plugin — the existing three-layer structure (`domain` / `obsidian` / `ui`) is extended, not re-organized. New modules live in the same layers (pure logic in `domain/`, adapters in `obsidian/`, DOM in `ui/`), keeping the constitution's strict boundaries. No new top-level packages.

## Complexity Tracking

*No constitution violations anticipated — no entries.*
