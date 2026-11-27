# Test Fixtures — Coverage Matrix (003-era)

These fixtures are the single source of truth for the automated test suite.
They are plain Markdown notes that mirror the 003-era board and hierarchy
file formats (`specs/003-board-editing/contracts/`). The mock metadata cache
(T029–T032) builds a synthetic `App` from them — no Obsidian runtime is
required.

## Files

| File | Role |
|------|------|
| `board.md` | Board note: `usm-board: true`, interleaved body (hierarchy + story links, display order). Non-wikilink lines are preserved verbatim and ignored by the parser. |
| `v1.0.md` / `v2.0.md` | Release notes (`usm-object: release`, `title`) — body order = row order. |
| `Onboarding.md` | Activity note (`usm-object: activity`, `title`). |
| `Sign up.md` | Task note (`usm-object: task`, `title`, `activity: [[Onboarding]]`). |
| `Registration.md` / `Login.md` | Epic notes (`usm-object: epic`, `title`, `task: [[Sign up]]`) — body order = column order. |
| `S1.md` | Complete story (epic/task/release relations, `story:` title). |
| `S2.md` | Story missing the epic relation → Unassigned epic column. |
| `S3.md` | No frontmatter at all → fully Unassigned. |
| `S4.md` | Polish field synonyms (`aktywność` / `zadanie` / `epik` / `wydanie`). |
| `S5.md` | Story missing the release relation → Unassigned release row. |
| `S6.md` | Broken epic wikilink (`[[Ghost epic]]`) → Unassigned epic cell. |

## Coverage matrix

| Scenario | FR | Fixture(s) |
|----------|----|-----------|
| Board flag detection (`usm-board: true`) | FR-001 | `board.md` |
| Body link list order (hierarchy + stories interleaved) | FR-003 | `board.md` |
| Complete story (all relations) | FR-004 | `S1.md` |
| Missing epic → Unassigned epic column | FR-011 | `S2.md` |
| No frontmatter → fully Unassigned | FR-011 | `S3.md` |
| Polish field synonyms | FR-012 | `S4.md` |
| Missing release → Unassigned release row | FR-011 | `S5.md` |
| Broken epic link → Unassigned epic cell | FR-018 | `S6.md` |
| Duplicate links → one entry per occurrence | FR-018 | `board.md` (line 12) |
| Broken link → placeholder | FR-018 | `board.md` (line 13) |
| Title cascade (story → title → alias → file name) | FR-009 | `S1.md` (story), `S2.md`/`S4.md`/`S5.md` (title), `S3.md` (file name) |
