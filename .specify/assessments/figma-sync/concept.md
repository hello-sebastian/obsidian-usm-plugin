# Concept: Figma ↔ code component sync

- **Slug**: figma-sync
- **Created**: 2026-11-28
- **Recommended option**: Option A — Figma ↔ code mapping + on-request sync (small/medium)

## Options

### Option A — Mapping + on-request sync (manifest-driven, manual trigger)
- **Sketch**: A manifest (`design-system.map.json`) in the repo maps every Figma component in the "Components" section (Story, Chips, Top instance, Task Column, Icon set, Release header, Release) to its code path, variant/size/state props, and allowed variants. On request (manual, by the user/team), the local model applies a change in Figma or in code using an MCP layer with deterministic validation (token bindings, no deletion of ComponentSets, in-place edits). Conflicts are decided by the user per case or collectively.
- **Appetite**: medium (weeks)
- **Trade-offs**: wins — single source of truth, direct visual reference in Figma, aligned with the attachment report's recommendation, honors the user's choice (manual trigger, user decides). Sacrifices — not automatic; local model is unreliable at long instruction lists (ComplexConstraints 33.4%), so rules must be enforced in code; Code Connect has no native TS/Obsidian parser, so manifest is documentation-grade.
- **Rabbit holes**: variant/prop mapping per component (especially Icon with its 4-axis variant tree); in-place-edit semantics for existing components; keeping the manifest in sync as components evolve.

### Option B — Full token pipeline + two-way auto-sync (Figma Variables ↔ Style Dictionary + component writer)
- **Sketch**: A daemon/CI pipeline that re-syncs tokens (deterministic) and a component writer that pushes changes to Figma automatically.
- **Appetite**: large (months)
- **Trade-offs**: wins — near-automatic sync, drift minimized. Sacrifices — ignores user's manual-trigger and user-decides-conflicts requirement; heavy engineering; Enterprise-plan API constraints; conflict-resolution design is unsolved.
- **Rabbit holes**: conflict rules; API plan limits; protecting against accidental ComponentSet deletion at scale.

### Option C — Do nothing; manual maintenance with the token contract
- **Sketch**: Keep existing Figma token system and code contract; add a hand-maintained component↔node map table.
- **Appetite**: small (days)
- **Trade-offs**: wins — zero pipeline risk. Sacrifices — no real sync; verbal description persists; buttons stay hand-rolled.
- **Rabbit holes**: the map rots without ownership.

## Recommendation

**Option A** — directly addresses the goals and metrics (single source of truth, manual on-request propagation, user-decides conflicts), is consistent with the attachment report's recommendation (manifest + in-place edits + rules in code), and respects the user's clarified constraints. Option B is large and mismatched to the stated trigger/conflict model; Option C does not meet the goals.

## Out of Scope (for the recommended option)

- Automatic two-way sync with no user gate.
- Full geometry/structure sync of complex sub-trees.
- Multi-platform support beyond this Obsidian plugin.
- Token pipeline rewrite (existing token contract stays).

## Assumptions to Validate

- The attachment report's recommendation (southleft/figma-console-mcp or official Remote MCP + skills) is implementable for this plugin; autonomy of the local model is accepted as an experimental pilot.
- Figma section ownership: user/team own the file (USM-Obsidian-Board, node 175:232).
- The manifest format can be minimal (start with button, then expand to the full section).
- Local model discipline: enforce rules in code (in-place edits, no deletion, token bindings) — not via prompt alone.
