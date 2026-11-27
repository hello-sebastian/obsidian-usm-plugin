# Contract: Story File Format (003 — amended)

**Feature**: `003-board-editing` | **Date**: 2026-11-27

A story file is a plain Markdown note referenced by a wikilink in the board body. This contract **amends** the 001-era story-file contract (relations are now wikilinks to hierarchy notes — the 001 plain-text values are out of scope; early development, no legacy support).

## Frontmatter attributes

| Canonical attribute | Accepted field names (case-insensitive) | Type | Required | Description |
|---------------------|------------------------------------------|------|----------|-------------|
| Activity | `activity`, `aktywność` | wikilink (optional) | no | Top-level column group. Derived through epic→task→activity; an explicit value must match the derived value, else the story renders in the Unassigned epic/task group. |
| Task | `task`, `zadanie` | wikilink | no | Second-level column group. |
| Epic | `epic`, `epik` | wikilink | no | Third-level column group (leaf column). |
| Release | `release`, `wydanie` | wikilink | no | Row (vertical axis). Missing → Unassigned release section (first row). |
| Story | `story` | text | no | Explicit card title (first in the title cascade). |
| Title | `title` | text | no | Card title fallback (second in the cascade). |

## Rules

- **Relations are wikilinks** to hierarchy notes (epic/task/activity/release). Unknown attributes are ignored.
- **Value matching** is case-insensitive for titles (`Login` and `login` are the same value).
- **Missing attributes**: any missing attribute places the story in the corresponding Unassigned section — no error, no crash.
- **Duplicates**: each occurrence of the story's link renders a separate card, in order of appearance.
- **Broken links** (target note missing) render a placeholder card.

## Title cascade (FR-009)

The card title is resolved in this order (first non-empty value wins):

1. `Story` frontmatter attribute
2. `title` frontmatter attribute
3. First alias of the note (from `metadataCache` aliases)
4. File name (without extension)

## Example

```markdown
---
story: "Validate email"
activity: "[[Onboarding]]"
task: "[[Sign up]]"
epic: "[[Registration]]"
release: "[[v1.0]]"
---

Body text (not rendered on the map).
```
