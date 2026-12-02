# Feature Specification: Figma Component Sync

**Feature Branch**: `004-figma-component-sync`

**Created**: 2026-11-28

**Updated**: 2026-11-28 (scope re-scoped to infrastructure; trigger restructured to OpenCode skill)

**Status**: Draft

**Input**: User description: "Ta sekcja w figmie zawiera komponenty, które były podstawą do opracowania komponentów w projekcie — taki mini design system/ui kit. Chcę opracować moduł/warstwę, który będzie linkowała komponenty w kodzie z tymi w figmie. Docelowo chciałbym móc wprowadzać zmiany w komponentach i jeśli o to poproszę, żeby były one synchronizowane z projektem i w drugą stronę — kiedy będziesz tworzył komponent np. przycisk, żebyś rozrysował go jako komponent w figmie. Jednym z celów jest możliwość zachowania kontroli nad wyglądem bez konieczności uciążliwego opisywania wszystkiego słownie, dwa sprawdzenie jak lokalny model radzi sobie z utrzymaniem design systemu w figmie, trzy utrzymanie spójności (już teraz przyciski się nam rozjeżdżają w projekcie — nie są instancjami jednego komponentu / mają różne style)"

## Scope (infrastructure, not components)

This feature delivers the **sync infrastructure** — the layer that maps the Figma "Components" section to the code and supports on-request sync in both directions. It is deliberately not about creating components. Components are a *future use* of the layer (the Button is the canonical planned example), and any component creation exercised here is for test purposes only. Analogous to building the e2e test environment before writing the tests — the groundwork, not the tests. The developer trigger is an OpenCode skill invoked in the session (e.g. `/usm-figma-sync`) — human-in-the-loop, conversational, ad-hoc — not a headless `npm run` command. The skill invokes the deterministic scripts and drives the local agent for judgment steps; nothing else triggers the sync (the plugin does not call it, no CI trigger exists).

Per-component decisions (e.g. which Button states, which CSS class replaces the 5 hand-duplicated button classes, which design the new component should follow) are **out of scope** — this feature establishes the mechanism; the components are added later through it, at the user's request.

## Clarifications

### Session 2026-11-28

- Q: Do you accept the two architecture recommendations written into the spec as written — (1) two developer channels into one shared pipeline (chat conversational + `npm run figma-sync` headless/dry-run-by-default), and (2) the deterministic/agent division of labour (deterministic layer owns metadata/manifest/validation/mechanical edits/safety gate; the local agent owns design judgment)? -> A: Both accepted (Option A). Superseded in full — the two-channel concept was replaced by a single OpenCode skill channel (see the Q below); the division of labour stands as written.
- Q: Should the sync layer be restructured into an OpenCode skill-driven process (e2e-style checklist, invoked via chat) rather than a headless `npm run figma-sync` script? -> A: Yes — skill as the sole developer trigger; deterministic scripts retained as building blocks invoked by the skill; drop `npm run figma-sync` entirely (Option A).
- Q: Which access path should the sync infrastructure use to reach the private team file — official remote Figma MCP (beta, write limited to Drafts files), the local `southleft/figma-console-mcp` (npx + `FIGMA_ACCESS_TOKEN` + Figma Desktop plugin bridge), or a custom script over the Figma REST/Plugin API? -> A: `southleft/figma-console-mcp` — local npx + `FIGMA_ACCESS_TOKEN` + Figma Desktop plugin bridge; the official remote MCP is not used for this private team-owned file (beta write limited to Drafts files, requires eligible plan/Full seat).

- Q: Where should the manifest, audit record, and sync-state live — version-controlled as repo-root files (e.g. `design-system.map.json` + `sync-audit.json` + `sync-state.json`), or in a local gitignored directory (e.g. `.usm-sync/` at the repo root)? -> A: Repo-root version-controlled files — `design-system.map.json` (manifest) + `sync-audit.json` (audit record) + `sync-state.json` (last-sync state).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Component linkage between code and Figma (Priority: P1)

