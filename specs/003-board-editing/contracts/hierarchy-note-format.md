# Contract: Hierarchy Note Format

**Feature**: `003-board-editing` | **Date**: 2026-11-27

A hierarchy note (release, activity, task, epic) is a plain Markdown note whose frontmatter marks it as a hierarchy object. Notes are created by this plugin via the standard "+" / context-menu / empty-state flows; they remain fully readable plain Markdown without the plugin.

## Shared rules

| Rule | Description |
|------|-------------|
| Flag | Frontmatter attribute `usm-object: release\|activity\|task\|epic` (value = the type; accepted values are the four types). Unknown values are ignored for structure (the note is treated as a story). |
| Title cascade | `title` → first alias → file name (without extension). |
| Body | Free-form; never rendered on the map; never modified by the formatting module. |
| Language | English titles/labels (consistent with the plugin's `en` dictionary). |

## Per-type frontmatter

| Type | Required/significant attributes | Description |
|------|----------------------------------|-------------|
| Release | `usm-object: release`, `title` | Top-level (no parent). Linked in the board body; body order = row order. Stories whose `release` relation points to this note render in this row. |
| Activity | `usm-object: activity`, `title` | Top-level (no parent). Linked in the board body; body order = column order. |
| Task | `usm-object: task`, `title`, `activity: "[[Activity]]"` | Parent = activity (wikilink). |
| Epic | `usm-object: epic`, `title`, `task: "[[Task]]"` | Parent = task (wikilink). |

## Rules

- **Parent relations** are wikilinks to hierarchy notes of the expected type (task→activity, epic→task). Unknown or broken parent links degrade the column/row to an Unassigned group (no error, no crash).
- **Unknown attributes** are ignored.
- **File name**: derived from the title (sanitized); never rewritten by the plugin.
- **Position**: the note is linked in the board body; body order IS the display order everywhere.

## Example (Epic)

```markdown
---
usm-object: epic
title: "Registration"
task: "[[Sign up]]"
---

Free-form body text (not rendered on the map).
```
