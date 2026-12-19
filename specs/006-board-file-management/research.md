# Phase 0 Research: Board File Management

**Feature**: `006-board-file-management` | **Date**: 2026-12-17 | **Plan**: [plan.md](plan.md)

All Technical Context unknowns were resolved against the installed Obsidian typings (`node_modules/obsidian/obsidian.d.ts`, v1.12.3), the existing codebase, and the pre-spec v2.9 register. Each decision lists rationale and alternatives.

## R-01 — Reading Obsidian's link-updating gate (`alwaysUpdateLinks`)

**Decision**: read via a narrow structural cast on the vault object:
`(app.vault as { getConfig?: (key: string) => unknown }).getConfig?.('alwaysUpdateLinks') === true` — anything else (missing method, non-boolean, read error) is treated as **off** (fail-closed).

**Rationale**: the setting key `alwaysUpdateLinks` ("Automatically update internal links", default **ON** per Obsidian's own wording — "Turn this off to be prompted instead"; pre-spec D5, the v2.4 correction of the v2.3 "default OFF" error) is runtime-accessible through `vault.getConfig`, but the installed public typings (1.12.3) do **not** declare `getConfig` anywhere (verified by grep over `obsidian.d.ts`). A narrow structural type satisfies Constitution III.2 (no `any`) and FR-003's "cannot be read → treated as off". This matches the pre-spec review finding S5 ("vault.config not in public API — needs cast + fail-closed").

**Alternatives considered**: (a) `as any` cast — rejected (Constitution III.2); (b) reading `.obsidian/app.json` directly — rejected (Constitution I.5: vault access through the official API only; also fragile); (c) `@ts-expect-error` on `getConfig` — rejected (hides the runtime absence the fail-closed branch must handle anyway).

## R-02 — Observing gate changes while the settings section is open (FR-003 freshness)

**Decision**: re-evaluate the gate (a) on every `display()` call and (b) via a lightweight `registerInterval` poll (1 s) **while the settings section is visible**, re-rendering the section only when the gate state actually flips. Poll lifecycle pinned (review A-7): the interval is created once (first `display()`), cleared in the `hide()` override (`PluginSettingTab.hide()`, obsidian.d.ts:5739 — "Any registered components should be unloaded when the view is hidden"), and re-armed on subsequent `display()` calls — never two concurrent intervals across open/close cycles.

**Rationale**: no public Obsidian event fires on config changes (no `config-changed` in the typings; `workspace` events don't cover it). A 1 s `getConfig` read is trivially cheap (in-memory map lookup in the Obsidian runtime), keeps lifecycle clean via `registerInterval` (Constitution III.1), and satisfies FR-003's "update without a manual reopen" without noisy hooks.

**Alternatives considered**: (a) `app.workspace.on('layout-change')` — fires for unrelated UI changes, too noisy; (b) polling only on window focus — misses flips made in another pane/window; (c) re-render on every `metadataCache` event — wrong trigger entirely.

## R-03 — Rename/move API that keeps links working (gate on)

**Decision**: all renames and moves go through `app.fileManager.renameFile(file, newPath)`.

**Rationale**: official docs in the typings: "Rename or move a file safely, and update all links to it depending on the user's preferences" (obsidian.d.ts:2771–2778). `vault.rename` explicitly says "To ensure links are automatically renamed, use FileManager.renameFile instead" (obsidian.d.ts:6487–6493). Because the feature is gated on the link-updating setting being ON (FR-003/FR-004), every executed rename gets Obsidian's own link updates — this is exactly pre-spec D8 ("link updates on rename are performed by Obsidian itself, never by the plugin rewriting bodies", FR-028).

**Alternatives considered**: (a) `vault.rename` + manual link rewriting — rejected (violates FR-028; duplicates Obsidian behavior); (b) `vault.process`-based surgery — rejected (same).

## R-04 — Folder creation and case-insensitive folder merge

**Decision**: before creating a target folder, look it up case-insensitively in the vault tree (walk `vault.getAllLoadedFiles()` folders / `getAbstractFileByPath` first for the exact path); reuse an existing case-differing folder (merge), create only when none exists. `vault.createFolder` **throws if the folder already exists** (obsidian.d.ts:6435–6439: "@throws Error if folder already exists"), so the existence check is mandatory, and the whole create is wrapped in try/catch → skip with reason "folder collision" if a *file* occupies the path (FR-022).

**Rationale**: FR-009/FR-022 require ci folder merging (an existing `task/` merges with the preset's `Task/`) and forbid duplication/suffixing; Obsidian's path API is case-sensitive in its model, so ci lookup is the plugin's responsibility. Empty type folders are never deleted (FR-009).

**Alternatives considered**: (a) create-then-catch — rejected (a thrown error on a race is indistinguishable from a file-collision without a re-check anyway; explicit check first is cheaper and deterministic); (b) `vault.adapter` mkdir — rejected (Constitution I.5).

## R-05 — Copy mechanics (copy-to-each-board strategy)

**Decision**: copy = `vault.read(source)` + `vault.create(targetPath, content)`; target existence pre-checked (ci) and routed through the collision adapter before the run's writes (FR-020) and re-checked at execution (FR-022 TOCTOU). `vault.create` throws when the file exists (obsidian.d.ts "@throws Error if file already exists") — never reached for planned paths, and caught as "target occupied" if a race lands there.

**Rationale**: Obsidian has no native copy API; read+create is the official Vault-API path (Constitution I.5) and preserves bytes exactly (FR-018/FR-028 — copies are byte-identical to the original at creation time).

**Alternatives considered**: `vault.adapter.read`+`createBinary` — rejected (text path is simpler and typed).

## R-06 — Non-destructive content writes (slot fill, copy re-point)

**Decision**: `app.vault.process(file, cb)` for every content modification — the FR-014 title-slot fill and the FR-018 non-owner-board link re-point. The re-point is line-surgery over the parsed board body (reuse `parseBoardLinks`/`serializeBoardFile` from `src/domain/board-file.ts`), rewriting **only** list-item link matches of the copied note: every occurrence, preserving aliases/anchors, list markers, and raw bytes of untouched lines (FR-018; board-file-format.md:47–49).

**Rationale**: `vault.process` is the Constitution II.7-mandated defensive write (already used by `renameTitle`, board-file-writer.ts:99); the existing parser/serializer pattern is proven by 003's formatting module and its byte-preservation tests.

**Alternatives considered**: full-file string replace — rejected (cannot guarantee "every occurrence + preserved bytes" as precisely as line surgery with the existing parser).

## R-07 — Board re-render after a run (FR-011)

**Decision**: rely on the **existing** BoardView live-update wiring plus one explicit trigger: after a run completes, the organizer emits a debounced (250 ms, `src/domain/debounce.ts`) "board files changed" callback that each open BoardView uses to `renderMap()`. No new event registration inside BoardView is required for the common path: `fileManager.renameFile` with the gate on rewrites the board body's links → `metadataCache.on('changed')` fires for the board file → existing `handleFileChange` re-renders (board-view.ts:2052–2083). The explicit trigger covers the case where the board body did **not** change (e.g. structure=Flat moves into the board's own folder — link target basename unchanged) and where `relevantPaths` still holds stale pre-move paths.

**Rationale**: FR-011's testable contract is "re-render after a run, debounced, no event loop". The existing wiring already filters by `relevantPaths` and debounces; adding a second `vault.on('rename')` registration would double-fire. The callback is registered through the plugin lifecycle (Constitution III.1) and cancelled on view close (existing `refreshDebounced.cancel()` pattern, board-view.ts:312).

**Alternatives considered**: (a) `vault.on('rename')` in BoardView — rejected (stale-path filtering problem + double-fire with 'changed'); (b) re-scan all boards synchronously after a run — rejected (Constitution V.1/V.2: no blocking scans, debounce required). The concrete wiring is a plan-level decision recorded here per pre-spec §7.6's test obligations (mocks must emit the events the wiring listens to — see R-12).

## R-08 — Planner determinism (FR-020/FR-024)

**Decision**: the planner is a pure function: input = snapshot of (boards, linked notes, current paths, frontmatter type/slot/alias values, presets, gate state) → output = ordered plan. Ordering: sort notes by vault path, **case-insensitive with NFC-normalized comparison**; ties broken by display title (same ci+NFC). Numeric-suffix assignment, collision detection, and report row order all follow this order.

**Rationale**: spec FR-020/FR-024 + pre-spec §7.2 require two runs over the same state to produce identical plans/reports. Pure-function input snapshot also makes the planner fully unit-testable without Obsidian (Constitution III.10) and makes "resume = recompute from current state" (FR-026) trivial: the vault *is* the state.

**Alternatives considered**: incremental/resumable plans persisted between runs — rejected (pre-spec D15 stateless resume; owner decision: no journal — D12, no undo — D4).

## R-09 — Sanitizer hardening (FR-029)

**Decision**: extend `sanitizeFileName` in `src/domain/templates.ts` (keep the export name and `UNTITLED` fallback): current char set `\ / : * ? " < > |` plus the spec's `# ^ [ ]`; strip trailing dots and spaces; replace Windows-reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, case-insensitive, with or without extension) with `UNTITLED`-safe forms, **preserving the extension** (`CON.md` → `Untitled.md`); truncate the basename to 200 characters before the extension (deterministic over-long-name guard — review A-10); NFC-normalize (`String.prototype.normalize('NFC')` — standard JS, no dependency). All path/name **comparisons** in the feature use the shared ci+NFC helper from `src/domain/file-naming.ts`. Storage uses the sanitizer output verbatim (FR-029).

**Rationale**: the existing sanitizer (templates.ts:35–43) is looser than FR-029 requires (QA MAJOR-4 evidence); typed titles (FR-027) make it a trust boundary. Extending in place keeps the 5 existing call sites (board-view.ts:1140/1236/1316/1441/1768) working — regression clause: inputs unaffected by the newly-added rules produce byte-identical output (R-09 scoping).

**Alternatives considered**: a new sanitizer module — rejected (duplication; the existing one is the house helper); `sanitize-filename` npm package — rejected (Constitution: no new dependency for a few lines).

## R-10 — Settings UI placement and i18n

**Decision**: extend `UsmSettingTab.display()` (src/obsidian/settings.ts) with a "Board files" section rendered by a new `src/ui/settings-board-files.ts` module (existing pattern: the tab delegates rendering; i18n through `t()` in `src/ui/en.ts`). Three `Setting.addDropdown` controls, two action buttons, gate warning, no-boards hint, interrupted indicator — all copy verbatim from pre-spec §4.1 (sentence case, arrow notation for navigation).

**Rationale**: Constitution I.9 (native `SettingTab`/`Setting` components), IV (Obsidian look & feel), III language policy (EN strings). The section module keeps the tab file small (AGENTS.md: split large files).

**Alternatives considered**: a separate modal for the section — rejected (spec pins it inside plugin settings; native pattern).

## R-11 — Dialogs: collision, skipped files, report

**Decision**: three Modals in `src/ui/dialogs.ts` following the existing `confirmDelete`/`confirmDuplicate` pattern: collision dialog (count + file list + `Note → Note 2` example; buttons **Cancel** left / **Continue** right primary — Obsidian-native order confirmed against Obsidian's own modal in pre-spec round #8), skipped-files dialog (per-file reasons), run-report dialog (`old → new` lines, `(new)` markers — FR-024). All rendered with Obsidian components + CSS variables; no inline styling (Constitution VII.3).

**Rationale**: FR-020/FR-022/FR-024; the pre-spec §4.1 copy tables pin the exact strings; memory of Obsidian's own modal order (Cancel first, CTA right) is the reference.

**Alternatives considered**: `Notice` for reports — rejected (reports are audit artifacts; a dialog is the right weight, and Constitution IV.7 says avoid Notice spam).

## R-12 — Test strategy (TDD, Constitution III.9/III.10)

**Decision**:
- **Test infrastructure first (§7.9 ripple list)**: `tests/helpers/obsidian-stub.ts` EXTEND — `Notice`, `Setting`/`PluginSettingTab`/`DropdownComponent` stubs, `registerEvent` ref-tracking, plugin persistence seam (today `Plugin` is an empty class, obsidian-stub.ts:306). Without this, every settings/UI test fails at module resolution: vitest aliases `obsidian` → the stub (vitest.config.ts:21–23) and `settings.ts:13` imports `PluginSettingTab`/`Setting`.
- **Unit (Red first)**: planner (every §7.17 matrix cell D1×D13×D2, owner-board rule incl. tie-breaks, determinism/sort, slot-fill condition incl. story `title` fallback + no-alias, copy naming + qualified suffixes, type resolution ci/trim/typo→Undefined per D9, board exclusion + vault-root board, embeds/out-of-scope pin), naming helpers (sanitizer char set/Windows names/NFC, prefix strip-then-apply, suffix adapter ci-preservation), settings validation, settings-section UI (`tests/unit/settings-board-files.test.ts` NEW, jsdom) and 006 dialogs (`tests/unit/dialogs.test.ts` EXTEND).
- **Integration**: executor on `tests/helpers/mock-board-vault.ts` — **canonical extension list**: gate config mock per R-01 (read fresh per call), `fileManager.renameFile` mock that rewrites links when gate on, folder-exists throws per R-04, **event emission** (`metadataCache 'changed'` after rename/create — prerequisite for the bounded-re-render test, §7.6), folder-aware `getFirstLinkpathDest`, failure-injection seam (`vi.spyOn`), persistence seam. Tests: run lifecycle, **named link-rewrite test (§7.9 v2.6 QA-M3/M1/M4)**, gate abort mid-run + per-op gate re-read (FR-004), TOCTOU skips (all three reasons), ci folder merge (FR-009), board-detection variants (FR-002), resume corners (§7.9: reuse / different-file-at-target = collision / preset change between runs / clean-vault no-op), **anti-delete spy** (`vault.delete`/`fileManager.trashFile` never called — §7.9 v2.9, FR-021/SC-007), bounded re-render/no loop (§7.6), empty type folders never deleted, report contents, counters-as-files.
- **Ripple on existing suites**: `tests/integration/inline-rename.test.ts` (EXISTS; pins 003 FR-033 frontmatter-only rename — gate-on path ripple, §7.8 QA MINOR 13), `tests/unit/board-file-writer.test.ts` + `tests/integration/formatting-single-owner.test.ts` (createNote-signature ripple, FR-030).
- **E2E (`test-vault/` + `usm-e2e` skill)**: gate flip mid-run; the §7.5 slot-cascade guard **operationalized as quickstart scenario 9** (assertions + fixtures: board link to S4, `[[X|alias]]` fixture, `app.json` gate pin + restart/eval, restore after mutation — if it fails, the pre-approved deterministic slot-rewrite fallback activates); 200-file fixture generation + report (SC-008) + §7.13 debug-panel measurement; anti-delete audit (SC-007).
- Mocks must emit the events the re-render wiring listens to (R-07) — pre-spec §7.6 obligation.

**Rationale**: Constitution III.9 (no production domain code without a failing test first) + III.10 (mockable adapters); the repo already has unit/integration/perf suites and a mock-vault harness.

**Alternatives considered**: testing the executor only E2E — rejected (too slow, not red-green-able); a full vault simulator — rejected (over-engineering; mock harness + E2E covers it).

## R-13 — Settings persistence and validation (FR-006)

**Decision**: extend `UsmSettings` with `fileStructure`, `fileNaming`, `multiBoard` (string unions: `none|flat|by-type`, `none|letter|full`, `leave|keep-one|copy`); `loadSettings` validates each loaded value against its union and falls back to the default (`none`/`none`/`keep-one`) on anything invalid; saves through the existing `saveSettings()` → `data.json` (tier 1).

**Rationale**: FR-001/FR-006; Constitution VI/VII three-tier state; existing `Object.assign({}, DEFAULT_SETTINGS, loaded)` pattern in main.ts:41–47 extended with per-field validation (defensive, Constitution II.6).

**Alternatives considered**: separate settings file — rejected (one `data.json` is the house pattern).

## R-14 — Inline-rename upgrade (FR-027)

**Decision**: the inline-rename commit path (board-view.ts `startInlineEditForPath` onCommit → `renameTitle`; `renameTitle` has exactly 2 call sites in board-view.ts — :1179 inline onCommit + :1532 context menu, inventoried at task time) is routed through a new organizer function `renameCardTitle(deps, file, typedTitle)` (canonical shape per `contracts/vault-executor.md` — `deps` packs app + presets): gate on → the typed title written to the canonical slot **unconditionally** (FR-027 — review A-1; `renameTitle`'s cascade reused as the writer; NOT the FR-014 empty-and-no-alias condition, which scopes the naming-action pre-rename fill only) + `fileManager.renameFile` to the FR-016 owner-folder target with structure preset applied inside it + collision suffix with notice + confirmation notice; gate off → existing frontmatter-only `renameTitle` + hint notice; empty title → no-op at both entry points. Shared-note corner (assumption 3 / review F5): the plan implements the FR-027 default (owner folder); the **Leave in place** corner stays flagged for the owner — if vetoed, it is a small branch in this one function.

**Rationale**: FR-027 + US6 scenarios; `renameTitle` already implements the exact slot cascade (story for stories, title for hierarchy — board-file-writer.ts:94–129) and is reused for the gate-off path and as the gate-on slot writer (review A-1).

**Alternatives considered**: leaving inline rename untouched — rejected (FR-027 is a P2 requirement and the spec's consistency anchor).

## R-15 — Note creation location (FR-030)

**Decision**: `createNote` (board-file-writer.ts:74–85, currently always the board's folder) gains a placement parameter resolved from the structure preset: Flat → board folder; By note type → type folder inside it; None → board folder (today's behavior = 003 default). Creation outside a board is untouched (Obsidian's own new-file settings govern). The 5 `createNote` call sites in board-view.ts pass the resolver result.

**Rationale**: FR-030 (informed assumption 2, D10 interpretation — veto path); amends 003 FR-027/FR-045 (recorded in `contracts/amendments-003.md`).

**Alternatives considered**: `fileManager.getNewFileParent` (obsidian.d.ts:2769) — rejected (that resolves *Obsidian's* new-file preference, not the board's structure preset; notes created from a board must follow the preset per D10).

## Resolved-unknowns summary

No `NEEDS CLARIFICATION` remains in the Technical Context. The three spec informed assumptions (slot-fill value, D10 creation location, shared-note inline rename incl. the Leave-in-place corner) proceed on the owner-veto path as decided in the spec review — the plan implements each spec default and isolates the veto-sensitive decision points (R-14, R-15, FR-014 slot fill) behind single functions so a veto is a contained change.