An Obsidian plugin developer works on the plugin's UI (story cards, task columns, activity/task/epic header cells, icon usages, release header/sections). Every component in the Figma "Components" section (USM-Obsidian-Board, node 175:232) — Story, Chips, Top instance, Top instance header /Add button, Task Column, Icon frame, Release header frame, Release frame — is mapped to its corresponding code path, and every code component that exists is mapped to a Figma node — in both directions, at the granularity of the top-level components, with nested variant axes (Icon: 20 icons × Size × Fill × Active; Release header: Open/Close; Release: Open/Closed) tracked within the same mapping. The Button component is **not created by this feature**; the mapping layer must support adding it later without re-architecting.

**Why this priority**: This is the core of the idea — without linked components, drift persists.

**Independent Test**: Inspect one component in the plugin's code; confirm it maps to one Figma node (and vice versa); confirm no in-scope component is left unmapped.

**Acceptance Scenarios**:

1. **Given** a component in the plugin's UI, **When** the user queries the mapping, **Then** the corresponding Figma node is returned (and vice versa) — no verbal re-description.
2. **Given** drift between the two sides, **When** the user looks at Figma or at the sync report, **Then** the current state of each component is visibly reported (in sync / out of date / unmapped), not silently ignored.
3. **Given** Figma-side content that is not perfectly clean (e.g. two icons with identical names/attributes — Chevron Backward, ids 25:2036 and 25:2040), **When** the mapping is queried, **Then** the duplicate is reported to the user rather than silently accepted or merged.

### User Story 2 - On-request sync of component changes (Priority: P2)

When the user explicitly requests sync — by invoking the OpenCode skill in the chat session (e.g. "wygeneruj w figmie komponent przycisku we wszystkich stanach", "zastosuj przycisku w kodzie projektu") — a component change in Figma or in code is propagated to the other side, with the result reviewed and confirmed by the user before it is applied.

**Why this priority**: Drift is the observed pain; on-request syncing with a user gate is the direct mitigation.

**Independent Test**: Make a small change to a component (e.g. a variant of an existing component, or a test-purpose component); invoke the sync via the OpenCode skill in the chat session; confirm the other side is updated — or, where the change cannot be auto-propagated, the reviewable change is shown for the user to accept.

**Acceptance Scenarios**:

1. **Given** a change in Figma, **When** the user requests sync, **Then** the corresponding component in code is updated (or a reviewable change is proposed) within a defined review step that the user confirms.
2. **Given** a change in code, **When** the user requests sync, **Then** the corresponding Figma component is updated in place — without deleting or redrawing the existing component or breaking linked instances.
3. **Given** a change in the Figma component, **When** it is published as a library update (if the file is published as a library), **Then** consumers of the library can review the change (side-by-side or overlay view) and accept it in Figma — no update is silently applied to instances. If the file is not (or cannot be) published as a library, the change is instead reported to the user for direct in-Figma review/acceptance.
4. **Given** a future component created in code (e.g. the planned Button), **When** the user requests sync, **Then** the Figma side is created as a proper component (not a loose frame and not an instance) — the infrastructure must support this, though no such component is created by this feature itself.

### User Story 3 - Visual control without verbal description (Priority: P3)

The user inspects the visual intent of the component directly in Figma (Dev Mode / direct reference) instead of describing the appearance in prose.

**Why this priority**: The secondary goal — controllability of the UI look without tedious verbal descriptions.

**Independent Test**: Show the user a component; confirm they can check the design without asking for a verbal description.

**Acceptance Scenarios**:

1. **Given** a component question, **When** the user inspects it, **Then** the Figma-side visual reference is available without verbal description.

### User Story 4 - Local-model design-system maintenance check (Priority: P2)

The user verifies how the local model handles design-system maintenance in Figma — and leaves every sync with evidence, not verbal assurance.

