# User Story Map for Obsidian (pre-alpha)

Renders a board note as a **2D visual user story map**: columns grouped by
**Activity → Task → Epic**, rows by **Release**. The map is a navigation and
editing surface: every change you make on it (drag, add, rename, duplicate,
delete) is written back to your Markdown notes, and with the plugin disabled
the board remains a plain, readable list of links.

## Screenshots

| Map view | Debug mode |
|----------|------------|
| ![User story map view](docs/screenshots/map-view.png) | ![Debug metrics panel](docs/screenshots/debug-panel.png) |

> Screenshots are captured from a real Obsidian instance (Desktop). Replace
> the files in `docs/screenshots/` with your own captures before release.

## Features

- **2D grid** — hierarchical column headers (Activity → Task → Epic) and one
  row per Release, laid out with CSS Grid (no manual geometry).
- **Sticky headers** — column headers stay pinned while scrolling down, row
  headers while scrolling right; the corner cell pins to both.
- **Full editing on the map** — drag & drop to move or copy objects, hover
  "+" buttons to add, a context menu to edit, rename, duplicate or delete,
  and inline title editing. Splitscreen editing opens the note beside the map.
- **Live updates** — edit a note or the board file and the map re-renders
  automatically (debounced), no reload needed.
- **Empty groups stay visible** — an activity or task without epics renders
  as an empty header group, right after it is added and after its last epic
  leaves.
- **Incomplete-data resilience** — a story missing a hierarchy link (or with
  no frontmatter at all) is grouped into the dedicated **Unassigned** column
  or row. Broken links render as dimmed, inert placeholders. Nothing crashes.
- **PL/EN field synonyms** — `activity`/`aktywność`, `task`/`zadanie`,
  `epic`/`epik`, `release`/`wydanie`/`row` are all recognized
  (case-insensitive).
- **XSS-safe** — every note-derived string is inserted as a text node; note
  content can never execute as markup.
- **100% local** — no network calls, no telemetry, no data leaves the vault.
- **Mobile-friendly** — responsive column sizing keeps the map usable on
  phones and tablets; dragging works with touch (long-press).

## Installation

### From the community plugin list

1. In Obsidian: **Settings → Community plugins** (turn off Restricted mode if
   prompted).
2. Select **Browse** and search for **User Story Map**.
3. Select **Install**, then **Enable**.

### Manual

