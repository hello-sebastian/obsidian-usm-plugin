# Contract: Board File Format (003 — extended)

**Feature**: `003-board-editing` | **Date**: 2026-11-27

This contract **replaces** the 001-era `board-file-format.md` (the 001 format is out of scope; early development, no legacy support — see clarification Q2).

## File structure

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
- [[Release: v2.0]]
- [[Activity: Billing]]
- [[Task: First payment]]
- [[Epic: Invoicing]]
- [[Story: Invoice PDF]]
```

## Frontmatter attributes

| Attribute | Type | Required | Default | Description |
|-----------|------|----------|----------|-------------|
| `usm-board` | boolean | yes | — | Flag marking the note as a board. Without it, the plugin does not interfere. |
| `usm-view` | string | no | `map` | Last-selected view type. Accepted values: `map`, `edit`, `preview`. Unknown values fall back to `map`. |

**Removed**: the 001-era `usm-release-order` attribute is **removed entirely** (clean break). Body order IS the display order at every level.

Unknown frontmatter attributes are ignored — never cause an error.

## Body: interleaved ordered list of links

- The body is a single flat, **display-order** list of wikilinks, one per line.
- Every link is either a **story** (no `usm-object` flag on the target note) or a **hierarchy note** (release/activity/task/epic — identified by the `usm-object` frontmatter flag on the target note).
- The order IS the display order:
  - Releases (row order) as they appear in the body.
  - Epics (column order) as they appear in the body. Columns nest by consecutive grouping of the epic→task→activity chain (same semantics as 001).
  - Stories within a column render in body order; stories in a row render in body order.
- Every line that is not a wikilink (headers, free-form text, comments, empty lines) is **preserved byte-for-byte and ignored for structure**.
- **Duplicates are allowed**: each occurrence of a link renders a separate card, in order of appearance.
- Wikilink forms: `[[Note name]]`, `[[Note name|alias]]`, `[[Note name#heading]]`, `[[Note name#^block]]`. The resolved target is the note; the display alias is used as fallback link text.
- **Broken links** (target note does not exist) render a dimmed placeholder card; the map never crashes.

## Portability guarantees

1. **Self-describing**: a reader (human or AI agent) without the plugin can determine all objects, their order, their relationships (hierarchy via the target notes), and board-level configuration from the file alone.
2. **Survives sync/copy**: all board-level relationships live in the board note + hierarchy notes — nothing is stored in plugin settings.
3. **Reinstall-safe**: re-enabling the plugin after uninstall reproduces the identical map.
4. **Never corrupted by the plugin**: the plugin never overwrites or deletes user content outside the link list, and never mutates frontmatter beyond the attributes it owns (`usm-view`; the hierarchy-note flags on hierarchy notes).
