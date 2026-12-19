# Contract: Vault Executor (Obsidian adapter)

**Feature**: `006-board-file-management` | **Module**: `src/obsidian/board-file-organizer.ts` (NEW) | **Layer**: `src/obsidian/` — the ONLY module of this feature that touches `app.vault`/`app.fileManager`/`app.metadataCache` for run operations

Executes a `PlanResult` from the planner, owns the gate, the run lifecycle, the interrupted state, and report emission. All file operations go through official APIs (Constitution I.5); content writes are non-destructive (Constitution II.7).

## Interface (design-level TypeScript)

```ts
export interface OrganizerDeps {
  app: App;                                   // injected, mockable (Constitution III.10)
  getPresets: () => BoardFileSettings;        // tier-1 settings
  onRunEvent: (e: RunEvent) => void;         // UI notifications (report/notice/indicator)
}

export interface RunOutcome {
  status: 'completed' | 'cancelled' | 'interrupted';
  reportLines: ReportLine[];
  skipped: SkippedFile[];
  filesChanged: number;
}

export function runAction(deps: OrganizerDeps, action: PlanAction): Promise<RunOutcome>;
export function renameCardTitle(deps: OrganizerDeps, file: TFile, typedTitle: string): Promise<RenameOutcome>; // FR-027
export function readGate(app: App): boolean;  // R-01: narrow structural cast, fail-closed
export function collectSnapshot(app: App): VaultSnapshot; // R-08: metadataCache-based, no sync disk reads
```

## Gate (FR-003/FR-004)

1. `readGate` = `(app.vault as { getConfig?: (k: string) => unknown }).getConfig?.('alwaysUpdateLinks') === true` — anything else is `false` (fail-closed).
2. Re-read at the start of every action AND **before every single file operation**; a change to off aborts the run immediately (FR-004).
3. When off: every control disabled + section-level warning (settings-section-ui.md); `renameCardTitle` degrades to frontmatter-only + hint (FR-027).

## Snapshot collection (Constitution V.1)

4. Boards discovered via frontmatter `usm-board: true` (ci+trim after trim; never by extension — FR-002) read through `metadataCache` / the existing board parser. Linked notes via existing `parseBoardLinks` over board bodies. No synchronous disk reads (`vault.read` only where content bytes are required: copy source, re-point surgery).

## Execution (per item, in plan order)

5. **move/rename** → `app.fileManager.renameFile(file, newPath)` (R-03 — gate-aware link updates by Obsidian itself; FR-028). Target folder ensured first: ci lookup → reuse/merge; else `vault.createFolder` guarded by existence check (R-04 — it throws when the folder exists).
6. **copy** → `vault.read(source)` + `vault.create(target)` (R-05); target pre-checked ci; race → skip `target-occupied`.
7. **link-repoint** → `vault.process(boardFile, surgery)` rewriting ONLY the copied note's list-item link matches in the non-owner board body: every occurrence, aliases/anchors preserved, list markers and untouched lines byte-identical (FR-018; R-06; board-file-format.md:47–49).
8. **slot-fill** → `vault.process(note, fill)` writing the canonical slot (existing `renameTitle` cascade logic reused — board-file-writer.ts:94–129).
9. **TOCTOU re-check** (FR-022): before each write, re-verify the target is still free and the source still exists; violations → skip with the matching reason, never overwrite.
10. **Skip reasons** — exactly three: `source-vanished` (incl. board link to a non-existent file), `target-occupied`, `folder-collision` (a FILE occupies the target folder path; an existing ci-equal FOLDER merges, FR-009/FR-022). Every skip is listed in the skipped-files dialog with its reason (FR-022).

## Run lifecycle (FR-007/FR-025/FR-026)

