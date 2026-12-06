# Idea Research: Figma ↔ code component sync

- **Slug**: figma-sync
- **Created**: 2026-11-28
- **Evidence confidence (overall)**: medium

## Users & Demand

- Observed pain (from user, 2026-11-28): buttons in the project are not instances of one component; they drift in style/appearance. No usage data or interviews exist — [ASSUMPTION].
- [NEEDS CLARIFICATION: who are the designers/developers in this repo, and what is the observed drift rate?]

## Prior Art

- **Figma Code Connect** (official, developers.figma.com) — bridges codebase ↔ Figma components; published via CLI/UI; shared with Figma MCP server so AI agents get real code context. CLI parsers: React, Web Components, SwiftUI, Jetpack Compose; UI is language-agnostic but limited (no property mapping, no dynamic examples). One-to-many supported. [source: developers.figma.com/docs/code-connect — ASSUMPTION that it fits Obsidian/TS plugin; Code Connect is not designed for Obsidian plugins]
- **Figma Variables ↔ Style Dictionary sync** — GitHub Actions workflow syncs Figma variables → tokens JSON → Style Dictionary → CSS custom properties (jamesiv.es; pegasusdesignsystem.com; designsystemscollective.com; github.com/gerard-figma/figma-variables-to-styledictionary). Bidirectional flows exist but are rarely auto-pushed without review. Enterprise plan required for Variables REST API in some pipelines. [source: jamesiv.es, github.com/gerard-figma, pegasusdesignsystem.com]
- **Tokens Studio / native export** — Figma has native variables export (Export modes), per recent design-token guides. [source: pegasusdesignsystem.com, designify.design, designsystemscollective.com]
- **This project already has a token system** — `figma-agent-manual.md` (2026-10-25) documents a 3-layer Figma token architecture (primitives → obsidian → semantic-colors) with a code contract (L2 = CSS custom property name), mapping Figma→CSS manually. [source: figma-agent-manual.md — internal, HIGH]

## Market & Context

- Common industry rule: **values may originate in Figma; names/structure originate in the repo** — two-way sync without a rule causes drift. [source: pegasusdesignsystem.com/blog/design-tokens-in-figma]
- Cost of doing nothing: style drift across components (observed: buttons diverging); manual re-implementation of Figma changes in code; repeated verbal description of design instead of visual reference.
- [NEEDS CLARIFICATION: whether Obsidian/community-plugin constraints (no build infrastructure for design assets) make full bidirectional sync impractical.]

## Data & Constraints

- Figma plan constraints: Variables REST API needs Enterprise plan (some pipelines); Code Connect needs Dev/Full seat on Professional/Organization/Enterprise. [source: github.com/gerard-figma/figma-variables-to-styledictionary, developers.figma.com/docs/code-connect]
- This project is a TypeScript/Obsidian plugin (not React/SwiftUI/etc.) — Code Connect parsers do not cover Obsidian components. [ASSUMPTION]
- figma-agent-manual.md says components are built on the Figma side (section 175:232 "Components": Story, Chips, Task Column, Icon variants, Release header, Release). [internal, HIGH]
- Obsidian theming is runtime (auto light/dark switch); the code contract requires live `var(--...)` — a sync pipeline that caches hex values would violate it. [internal, HIGH]

## Evidence Against the Idea

- Bidirectional sync is hard to keep correct: two sources of truth without a rule drifts; most prior art only safely syncs one direction (Figma→code) or requires review gates.
- Code Connect is designed for web/mobile codebases, not Obsidian plugins; property mappings assume React/SwiftUI/Compose — Obsidian's vanilla TS + CSS has no matching parser.
- Full sync of component *geometry/structure* (not just tokens) has no mature off-the-shelf tool; typically requires custom plugin/scripts.
- Idea scope mixes two goals (visual control in Figma + consistency in code) that are very different problems.

## Gaps & Open Questions

