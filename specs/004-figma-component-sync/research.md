# Research: Figma Component Sync (Phase 0)

**Date**: 2026-11-28
**Spec**: [spec.md](./spec.md)
**Resolves**: every technical unknown the plan would otherwise defer to implementation

Each decision has a rationale and alternatives considered. Nothing here invents facts about the Figma file beyond what was captured via Figma MCP in the assessment (node 175:232) — where something is unknown, it is flagged as a verification task, not papered over.

---

## R-1. Figma access path and how the pipeline reaches Figma

**Decision**: Figma access goes through the `southleft/figma-console-mcp` MCP bridge (npx subprocess + `FIGMA_ACCESS_TOKEN` env var + Figma Desktop plugin bridge / WebSocket), invoked by the OpenCode session — never by the deterministic scripts.

**How the data actually flows** (the key design point):
- The **skill** (OpenCode session) calls the MCP to read Figma metadata and to perform Figma-side mutations (in-place component edits).
- The **deterministic layer** receives Figma state as JSON (stdin or file). Its scripts never resolve an API token, never open a WebSocket, never touch the Figma file. Unit tests inject fixture JSON and need no Figma at all.
- This is what makes FR-012 (deterministic vs judgment separation) real: the deterministic layer's inputs are plain data; the session owns every network dependency.

**Rationale**: `southleft/figma-console-mcp` is the chosen path (spec Clarifications, 2026-11-28) because the file is private/team-owned and the official remote MCP is beta/Write-limited to Drafts files and requires an eligible plan/Full seat. It is also the same access pattern the e2e tooling uses (npx local bridge, no hosted service).

**Alternatives considered**:
- Official Figma remote MCP + skills — rejected (beta write limited to Drafts; file is private; requires eligible plan/Full seat).
- Custom script over Figma REST API — rejected (REST is read-only for geometry/structure; writes require the Plugin API / MCP bridge anyway).
- Direct HTTP against Figma's internal/private endpoints — forbidden (undocumented, breaks the no-remote-service boundary).