1. Build the plugin (see [Development](#development)) or download the release
   assets.
2. Copy `main.js`, `manifest.json`, and `styles.css` into
   `<Vault>/.obsidian/plugins/obsidian-usm-plugin/`.
3. In Obsidian: **Settings → Community plugins** → enable **User Story Map**.

## Usage

### 1. Create a board note

A board is any note whose frontmatter contains `usm-board: true`. The body is
a single flat, display-order list of wikilinks — hierarchy notes (releases,
activities, tasks, epics) and stories interleaved together, one per line:

```markdown
---
usm-board: true
---

- [[v1.0]]
- [[Onboarding]]
- [[Sign up]]
- [[Registration]]
- [[Validate email]]
- [[Create account]]
- [[v2.0]]
- [[Billing]]
```

| Frontmatter attribute | Type | Default | Description |
|-----------------------|------|---------|-------------|
| `usm-board` | boolean | — | Required. Only `true` activates the map view. |
| `usm-view` | string | `map` | Last-selected view (`map`, `edit`, `preview`). Unknown values fall back to `map`. |

Rules:

- **The order IS the display order** — releases order the rows, epics order
  the columns (nested by consecutive grouping along the epic → task →
  activity chain), stories render in body order.
- **Duplicates are allowed** — each occurrence renders a separate card.
- **Broken links** (target note does not exist) render a dimmed placeholder
  card; the map never crashes.
- Non-wikilink lines (headers, text, comments) are preserved byte-for-byte
  and ignored for structure.

### 2. Hierarchy notes

Releases, activities, tasks and epics are plain notes marked with a
`usm-object` frontmatter flag. Tasks and epics carry their parent relation as
a wikilink:

```markdown
---
usm-object: epic
title: "Registration"
task: "[[Sign up]]"
---
```

The plugin creates these notes for you through the "+" buttons and the
context menu; you can also create them by hand. Unknown flag values are
ignored (the note is treated as a story).

### 3. Add attributes to story notes

Each story note's frontmatter positions it on the map. Relations are
**wikilinks to hierarchy notes**:

```markdown
---
story: "Validate email"
activity: "[[Onboarding]]"
task: "[[Sign up]]"
epic: "[[Registration]]"
release: "[[v1.0]]"
---

As a user I want to validate my email so that my account is confirmed.
```

| Attribute | Accepted names (case-insensitive) | Role |
|-----------|-----------------------------------|------|
| Activity | `activity`, `aktywność` | Top-level column group (derived through the epic chain; an explicit value must match) |
| Task | `task`, `zadanie` | Second-level column group |
| Epic | `epic`, `epik` | Third-level column group (leaf column) |
| Release | `release`, `wydanie`, `row` | Row; also the card footer badge |
| Story | `story` | Explicit card title (first in the cascade) |
| Title | `title` | Card title fallback (second in the cascade) |

- **Missing relations** place the story in the **Unassigned** column or row
  (the Unassigned release row comes first) — no error, no crash.
- The note **body is not rendered** on the map; the card shows the title and
  the Release badge only.

### Card title cascade

The card title is resolved in this order (first non-empty value wins):

1. `story` frontmatter attribute
2. `title` frontmatter attribute
3. First alias of the note
4. File name (without extension)

### 4. Open the map

Open the board note — it renders in the visual map view automatically. Use
the **view-switch button** in the pane header to switch to the Markdown view
and back; the choice persists in the note's `usm-view` frontmatter.

## Editing on the map

- **Drag & drop** — drag a story card, an epic/task/activity header, or a
  release header to move it; drop slots highlight where it lands. Hold
  **Alt** while dragging to **copy** instead of move. On touch, long-press to
  start a drag. **Escape** cancels. While a move is being written, the source
  stays dimmed until the map updates.
- **Add** — hover (or focus) an activity/task/epic header and click the
  **"+"** button to add a sibling after it. On an empty or partially built
  board, level buttons walk you up the ladder: **Add activity** →
  **Add task** → **Add epic**. Each release row carries its own
  **"+ Add release"** button.
- **Context menu** — right-click (or long-press) any object for
  **Edit**, **Rename**, **Duplicate** and **Delete** (releases also offer
  **Add release**). **Edit** opens the note in a split view beside the map.
- **Rename** — renames the title in place; the note file keeps its name.
- **Duplicate** — creates a copy with a fresh unique title. For objects with
  children you choose: duplicate empty, or duplicate with contents.
- **Delete** — deletes the object. For objects with children you choose:
  delete with contents, or delete but keep contents (children stay, with the
  deleted object's relation cleared). Stories delete directly.
- **Inline editing** — newly added objects open with the title editor
  focused; type the title and confirm.

## Settings

| Setting | Default | Description |
|---------|---------|-------------|
| **Debug mode** | off | Shows a metrics overlay on the map view: FPS, rendered story count, and last render duration (ms). |

## Development

```bash
npm install        # install dependencies
npm run dev        # compile in watch mode (src/obsidian/main.ts → main.js)
npm run build      # type-check + production build
npm run lint       # ESLint (eslint-plugin-obsidianmd)
npm test           # full suite: unit + integration + performance
npm run test:unit       # core logic (parser, attributes, model, sanitize)
npm run test:integration  # full pipeline against the fixtures
npm run test:perf       # render performance on a defined board size
```

The automated suite runs in Node.js (no Obsidian instance required) against
the versioned fixtures in `tests/fixtures/`.

Repo-side Figma component-sync tooling (the `/usm-figma-sync` skill) and the
design-system catalog it regenerates are documented separately:
[docs/figma-sync.md](docs/figma-sync.md) · [docs/catalog.md](docs/catalog.md).

## Privacy

The plugin operates 100% locally. It makes no network requests, collects no
telemetry, and never sends vault content or note metadata anywhere.


## License

USM Obsidian Plugin
Copyright (C) 2026 Sebastian Sikora
https://github.com/hello-sebastian/usm-obsidian-plugin

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
