# Contract: Settings Section UI

**Feature**: `006-board-file-management` | **Module**: `src/ui/settings-board-files.ts` (NEW), rendered from `UsmSettingTab.display()` (src/obsidian/settings.ts) | **Layer**: `src/ui/` — native Obsidian components + CSS variables only (Constitution I.9/IV/VII.2)

The "Board files" section: three preset dropdowns, two action buttons, gate warning, no-boards hint, interrupted indicator. All user-facing strings verbatim from pre-spec §4.1 via `t()` (src/ui/en.ts).

## Layout (FR-001, pre-spec §4.1 copy)

```
Board files
├─ [no-boards hint]                  (only when vault has no boards — FR-005; FIRST in
│                                     that state, gate warning below it — pre-spec §4.1
│                                     `settings.no-boards`: "first-run: no-boards pierwszy,
│                                     gate pod nim" (UX-Q8/L8); spec Edge Cases: "the gate
│                                     warning takes second place in that state")
├─ [section-level gate warning]      (only when gate off/unreadable — single warning,
│                                     FR-003; the only banner when boards exist)
├─ [interrupted indicator]           (only when RunSessionState = interrupted — FR-025;
│                                     names action + files changed; "Run it again" affordance)
├─ File structure        [None ▾ | Flat | By note type]        + helper desc (FR-008)
├─ File names            [None ▾ | Letter prefix | Full prefix] + helper desc (FR-012)
├─ Notes on multiple boards [Leave in place ▾ | Keep one copy | Copy to each board (experimental)]
│                                     + helper desc incl. copy-drift disclosure + lifecycle
│                                     (FR-019) + Keep-one-copy/None no-op note (spec Edge
│                                     Cases; pre-spec §4.1 `option.single.desc`)
├─ [Reorganize files]    action button (FR-008)
└─ [Apply prefixes]      action button (FR-012)
```

## Rules (normative)

1. **Defaults** (FR-001): structure = None, naming = None, multi-board = Keep one copy; shown on fresh install (US1.7).
2. **Persistence** (FR-006): every dropdown change saves immediately via `plugin.saveSettings()` (existing pattern, settings.ts:61); invalid persisted values load as defaults (persistence.md).
3. **Gating** (FR-003): gate off or unreadable → ALL controls disabled + ONE section-level warning with the official path (**Settings → Files and links**, arrow notation per AGENTS.md UX rules). Gate on → enabled, no warning.
4. **Gate freshness** (FR-003, R-02): gate re-evaluated on every `display()` + 1 s `registerInterval` poll while the section is visible; section re-renders ONLY when the gate state flips. Poll lifecycle pinned (review A-7): interval created once (first `display()`), cleared in the `hide()` override (`PluginSettingTab.hide()`, obsidian.d.ts:5739), re-armed on `display()` — never two concurrent intervals (Constitution III.1).
5. **No boards** (FR-005): controls disabled + "no boards found" hint (US1.10); in the zero-boards state it renders FIRST with the gate warning below it (pre-spec §4.1 UX-Q8/L8; spec Edge Cases: "the gate warning takes second place in that state").
6. **Busy state** (FR-007): during a run all controls disabled; second action click ignored (executor re-entrancy guard is the enforcement; UI is the signal).
7. **Actions** (FR-001): two INDEPENDENT buttons — Reorganize files (structure action) and Apply prefixes (naming action). Neither triggers the other.
8. **Indicator** (FR-025): persistent section-level element while interrupted; session state — disappears after restart; clears after a successful re-run (US5.7).
9. **Styling**: Obsidian CSS variables only; no inline `element.style` for visuals (Constitution VII.3); light/dark theme adaptation (Constitution I.9/IV.1); sentence case; no Notice spam for section state (Constitution IV.7).
10. **Copy**: pre-spec §4.1 strings verbatim (Assumptions); helper texts disclose: copies drift and stay until deleted (FR-019), **Keep one copy + File structure = None** no-op for shared notes (spec Edge Cases; pre-spec §4.1 `option.single.desc` — review A-9 reattributes this disclosure from Leave-in-place to Keep one copy), gate path (FR-003).

## Interaction flow

- Click action → executor `runAction` (vault-executor.md) → collision dialog if needed (dialogs-and-notices.md) → run → report dialog / "Nothing to change" → controls re-enable.
- Dropdown change → `plugin.settings.<field> = value` → `saveSettings()` → no run is triggered (naming is separate, FR-010; preset changes apply on the NEXT run, FR-026).

## Test obligations

Owner file: `tests/unit/settings-board-files.test.ts` (NEW, jsdom per the `tests/unit/story-card.test.ts` precedent; requires the obsidian-stub extensions — see plan.md test infrastructure).

- Unit (jsdom): gate-off renders warning + disabled controls; no-boards hint renders FIRST with the gate warning below it (zero-boards ordering, pre-spec §4.1); indicator presence/clearing; dropdown values ↔ settings fields; copy strings match §4.1 dictionary keys; **poll lifecycle (review A-7): `display()`→`hide()`→`display()` yields exactly one live interval — `hide()` clears it, `display()` re-arms it**.
- Integration: gate poll flips state → section re-renders without manual reopen (mock `getConfig`).
