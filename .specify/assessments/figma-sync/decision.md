# Decision: Figma ↔ code component sync

- **Slug**: figma-sync
- **Decided**: 2026-11-28
- **Verdict**: go
- **Artifacts reviewed**: intake.md? yes | research.md? yes (incl. follow-up) | problem.md | concept.md? yes

## Scorecard

| Criterion | Rating | Justification |
|-----------|--------|---------------|
| Problem validity | adequate | Real, owner-stated pain (drifting hand-rolled UI, verbal description). Observed but not quantified. |
| Evidence strength | adequate | Most blocking questions answered (scope ✓, trigger ✓, conflict rule ✓, Inkling profile ✓ from attachment). One mapping detail remains — a spec-level item, not blocking. |
| Value vs. inaction | adequate | Solves visible drift and verbal-description cost; benefit unquantified. |
| Feasibility / appetite | adequate | Option A (manifest + on-request sync) is credible at medium/weeks; model unreliability accepted and mitigated by code-enforced rules. |
| Strategic fit | adequate | Aligns with existing token system (figma-agent-manual.md) and project design-system goal; attachment report recommends the same direction. |
| Risk posture | adequate | In-place edits + no-deletion + Code Connect-style mapping + user-decides conflicts are credible mitigations; mapping complexity is the main unknown. |

## Verdict & Rationale

**Go** — problem is valid, evidence is adequate (blocking questions answered, remaining mapping detail is spec-level), and a recommended concept option (Option A) exists with clear in/out-of-scope boundaries. Handoff to `/speckit.specify`.

## If go — Handoff to `/speckit.specify`

- **Problem**: UI components in the Obsidian plugin (buttons, icons, release header, story/task-column elements, etc.) originate in the Figma "Components" section (USM-Obsidian-Board, node 175:232) but are hand-duplicated in code, causing style drift; today changes in either side are made manually and by verbal description.
- **Chosen approach**: Option A — manifest-driven mapping (`design-system.map.json`) of every component in the section to its code path + variants/props, with on-request, user-decides sync.
- **In scope / out of scope**: In — all components in the section (Story, Chips, Top instance, Task Column, Icon set, Release header, Release), token-aligned in-place edits, user-decides conflicts. Out — automatic two-way sync with no user gate; full geometry/structure sync of complex sub-trees; multi-platform; token pipeline rewrite; changes to the private Figma file's design content.
- **Success metrics**: all in-scope UI elements are instances of one component; on-request propagation between Figma and code; zero hardcoded component-style values in styles.css beyond the token contract.
- **Carried-forward open questions**: (1) how components map between Figma node IDs and plugin source files (`design-system.map.json` direction); (2) designers on the Figma side (who owns/edits the section); (3) exact propagation trigger (PR review vs. on-demand MCP command); (4) local-model MCP choice (`southleft/figma-console-mcp` vs. official Remote MCP + skills) — to be validated in specification/pilot.