**Verified tool surface** (verified 2026-11-29 against the repo's `README.md`, `docs/tools.md`, `docs/setup.md`, `docs/architecture.md`, `docs/mode-comparison.md` — LATEST v2.3.1, 158 Local / 124 Cloud tools). This resolves the R-1 flag.

Verified facts, in one place for the tasks breakdown and the skill:

- **Mode**: Local Mode (NPX via `npx -y figma-console-mcp@latest`), Node 18+, Figma Desktop with the Desktop Bridge plugin running (workspace-loaded from `~/.figma-console-mcp/plugin/manifest.json`). Bridge connects over WebSocket, ports 9223–9232 (server tries 9223, falls back through 9232). No debug flags. `FIGMA_ACCESS_TOKEN` env var required (REST reads); it never goes in the repo — OpenCode config must reference it via `{env:FIGMA_ACCESS_TOKEN}`, never as a literal.
- **Toolset load model (Local Mode)**: core set only (~9.2k tokens): status/navigation, component search/resolve, building, token binding, audit, lint, screenshots, `figma_execute`. Everything else loads on demand via `figma_enable_toolsets({ toolsets: [...] })`. `inspect` (file data, component dev specs, styles, token values, library components/variables), `variables` (create/update/rename/delete), `components` (sets, variants, properties, descriptions, slots, dev resources), `parity` (library parity, code adherence, accessibility, reports), `docs`, `codeconnect`, `motion`, `code-layers`, `figjam`, `icons-images-assets`, `import`, `design-system-extraction`. The skill must enable `inspect` + `components` (and `parity` only for the optional parity check) — never the whole list.
- **Metadata reads** (what the deterministic layer consumes): `figma_get_file_data` / `figma_get_file_for_plugin` (all modes) for file structure; `figma_get_component` / `figma_get_component_for_development` (all modes) for one component + visual reference; `figma_get_component_for_development_deep({ css: true })` for Figma-generated CSS; `figma_analyze_component_set` for sets/variant axes; `figma_get_variables` / `figma_get_styles` / `figma_get_token_values` for token state; `figma_find_usages` for usage; `figma_get_library_components` / `figma_get_library_variables` / `figma_get_library_component_by_key` for published-library reads (published files only); `figma_search_components` / `figma_resolve_components` for locating components; `figma_get_design_system_kit` for a one-call summary.
- **In-place mutations** (the only side-effects this layer may perform, all in-place, no deletes): `figma_execute` (arbitrary Plugin API — no confirmation dialog), `figma_rename_node`, `figma_set_text`, `figma_set_fills`, `figma_set_strokes`, `figma_set_layout`, `figma_resize_node`, `figma_move_node`, `figma_clone_node`, `figma_create_child`, `figma_set_description`, `figma_add_component_property` / `figma_edit_component_property`, `figma_manage_dev_resources` (list/add/**edit**/delete code/Storybook/docs links — delete is forbidden by safety rules), `figma_bind_tokens`, `figma_update_variable` / `figma_rename_variable` / `figma_add_mode` / `figma_rename_mode`, `figma_create_slot` / `figma_get_slots` / `figma_append_to_slot` / `figma_reset_slot` / `figma_add_slot_property`. **Never**: `figma_delete_node`, `figma_delete_component_property`, `figma_delete_variable`, `figma_delete_variable_collection`, `figma_create_component_set` / `figma_arrange_component_set` (creation is out of scope for a sync run), `figma_set_description` is fine, `figma_import_tokens` (code→Figma token push is a different pipeline — never in this feature), `figma_import_svg` / `figma_import_image` / `figma_import_html` (asset creation, out of scope), the `codeconnect` toolset (Code Connect is the rejected official alternative).
- **Confirmation/elicitation**: the server supports MCP elicitation for a few write tools (e.g. Code Connect publish) — OpenCode surfaces it as a form. `figma_execute` has **no** confirmation dialog. The sync layer's gate is mechanical (`--confirm <plan-hash>` in `apply.ts`) and independent of MCP elicitation; never rely on the bridge to ask.
- **Library publish/update/review/accept flow — NOT covered.** No tool in the surface publishes a library update, shows the consumer-side review, or accepts/rejects instances. The Figma-side library update flow (publish with description → consumer review side-by-side/overlay → accept per instance or all) is a **manual Figma-side step the skill must report and never silently perform** — exactly what R-7 and E-9/E-10 require. The only library-adjacent tools are the *read* side (`figma_get_library_components`/`figma_get_library_variables`/`figma_get_library_component_by_key`/`figma_get_library_analytics` Enterprise-only) and the parity check (`figma_check_library_parity`, local/cloud, code-side scanning).
- **OpenCode registration**: `opencode.jsonc` → `mcp.servers["figma-console"]`: `type: "local"`, `command: ["npx", "-y", "figma-console-mcp@latest"]`, `environment: { "FIGMA_ACCESS_TOKEN": "{env:FIGMA_ACCESS_TOKEN}" }`. Under default Code Mode, tools are grouped under `tools.figma_console.<tool>`; do not set `codemode: false` unless elicitation UX requires the native list.
- **Target pinning**: `figma_navigate({ url, lock: true })` pins the target file (writes cannot route to another file); `figma_list_open_files` reports connected files + `targetLocked`; `figma_get_status` / `figma_diagnose` are the health checks. The skill must check status + pin before any write batch.

**Still open (do not invent)**: the installed package must be verified against this surface during task T-1 — the repo documents these tools, the installed version may differ. The deterministic layer must **not** hardcode MCP tool names (R-1 rule holds); only the skill (prompt-level) may name them. If the bridge does not support an operation, the skill falls back to reporting for direct in-Figma acceptance — never a silent application.

---

## R-2. Runtime and script style

**Decision**: Repo-side TypeScript, run directly by Node 26.x (native type stripping — `node sync/scripts/report.ts` works with no build step; sync/ imports carry `.ts` extensions, tsconfig has `allowImportingTsExtensions` + `noEmit`). No compile step, no new runtime dependency.

**Rationale**: The plugin already uses strict TypeScript; repo-side tooling (`e2e/`, `package_scripts/`) uses plain `.mjs`. Choosing TS keeps the domain layer typed (Constitution III) while type stripping keeps the scripts dependency-free and zero-build. `node:fs`, `node:path`, `node:url` cover IO. The Obsidian plugin is untouched — `src/` is never in the script's import graph.

**Alternatives considered**: plain `.mjs` like `e2e/` (lighter, but discards strict typing that the constitution demands for domain logic); compiled output (`tsc` → `dist/`) (extra build step for zero gain at this size).

**Test environment**: vitest (existing), `tests/unit/sync/*.test.ts` for pure domain functions, `tests/integration/sync/*.test.ts` for script CLIs (spawn in a temp dir, assert exit code + stdout JSON + file outcomes). `fileParallelism: false` is already configured; `tests/helpers/sync/` fixtures use real JSON-shaped fixtures, not mocked internals.

---

## R-3. Manifest format (`design-system.map.json`)

**Decision**: Version-controlled JSON at repo root (documented default per the spec's Clarifications). One entry per top-level Figma component, keyed by a **stable `id`** (the manifest's own stable key, not the Figma node ID — the manifest survives Figma renames). Nested variant axes are tracked *within* the component entry. Format per `contracts/manifest.md`.

**Rationale**: Version-controlled files make every sync's evidence reviewable in git alongside the code (spec Clarifications). Keying by stable id — not node id — makes the manifest survive Figma-side renames; the Figma node ID is a *value* inside the entry, not the key.

**Key schema decisions**:
- `version` (semver) + `updatedAt` — self-describing, so a stale/corrupt manifest is detectable.
- Per-component: `name`, `figmaNodeId` (required), `codePaths[]` (globs into `src/ui/` etc.), `variants` (nested axes: `icon`, `size`, `fill`, `active` for the Icon frame; `state` for Release header/Release — each variant is an object with the Figma-side axes and the code-side representation), `variantsCoverage` (which variants are known at all), `syncStatus` (`in-sync` | `out-of-date` | `unmapped` | `unknown`).
- **Empty/missing entry**: a future component appears as an entry with `figmaNodeId: null` and an `unmapped` status — the schema does not change to add it (SC-003). *(Documented exception: the Button is already in the manifest with a real `figmaNodeId` (`204:462`, Buttons section `198:287` — user-confirmed deviation, audit run-20261201T003506-773721); the unmapped/missing shape remains valid for any future component.)*
- The manifest is a *documentation-grade* contract, not a geometry engine: it links identity and variants, not pixels.

**Alternatives considered**:
- Per-variant top-level entries — rejected (one entry per top-level component is the granularity the spec fixes; nesting keeps the variant axes together).
- Keyed by Figma node id — rejected (rename-fragile).
- Code Connect (official Figma feature) — rejected for this repo: no TS/Obsidian parser, no variant-state mapping, no auto-link for plain code (spec Clarifications rule out the headless/headless-mapping direction).

**Resolved known issue**: duplicates (Chevron Backward, 25:2036 / 25:2040) are reported, never merged, never auto-renamed. The manifest must carry *all* duplicated node IDs with a `duplicates[]` note per entry, and the drift report surfaces them.

---

## R-4. Sync-state format (`sync-state.json`)

**Decision**: One JSON file at repo root, version-controlled. Contains the last-known sync timestamp per top-level component, the last successful sync run id, the manifest hash at last sync, and the sentinel that forces a fresh baseline when stale or missing (FR-002, Edge Case: "manifest or sync state is missing or out of date").

**Rationale**: Freshness is a per-component question (the spec asks for per-component status), so a single global timestamp would misreport. The sentinel (hash + timestamp) is cheap and makes "manifest out of date" mechanically detectable rather than a prompt-level heuristic.

---

## R-5. Audit record format (`sync-audit.json`)

**Decision**: Append-only per-run records. One record per skill invocation: `runId`, `timestamp`, `direction` (`figma-to-code` | `code-to-figma` | `read-only`), `scope` (component ids), `outcome` (`applied` | `pending-user-decision` | `rejected` | `failed`), per-component proposed ops, the exact text shown to the user, user's confirmation/rejection per op, and the resulting status. Never overwritten, never silently merged — each run appends.

**Rationale**: The local-model maintenance goal (FR-011, US4) requires inspectable evidence: what the model proposed, what was confirmed, what was refused, what was left pending. An append-only log is the smallest honest evidence trail; git history of the file doubles as an integrity check.

**Never**: tokens, secrets, or vault contents appear in the audit file.

---

## R-6. Token-contract validation (code side)

**Decision**: Pure function over `styles.css` — reject any hex/rgb()/hsl()/oklch() literal that is not a `var(--…)` reference, plus validate every `var(--…)` reference in `styles.css` against the L2 contract (the 55 `obsidian` tokens in the manual, 55 CSS vars). The Figma-side check (declaration walk against `L2 obsidian` collection) happens in the skill via MCP, not in the scripts — the script never reaches Figma.

**Rationale**: SC-004 requires 0 hardcoded component-style colors in styles.css (baseline: 0, invariant). The deterministic check must be *mechanical* — a regex/parse of the file, not an LLM judgment of "looks token-based". SC-004 is thereby measurable without asking the model anything.

**Scope nuance**: the check applies to **component-style colors** (backgrounds/text/borders/shadows), not to structural geometry (allowed CSS variables like `--usm-grid-cols`, `--usm-col`, `--usm-row` are explicitly permitted per the constitution).

**Alternative** (rejected): grep-only in CI — works but is un-testable; a pure function is TDD-able.

---

## R-7. Safety rules and the confirmation gate

**Decision**: Enforced in `sync/domain/safety.ts`, invoked by `plan.ts`/`apply.ts`. Rules (code-enforced, refusal-by-default):
- **No ComponentSet deletion / no delete-and-redraw**: ops of kind `delete` or `redraw` are rejected unconditionally.
- **In-place edits only**: allowed Figma-side ops are `edit-variant`, `set-variable`, `update-variant-metadata` — no `insert` of a new ComponentSet within a sync run; new components (future Button) go through a different, user-requested path.
- **No token-system replacement**: any op that replaces the Figma token contract (L1/L2/L3 collections) is rejected; ops may *extend* the system (new tokens that alias L2/L3) but never rewrite it.
- **No instance overwrite**: ops that would overwrite existing Figma instances (rather than publish a library update) are rejected; the Figma-side update flow is: in-place edit → library publish (if the file is published as a library) → consumer review/accept → audit. Publishing and review are user-requested, never silent.
- **Confirmation gate**: `apply.ts` requires `--confirm <plan-hash>` where the hash is computed over the exact plan JSON reviewed by the user. If the flag is absent, invalid, or the plan changed since the hash was computed, the apply refuses and reports. The hash is not a ceremonial flag — it is what makes confirmation *mechanical* rather than a prompt convention.
- **Confirmation is interactive in the session**: the skill shows the user the plan (ops, components, diffs, risk), the user confirms (or rejects), the skill writes the plan hash it showed into `--confirm`. The deterministic layer does not decide what the user should confirm — it only refuses to apply anything ambiguous.

**Rationale**: The spec (FR-004, FR-003) requires the rules to live in the sync system itself, not the prompt. This is the exact place the model's judgment is bounded.

**Alternative** (rejected): prompt-level safety ("do not delete") — rejected by the spec/report because an unreliable model will eventually ignore a rule that is only in the prompt.

---

## R-8. Drift computation and report format

**Decision**: Pure function `computeDrift(manifest, syncState, figmaMetadata) → DriftReport`. Per top-level component it reports: `in-sync | out-of-date | unmapped | unknown`, with the reason (`missing-figma-node`, `missing-code-path`, `manifest-hash-mismatch`, `variant-coverage-gap`, `duplicate-node-id`, `unmapped-entry`, `unknown-variant-axis`). Unmapped-either-side (spec US1/Edge Case) is always reported, never silently ignored. The report is surfaced in the chat session by the skill (stdout JSON + a human rendering), and the machine-readable form is what the user can keep in the audit trail.

**Known bug to encode in tests**: duplicate icons (25:2036 / 25:2040) must surface as `duplicate-node-id` — not merged, not renamed, never auto-fixed.

---

## R-9. Mechanical edits (code side)

**Decision**: The deterministic layer may apply only mechanical, reviewable code-side edits — e.g. inserting/reordering a class declaration in `styles.css`, updating a token-contract constant in `styles.css`, appending a manifest entry. Judgment edits (new variant's design, which of the 5 button classes to consolidate, any new component's appearance) are never auto-applied — they are always proposed and confirmed by the user.

**Rationale**: FR-012's division of labour. The code side is where TDD and tests can make "mechanical" binary.

---

## R-10. The skill itself (`.opencode/skills/usm-figma-sync/SKILL.md`)

**Decision**: One skill file, mirroring the `usm-e2e` pattern (frontmatter `name`/`description` + self-contained workflow: prerequisites, steps, environment notes, failure modes, never-touch rules). It encodes: (a) the exact detection/confirmation flow (read manifest → read Figma metadata via MCP → deterministic `report` → present plan → user confirms → `apply` with plan hash → audit → report), (b) the Figma access path (MCP bridge, env-var token, desktop app bridge — never in repo), (c) the Figma-library update flow (publish + review/accept — user-requested, never silent), (d) the reporting channel (chat session + audit file). It drives the local agent for judgment steps and never contains per-component design decisions (Button states/sizes/variants are a future use).

**Do not**: hardcode MCP tool names in the deterministic layer — the skill (prompt-level) may name the documented tools (R-1 verified surface); the skill must still degrade to reporting if a tool is missing in the installed version.

**Do not**: add any `npm run` script for the skill or the sync engine — the skill is the single trigger (FR-013).

---

## R-11. Testing strategy (TDD)

**Decision** (spec FR-014, Constitution): Red-Green-Refactor for every `sync/domain/` module. Conventions:
- Unit tests (`tests/unit/sync/*.test.ts`): pure functions — manifest schema/validate/normalize/diff, drift computation, plan builder, safety enforcement (the no-delete/no-redraw/no-token-system-replacement/instance-lock rules — every rule gets a test that *refuses*), token-contract check, audit merge, errors.
- Integration tests (`tests/integration/sync/`): spawn `sync/scripts/*.ts` against temp fixtures — manifest load/validate, report output (stdout + exit code), plan-hash confirmation gate (missing `--confirm` → refusal; tampered plan → refusal), audit append-only behavior, mechanical-edit application (in temp dir, never the real repo).
- Fixtures (`tests/helpers/sync/`): real-shaped JSON fixtures — e.g. a valid manifest with all 8 components, a manifest with an unmapped future-component entry, a sync-state file, a Figma metadata export sample (including the duplicate-icon case), styles.css samples (hex literal → reject; `var(--text-normal)` → pass; geometry var like `--usm-grid-cols` → pass).
- No test ever touches the real Figma file, the private vault, or the plugin runtime.

---

## R-12. Edge cases (per spec + adversarial pass)

From the spec (US1/US2/US3/US4, Edge Cases, Out of Scope) and an adversarial pass, the following are MUST-handle:

| # | Case | Handling |
|---|------|----------|
| E-1 | Manifest missing/corrupt/stale | Deterministic script detects (schema validation + hash/timestamp check) → reports it → fresh baseline is established *before* any proposal is made |
| E-2 | Figma unreachable / file unreadable | Scripts never touch Figma; the session calls MCP and reports failure. No half-apply: apply never starts until metadata + manifest validated; an MCP failure aborts the run |
| E-3 | Component unmapped either side | Drift report surfaces `unmapped`; never silently accepted |
| E-4 | Conflict (both sides changed) | User decides per case or collectively — the deterministic layer proposes, never decides |
| E-5 | Missing variant in Figma | Report the gap; never invent a variant |
| E-6 | Hidden Figma layers | Reported as an inspection limitation, not a clean review |
| E-7 | Duplicated/stale Figma content (Chevron Backward 25:2036/25:2040; stale variable counts in the manual audit) | Reported, never merged/renamed/fixed |
| E-8 | Stale sync-state (manifest hash mismatch) | Fresh baseline + report, never silent overwrite of state |
| E-9 | Figma-side change being published as a library update | Publish + review/accept is user-requested and in-session; silent instance overwrite rejected by safety rules |
| E-10 | File not published as a library / no publishing rights | Structured fallback: report the change for direct in-Figma acceptance — never silent application |
| E-11 | future component not yet in the manifest (a future component — the Button is the documented exception: it is in the manifest today with `figmaNodeId` `204:462`) | Manifest entry with `figmaNodeId: null` + unmapped status; no schema change (SC-003) |
| E-12 | apply invoked without confirmation | Refused mechanically (`--confirm` required) — not a convention |
| E-13 | Confirmation presented but the plan changed since user saw it | Refused (hash mismatch) — forces a re-review |
| E-14 | Empty audit (first run) | Audit file created fresh, empty-but-valid; never fabricated |
| E-15 | Manifest design content designed in Figma that doesn't exist in the plugin (e.g. some button variant) | Reported as unmapped; never invented |
| E-16 | `styles.css` hex literal sneaks in (regression) | Token-contract check refuses; SC-004 stays at 0 |
| E-17 | Manifest keyed by renamed Figma node ID | Manifest keys by stable `id` (not node ID), so renames don't break mapping |
| E-18 | Sync invoked with no Figma metadata input | `report.ts` requires the metadata input; missing/empty → error exit, not a silent empty report |
| E-19 | The private file is edited by someone else between MCP read and apply | Re-validate immediately before apply (plan hash); if Figma state changed, refuse and ask user to re-review — never overwrite |
| E-20 | Sync invoked outside the skill (e.g. `node sync/scripts/report.ts` directly) | Not the plugin's channel, not an npm run script — the skill remains the only developer-facing trigger; scripts are building blocks |
| E-21 | Audit file is corrupt/truncated | Scripts never overwrite history — if unreadable, they report and refuse to append, leaving existing file untouched |
| E-22 | Manifest schema changed incompatible (version bump) | Deterministic script refuses with a migration message; never silently reinterpret |
| E-23 | User's local agent proposes a design/component (Button) in this feature | Out of scope — the infrastructure supports the future use; this feature creates no components (except test-purpose) |
| E-24 | Sync must be repeated many times (idempotency) | Manifest/state/audit semantics are idempotent: re-running report is a no-op; re-running apply without a plan is impossible; re-running with the same confirmed plan is a no-op-or-refuse, never a double-apply |

---

## R-13. What is explicitly NOT decided here

- **Installed-version verification of the MCP tool surface** — the surface is verified from repo docs (R-1, 2026-11-29), but the installed package is not checked at plan time. Task T-1 must confirm the documented tools exist in the installed version before any Figma-side mutation; nothing may hardcode MCP tool names in the deterministic layer (only the skill may name them).
- **Semantic version bump or changelog** for this feature — not applicable (infrastructure, not a plugin release).
- **Any per-component design** — Button states/sizes/variants are a future use of this layer, not this feature.
