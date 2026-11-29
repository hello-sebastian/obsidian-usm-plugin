# Problem Definition: Figma ↔ code component sync

- **Slug**: figma-sync
- **Created**: 2026-11-28
- **Inputs used**: intake.md + research.md (updated with clarifications)

## Problem Statement

The UI components in this Obsidian plugin — buttons, icons, release header, Story/Task Column elements, and others — originate in a Figma design system section (USM-Obsidian-Board, node 175:232) but are hand-duplicated in code, so they drift in appearance and behavior (e.g. buttons are not instances of one component). Today, changes in either side are made manually and by verbal description; nothing keeps the two in sync and nothing makes a component change in Figma or in code propagate automatically.

Scope clarified 2026-11-28: ALL components in the Figma "Components" section, not just buttons. Trigger clarified: manual, on request. Conflict resolution: the user decides per case or collectively — not automatic two-way sync.

## Affected Users & Stakeholders

- **Users**: the developer(s) building the Obsidian plugin and the plugin's end users — they experience inconsistent UI.
- **Stakeholders**: the project owner (final call) — [NEEDS CLARIFICATION: designers on the Figma side].

## Goals

- A single linked source of truth for components between code and the Figma design system, so elements are instances of one component instead of hand-duplicated.
- On request, component changes in Figma or in code propagate to the other side, without verbal re-description.
- Visual intent remains inspectable in Figma (Dev Mode / MCP), not just verbal.

## Non-Goals

- Automatic two-way sync with no user gate — explicitly out of scope (user decides per case or collectively).
- Full geometry/structure sync of complex sub-trees — not in scope for an initial phase.
- Multi-platform support beyond this Obsidian plugin.
- Full token pipeline rewrite — the existing token contract stays.

## Success Metrics

- All UI elements in scope are instances of one component (baseline: currently hand-rolled and drifting; unknown count).
- On request, a change is propagated between Figma and code within a defined reviewable step (qualitative).
- Zero hardcoded component-style values in styles.css beyond the token contract (baseline: unknown).

## Cost of Inaction

UI drift continues; design intent is lost in verbal descriptions; every Figma-side change is re-implemented by hand in code; the existing token manual remains manually maintained and drifts independently.

## Open Questions

- [NEEDS CLARIFICATION: how components map between Figma node IDs (e.g. 7:16, 25:1995, 57:191, 59:901) and plugin source files — the attachment report suggests a `design-system.map.json` manifest]
- [NEEDS CLARIFICATION: designers on the Figma side (who owns/edits the section)]
- [NEEDS CLARIFICATION: how the propagation is triggered exactly (PR review? on-demand MCP command?)]