11. Re-entrancy guard: a second invocation while `running` is ignored; controls disabled for the whole run (FR-007, US1.6).
12. Pre-flight: collisions found → dialog BEFORE any write; Cancel → zero changes; Continue → apply NumericSuffixAdapter results, proceed (FR-020).
13. First error or gate-off mid-run → stop immediately; vault stays in the consistent partial state (data-model.md §3 invariant); notice names the action + files changed; gate-off notice first asks to re-enable the setting (FR-025).
14. Interrupted state is tier-3 in-memory (`RunSessionState`); indicator until a successful re-run; gone after restart (FR-025).
15. Re-run = fresh `collectSnapshot` + `planAction` — no memory of the old plan; preset changes take effect (FR-026).
16. Report: opens at the end of EVERY run including interrupted (that run's changes only + skipped list); zero-change run → "Nothing to change" message (FR-023/FR-024). Counters count FILES, current run only.

## Re-render (FR-011, R-07)

17. After a run completes, the organizer triggers a debounced (250 ms, `src/domain/debounce.ts`) "boards changed" callback consumed by open BoardViews → `renderMap()`. No new BoardView event registration for the common path (renameFile rewrites board links → existing `metadataCache.on('changed')` wiring re-renders). Debounced; no event loop (FR-011).

## Anti-invariants (hard bans)

18. NEVER overwrite, delete, or trash any file (FR-021; SC-007 is verified by an anti-delete audit in E2E).
19. NEVER modify note/board content beyond slot-fill and re-point (FR-028); body bytes of untouched lines preserved (FR-028/US1.11).
20. NEVER touch board files themselves (FR-002) — they are not rename/move/copy/delete targets, ever.
21. All event/interval registrations via `register*` helpers (Constitution III.1).

## Test obligations

Owner file: `tests/integration/organize-run.test.ts` on `tests/helpers/mock-board-vault.ts` (canonical extension list in plan.md Project Structure / R-12: gate mock read fresh per call, renameFile link-update mock, createFolder throws-on-exists, event emission, folder-aware getFirstLinkpathDest, failure-injection seam, persistence seam).

- **Named link-rewrite test (§7.9 v2.6 QA-M3/M1/M4; FR-018/FR-028)**: copy re-point preserves aliases/anchors, rewrites every occurrence, leaves owner-board links and links in other notes untouched, non-target lines byte-identical, no-op on re-run.
- **Anti-delete spy (§7.9 v2.9; FR-021/SC-007)**: organizer never calls `vault.delete`/`fileManager.trashFile` — asserted across a full run AND an interrupted run (mock call-recording); the E2E audit stays as defense-in-depth.
- Item variants: move/rename/copy/slot-fill/link-repoint each executed; gate abort mid-run; **per-op gate re-read oracle** (gate flipped off between two ops → the second op never executes, FR-004); TOCTOU skips ×3 reasons; **ci folder merge** (existing `task/` + preset `Task/` → contents merge, no duplicate/suffix, FR-009); **board-detection variants** (`usm-board: TRUE`, padded value, `.md` without the flag is NOT a board, board at the vault root — FR-002); Cancel = zero writes; report contents/counters; re-entrancy ignored; interrupted indicator lifecycle; **empty type folders never deleted** (FR-009/edge).
- **Resume corners (§7.9; FR-026)**: copies reused (expected path = reuse, not collision); a different file at a target path → collision dialog; preset changed between interruption and re-run takes effect; re-run on a clean vault = no-op.
- **Bounded re-render (§7.6; FR-011)**: after N renames the re-render count is bounded and no loop (requires mock event emission).
- E2E (`test-vault/` + `usm-e2e`): gate flip mid-run; **§7.5 slot-cascade guard = quickstart scenario 9** (canonical slot rewritten + one synonym per story-file-format.md:9–16 + `[[X|alias]]` case + board-body links + render without `isBroken`; fixtures: board link to S4, alias fixture, `app.json` gate pin + restart/eval, restore after mutation; pre-approved fallback if Obsidian doesn't update); SC-008 200-file report (fixture generation assigned in quickstart S8).
