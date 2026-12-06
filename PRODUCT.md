# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Product owners / PMs who map features, user stories and releases, and prioritize work, inside Obsidian. Audience is mixed PL/EN (field synonyms: `activity`/`aktywność`, `task`/`zadanie`, `epic`/`epik`, `release`/`wydanie`/`row`).

## Product Purpose

Obsidian community plugin (`User Story Map`) that renders a board note (frontmatter `usm-board: true`) as a read-only 2D visual user story map: columns by Activity → Task → Epic, rows/sections by Release. The map is an auto-updating projection of the Markdown source — the source file is never modified. Its job is to make a roadmap and priorities legible at a glance and clickable (card or wikilink header → opens the linked note).

## Positioning

Read-only by design: the map is a navigation surface, not an edit surface. Live re-render (debounced) after any frontmatter or wikilink change, without reload. Incomplete data is resilient by design — a story missing any attribute falls back to an Unassigned section at that level and broken links render as dimmed placeholder cards; nothing crashes. With the plugin disabled, the board remains a plain readable list of links.

## Operating Context

User-story-mapping workflow in Obsidian. The board note is an ordered list of wikilinks — one story per line — and order drives column grouping and default Release order; duplicates render as separate cards. Story notes use frontmatter attributes (`activity`, `task`, `epic`, `release`, `story`); value matching is case-insensitive with PL/EN synonyms accepted. The map renders automatically on board open; toggling to raw Markdown (`Open as Markdown` / `Open as User Story Map`) never modifies the file. The plugin is a viewer: no editing, no API, no triggers.

## Capabilities and Constraints

- 2D layout: hierarchical column headers (Activity → Task → Epic), sticky column headers, one section per Release (Unassigned first); release-section layout already applied in `Unreleased`.
- Live updates: re-render on frontmatter or wikilink change, debounced.
- Incomplete-data resilience: Unassigned fallback at every level; broken links as dimmed placeholder cards.
- 100% local: no network requests, no telemetry, nothing leaves the vault.
- XSS-safe: every note-derived string is inserted as a text node.
- Mobile-friendly: responsive column sizing.
- Debug mode (setting): FPS, rendered story count, last render duration (ms).
- Pre-alpha, v0.1.0; features and layout may shift.

## Brand Commitments

No binding visual aesthetic recorded. Product name: **User Story Map** (2026, Sebastian Sikora, GPL-3.0-or-later). Do not invent testimonials, customer names, benchmarks or press.

## Evidence on Hand

- `docs/screenshots/map-view.png`, `docs/screenshots/debug-panel.png` (captured from a real Obsidian instance).
- `tests/fixtures/` — versioned fixtures; `test-vault/` — committed test vault for real Obsidian instances.
- `specs/` — design-source docs (001 story map, 002 test env, 003 board editing, 004 figma sync, 005 design-system catalog).
- No testimonials, case studies, demo data or customer names exist — future work must not fabricate them.

## Product Principles

- Read-only by design — the map is a view, the vault is the source of truth.
- Zero new infrastructure — workflow lives entirely inside Obsidian (board note + story notes), no extra tools or API.
- Resilience over completeness — missing or broken data renders as a predictable map, never a crash.
- Privacy by default — no network, no telemetry, no vault content leaves the machine.

## Accessibility & Inclusion

No product-specific accessibility standard established. Responsive mobile sizing is a layout constraint, not an announced standard.