**Why this priority**: The user's stated second goal — learning how a local model maintains a design system — is dropped entirely from the spec without this story.

**Independent Test**: Run a sync via the OpenCode skill in the chat session through the local agent; review the audit record; confirm that every change the model applied was user-confirmed and that no destructive/silent action was applied.

**Acceptance Scenarios**:

1. **Given** a sync run through the local model, **When** the user inspects the audit record, **Then** the record shows, per component, what the model proposed, what was applied (only after confirmation), and what was rejected or left pending.
2. **Given** an invalid or unsafe proposal (e.g. attempts to delete a component, redraw a ComponentSet, or replace the token system), **When** the model proposes it, **Then** the sync system refuses it mechanically — the model cannot override safety rules through its prompt.

### Edge Cases

- A component in Figma that has no code mapping, or vice versa — the sync MUST report it, not silently ignore it.
- A user requests sync when Figma/component state is inconsistent — the user is asked to decide (per case or collectively) before changes are applied.
- A change in one side is also in flight on the other side — the user is asked to choose the winner.
- A component in Figma is missing a required variant — the sync reports the gap rather than inventing one.
- A Figma component update touches hidden layers — Figma cannot visually compare those; the sync reports the gap rather than pretending a clean review is possible.
- Figma-side content is duplicated or stale (e.g. two identical Chevron Backward symbols, ids 25:2036 and 25:2040; dead variables per the manual's audit) — the sync reports it rather than merging, deleting, or inventing fixes.
- Figma is unreachable or the file cannot be read — the sync MUST leave both sides unchanged, MUST NOT half-apply, and MUST report the failure.
- The manifest (or the recorded sync state) is missing or out of date — the sync detects this, reports it, and establishes a fresh baseline before proposing changes.
- The sync invoked outside the chat session (e.g. via an automation runner) — no such channel exists in this feature: the skill is invoked by the developer in the session, per request; there is no silent/automatic path and no headless batch mode that applies changes without confirmation.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST maintain a canonical, machine-readable mapping between every component in the Figma "Components" section (Story, Chips, Top instance, Top instance header /Add button, Task Column, Icon frame, Release header frame, Release frame) and its corresponding code path — both directions. Top-level components are the mapping granularity; nested variant axes (Icon: icons × Size × Fill × Active; Release header: Open/Close; Release: Open/Closed) are tracked within the same mapping. The mapping is persisted in a version-controlled manifest named `design-system.map.json` (a documented default — see Assumptions). The manifest MUST support future components as unmapped/missing entries (e.g. `figmaNodeId: null`) without requiring a schema change. The Button is the documented exception — it is in the manifest today with a real `figmaNodeId` (`204:462`, Buttons section `198:287` — outside the Components section; user-confirmed deviation, audit run-20261201T003506-773721 — see contracts/manifest.md). This feature still creates no components.
- **FR-002**: The system MUST report unmapped or out-of-date components, and exactly what is out of date (`missing-figma-node`, `missing-code-path`, `manifest-hash-mismatch`, `variant-coverage-gap`, `duplicate-node-id`, `unmapped-entry`, `unknown-variant-axis` — the machine-readable reason set from data-model.md Entity 2), to the user — not silently accept missing linkage. The report is part of the sync result, not a separate side channel.
- **FR-003**: On user request (via the OpenCode skill), the system MUST propose sync of a component change (Figma→code or code→Figma) and require explicit user confirmation before applying. No change is applied silently — there is no headless/batch mode that applies changes without confirmation; the only trigger is the chat-skill flow, where every action is confirmed interactively.
- **FR-004**: Updates to existing Figma components MUST be in-place edits (edit of existing component/variants) — the system MUST NOT delete a Figma component and redraw it, because that would break linked instances in the project. Safety rules (no deletion, no token-system replacement, in-place edits only) are enforced by the sync system itself, not by the agent's prompt.
- **FR-005**: Conflicts between the two sides MUST be surfaced to the user; the user decides per case or collectively — no automatic resolution.
- **FR-006**: Visual appearance of a component MUST remain inspectable in Figma without verbal description (Dev Mode / direct Figma reference).
- **FR-007**: The infrastructure MUST support future component creation from code — a component created in code MUST be renderable in Figma on request, as a proper component (not a loose frame and not an instance), distinct from updating an existing component in place. The Button component is the canonical planned case; this feature itself creates no components except for test purposes. *(By design: no implementing task — its measurable proxy is SC-003 and the manifest fixture, not the Button itself.)*
- **FR-008**: Sync propagation MUST respect the existing token contract. Styles are already partially token-based in Figma (per figma-agent-manual.md — the audit counts were stale at plan time; actual counts are reported per run, never invented); the feature MUST extend the existing token system, not replace or rewrite it. Code visuals MUST use tokens, not hardcoded hex.
- **FR-009**: Figma-side updates MUST flow through Figma's library update flow when the file is published as a library: the Figma component is edited in place, a library update is published (with a change description), and the consumer reviews and accepts it in Figma (side-by-side or overlay view) — per instance or all at once. Publishing and review/accept are user-requested; the system MUST NOT overwrite instances silently. If the file is not published as a library or the user lacks publishing rights, the change is reported for direct in-Figma review/acceptance instead — never silently applied.
- **FR-010**: Every sync MUST leave a record of what happened — direction, outcome, what was applied after user confirmation, what was rejected, and the current sync status per in-scope component (in sync / out of date / unmapped) — available to the user to inspect without verbal description.
- **FR-011**: The system MUST capture the local-model design-system maintenance objective: every sync MUST leave an audit record sufficient for the user to check, after the fact, how the model behaved — what it proposed, what was confirmed, what was refused or left pending. The model is advisory input; the sync system itself enforces the safety rules and the confirmation gate.
- **FR-012**: The sync infrastructure MUST separate deterministic operations (manifest read/validate/update, drift/report computation, token-contract validation, code/CSS mechanical edits, audit-record writing) from judgment operations (design judgment, variant design, design-system maintenance, translating a conversational request into concrete edit operations, reviewing the diff). Deterministic operations MUST be reproducible and testable without an LLM; judgment operations MUST be performed by the local AI agent. Figma access — reads and in-place mutations — is session-side only: the skill (the OpenCode session via the figma-console MCP bridge) performs all Figma-side reads and mutations; the deterministic scripts never call Figma, never open a WebSocket, never resolve the token. The confirmation gate and the safety rules from FR-003/FR-004 live in the deterministic layer and MUST NOT be delegated to the agent's prompt.
- **FR-013**: The sync MUST be triggered through a single developer-facing channel: the OpenCode session via an on-demand skill (e.g. `/usm-figma-sync`) — human-in-the-loop, conversational, ad-hoc. The skill performs all Figma-side reads and mutations itself through the figma-console MCP — in-session, never from the deterministic scripts. The skill invokes the deterministic scripts for the deterministic portion (manifest maintenance, token-contract validation, mechanical code/CSS edits, audit/state writing); those scripts never read Figma themselves — they receive Figma metadata as JSON via file/stdin. The skill drives the local agent for judgment steps. There is no headless `npm run` channel, no plugin-side invocation, and no CI trigger; the Obsidian plugin never calls the sync infrastructure.
- **FR-014**: The deterministic layer (manifest read/write, validation, mechanical code/CSS edits) MUST be covered by automated unit tests, developed test-first (Red-Green-Refactor) in the existing test conventions; domain logic MUST be isolated from the Obsidian API and from the local agent. *(Constitution: TDD requirement — binding, not a preference.)*

### Key Entities *(include if data involved)*

- **Component mapping**: A link between one top-level Figma component and its code path, carrying name, Figma node ID, variant axes (Icon: icons × Size × Fill × Active; Release header: Open/Close; Release: Open/Closed), allowed variants, and last-sync state — persisted in `design-system.map.json`, version-controlled at repo root with the code. Future components appear as unmapped/missing entries with a placeholder or empty state, not as absent schema. *(Documented exception: the Button is in the manifest today with a real `figmaNodeId` — user-confirmed deviation, see contracts/manifest.md.)*
- **Component state**: The current appearance/structure of a component as known to the system — freshness (last known), mapped-ness, variant coverage, with sync status (in sync / out of date / unmapped).
- **Sync request / record**: A user-initiated action — direction (Figma→code / code→Figma), scope (which component(s)), outcome (applied / pending user decision / rejected), and timestamp.
- **Audit record**: The evidence trail for the local-model maintenance goal — per component: what the model proposed, what the user accepted, what was refused or left pending — persisted in `sync-audit.json` (repo root, version-controlled).
- **Sync pipeline**: The deterministic engine + the local AI agent, invoked by the OpenCode skill in the chat session (deterministic scripts for mechanical work; the session's local model for judgment), producing a per-run report (what was read, what was proposed, what was applied after confirmation, what was refused, and current per-component status).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of in-scope components in the Figma "Components" section (8 top-level entities — canonical granularity statement in Assumptions — including their nested variant axes) have a bidirectional mapping to code within one sync cycle — measurable as mapping coverage; a "sync cycle" is one explicit user-initiated sync request.
- **SC-002**: A requested sync completes within the user's expected wait time (qualitative — user-perceived) without drift appearing afterward. *(Qualitative acceptance note — not a measurable target; SC-006/SC-001 carry the measurable gates.)*
- **SC-003**: The mapping layer supports adding a future component without any architectural or schema change — measurable as "a component is recorded in the manifest and no sync-engine code changes are required to add it". This feature creates no components (Button states/designs are a future use). The Button is the canonical future case: it is in the manifest today as a documented, user-confirmed deviation (`figmaNodeId` `204:462`, Buttons section `198:287` — see contracts/manifest.md); unmapped/missing entries remain valid for any future component (fixture: `tests/helpers/sync/manifest-unmapped.json`).
- **SC-004**: Zero hardcoded component-style color values in styles.css beyond the token contract (measurable: grep of styles.css for hex/rgba/hsl/oklch for interface colors) — baseline (2026-11-28): 0; requirement: remain at 0 as an invariant, not a new target.
- **SC-005**: The user can inspect a component's visual intent in Figma on demand without asking for a verbal description (qualitative).
- **SC-006**: After any sync, 100% of applied changes have an explicit user confirmation; measurable as % of applied changes with explicit user-confirmed acceptance in the audit record (target: 100%); no destructive/silent action is ever applied.
- **SC-007**: The sync is invokable only through the chat-skill flow — no code path other than the skill invokes the sync engine, and the Obsidian plugin has no reference to it (measurable: no `npm run` script, no plugin-side trigger, no CI hook in the repo).

## Out of Scope

- Automatic two-way sync — sync is manual, on user request.
- Full geometry/layout-tree replication between Figma and code — only component appearance/structure and tokens are synced.
- Rewriting or replacing the existing Figma token system and code contract — the feature extends them.
- Editing the private Figma file's design content without the user's request (including creating components or publishing updates — every Figma-side change is user-requested).
- Creating or migrating components as part of this feature — per-component decisions (Button states/sizes/variants, the 5 hand-duplicated button classes → shared mechanism, any specific design) are deferred to a future use of the infrastructure.
- The Inkling 2 mini model profile in the attachment report — the model's parameters are set by the server; the profile is illustrative only.
- Multi-platform support beyond this Obsidian plugin.

## Assumptions

- The Figma file is owned by the user/team (USM-Obsidian-Board, node 175:232); the feature does not modify the private file's design content beyond what the user requests.
- Sync is manual, on request; there is no automatic two-way sync.
- Conflicts are decided by the user per case or collectively; the system proposes, the user decides.
- Styles are already partially token-based in Figma (figma-agent-manual.md — the audit counts were stale at plan time; actual counts are reported per run, never invented); the feature extends this existing system rather than rewriting it.
- The local model (Inkling 2 mini, if used) is advisory; rules for token bindings, in-place edits, no deletion of components, and user confirmation are enforced by the sync system itself, not by the model's prompt.
- The "Inkling 2 mini model profile" section in the attachment report is illustrative — the model's parameters are set by the server and are out of scope for this feature.
- Figma library publishing and review/accept require an eligible Figma plan (Professional, Education, Organization, Government or Enterprise) and edit access to the file; if the plan, access, or library status is unavailable, the Figma-side path falls back to reporting the change for direct in-Figma review/acceptance — no silent application either way.
- Granularity: the mapping keys on the 8 top-level entities in node 175:232. Nested variant axes (Icon: icons × Size × Fill × Active; Release header: Open/Close; Release: Open/Closed) are tracked within the same mapping, not as separate mappings.
- Figma-side content is not perfectly clean (duplicate/stale icons, 2× Chevron Backward): the sync reports duplicates and drift rather than merging or deleting; Figma-side cleanup is a user-directed action.
- Data paths (2026-11-28): the manifest, the audit record, and the sync-state are repo-root version-controlled files — `design-system.map.json` (mapping), `sync-audit.json` (audit record), `sync-state.json` (last-sync state) — so every sync's evidence is reviewable in git alongside the code. The exact filenames are documented defaults, not requirements.
- Reporting channel: the sync result (status, gaps, audit) is shown to the user in the chat session where the skill was invoked, and persisted in the sync record (`sync-audit.json` / `sync-state.json`).

- **Figma-side access**: `southleft/figma-console-mcp` — local npx + `FIGMA_ACCESS_TOKEN` (environment variable, never in the repo) + Figma Desktop plugin bridge (WebSocket). The official Figma remote MCP is NOT used for this file: its write path is beta-limited to Drafts files and requires an eligible plan/Full seat, while the file is private and team-owned. *(Decided 2026-11-28.)*
- **Buttons are NOT created by this feature.** The Figma project is early-stage and requires expansion; the Button component is the canonical planned future case — the infrastructure must support adding it (and any other component) later without re-architecting, but this feature creates none (except test-purpose). Per-component decisions (states/sizes/variants, design source, code-side class migration) are out of scope here. *(Deviation, user-confirmed 2026-12-01 — audit run-20261201T003506-773721: the Button is in the manifest today with `figmaNodeId` `204:462` (Buttons section `198:287`, outside the Components section) as a manifest-entry-append — NOT a component creation; see contracts/manifest.md.)*
- **Sync is developer-only and repo-side, never inside Obsidian and never on Obsidian's plugin build.** The plugin does not call sync; the plugin does not make network calls to function.
- **Single developer-facing channel: an OpenCode skill in the chat session** (e.g. `/usm-figma-sync`, human-in-the-loop, conversational, ad-hoc — same pattern as the e2e-test skill). The skill invokes the deterministic scripts and drives the session's local agent for judgment steps; there is no headless `npm run` channel, no plugin-side trigger, and no CI hook. *(Decided 2026-11-28 — skill-based trigger replaces the two-channel concept.)*
- **Division of labour** (orchestrated by the OpenCode skill): the deterministic layer owns manifest read/validate/update, token-contract validation, drift/report computation, mechanical code/CSS edits, audit-record writing, and the confirmation gate + safety rules — never Figma access (session-side); the local AI agent owns design judgment, variant design, design-system maintenance, translating conversational requests into edit operations, and reviewing the diff. Determinism lives in the sync engine, not in the agent's prompt. *(Decided 2026-11-28.)*
- **Sync runs from the repository** — never inside Obsidian, never on the plugin build; the plugin does not depend on the sync infrastructure.