- [NEEDS CLARIFICATION: which components in this repo are the actual target (buttons? icons? release header?), and how they map to the Figma section]
- [NEEDS CLARIFICATION: the user's "profile" of the Inkling 2 mini model mentioned in the attachment — the attachment `figma-agent-manual.md` does NOT contain an Inkling 2 mini model profile section; this section appears to be missing from the attachment the user referenced]
- [NEEDS CLARIFICATION: sync direction & conflict-resolution rule]
- [NEEDS CLARIFICATION: who owns the Figma file/section]
- [NEEDS CLARIFICATION: what the "local model" refers to and how the sync is expected to run]
- [NEEDS CLARIFICATION: desired trigger — manual (on request) vs scheduled vs CI]

## Sources

- https://developers.figma.com/docs/code-connect — host: developers.figma.com (not on intake safe list; reached via web search, not fetched)
- https://pegasusdesignsystem.com/blog/design-tokens-in-figma — host: pegasusdesignsystem.com (not on safe list; reached via web search)
- https://github.com/gerard-figma/figma-variables-to-styledictionary — host: github.com (allowlisted)
- https://jamesiv.es/blog/syncing-figma-variables-with-github-actions-and-styledictionary — host: jamesiv.es (not on safe list; reached via web search)
- https://www.figma.com/resource-library/design-tokens — host: figma.com (not on safe list; reached via web search)
- file: figma-agent-manual.md (internal, 2026-10-25) — direct read
- https://www.figma.com/design/J3R2VCQfxw6crtOqMm76yY/USM-Obsidian-Board?node-id=175-232 (source for Components section; captured via Figma MCP get_metadata, not fetched)

---

## Follow-up — decision-stage blocking questions (2026-11-28)

The decision stage (2026-11-28) returned **needs-clarification**. The following blocking questions remain unanswered — no research was performed to invent answers:

- Which components are in scope initially? (buttons? icons? release header? — not stated; ASSUMPTION that buttons/icons are the pain)
- Who owns the Figma file/section (USM-Obsidian-Board, node 175:232) and what is the trigger? (manual on request vs CI — not stated)
- Sync direction and conflict-resolution rule? (code→Figma vs Figma→code vs both — not stated)
- What does "Inkling 2 mini model profile" (referenced by the user) refer to? The profile section is **missing** from the attachment `figma-agent-manual.md` — flagged, not fabricated.
- How components map between Figma node IDs (e.g. Symbols 7:16, 25:1995, 57:191, 59:901) and plugin source files? UI code is concentrated in `src/ui/` (board-renderer.ts, story-card.ts, dialogs.ts, drag-drop.ts, inline-edit.ts, en.ts, split-view.ts, debug-panel.ts); no component/node mapping files found by search (HIGH — grep of src/ for 'button' returned only ad-hoc UI files, not a components/ dir or a mapping table).

**Impact**: evidence strength remains weak; `/speckit.assess.decide` should not return `go` until these are answered.

---

## Follow-up — answers to decision-stage blocking questions (2026-11-28, interactive)

Clarified with the user:
- **Scope**: ALL components in the Figma "Components" section (Story, Chips, Task Column, Top instance, Icon set, Release header, Release) — not just buttons.
- **Ownership & trigger**: user/team own the file and trigger sync manually on request.
- **Conflict / direction**: user decides per case or collectively — NOT automatic two-way sync.
- **Inkling 2 mini profile**: refers to the attachment report `raport_synchronizacja_design_systemu_figma_kod_z_inkling_2_mini_markdown.md` (in Downloads). Read 2026-11-28. Key content:
  - Figma REST API is read-only for geometry/structure — writes require Figma Plugin API (remote MCP or local WebSocket bridge).
  - Architecture: 3 layers — tokens (single source of truth, ~70–80% of changes), `design-system.map.json` manifest in repo, then DSL/high-level tools (upsert_component_set etc.) if the model is unreliable.
  - Inkling 2 mini (26.4B MoE, 8/128 experts, ~48 effective layers, ~5.4B active params): MCP-Atlas 82.7%, DeepSWE 48.2%, SWE-bench Verified 79.2%, ScreenSpot Pro 76.5%; weak: ComplexConstraints v1.1 33.4%, MultiChallenge 50.0%. Recommend temperature 1.0/top_p 1.0/top_k 0, system prompts in English, ctx 32k–64k on 32GB machines; do not rely on prompt alone — enforce rules in MCP code; never allow deletion of ComponentSets; in-place updates only (never delete+redraw).
  - Recommended MCP: `southleft/figma-console-mcp` (default for rigorous DS) or official remote MCP + skills if a Full seat is available; Figma remote MCP is beta and write access limited to Drafts files.
  - Multiclass: local model is weak at long instruction lists — enforce token/validation/immutability rules in code.
  - Benchmark plan: 4 tests (read selection, Figma→code diff on one pad/variable, Code→Figma add variant in place, audit drifted buttons).
  - Final recommendation: pilot on Button with `southleft/figma-console-mcp`; enforce rules in code, not the prompt.

**Blocking questions now answered: 4 of 5** (component scope ✓, ownership/trigger ✓, direction/conflict ✓ [user-decides], Inkling profile ✓ [found]). **Still open:** how components map between Figma node IDs (Symbols 7:16, 25:1995, 57:191, 59:901) and plugin source files — the attachment report suggests a `design-system.map.json` manifest.
