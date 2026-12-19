# Contract: Settings Persistence

**Feature**: `006-board-file-management` | **Modules**: `src/obsidian/settings.ts` (MODIFY), `src/obsidian/main.ts` (MODIFY — minimal) | **State tier**: 1 (`data.json` via `loadData`/`saveData`, Constitution VI.5/VII.5)

## Schema addition

```ts
export interface UsmSettings {
  debugMode: boolean;                 // existing
  fileStructure: 'none' | 'flat' | 'by-type';        // NEW, default 'none'
  fileNaming: 'none' | 'letter' | 'full';            // NEW, default 'none'
  multiBoard: 'leave' | 'keep-one' | 'copy';         // NEW, default 'keep-one'
}
```

Defaults live in `DEFAULT_SETTINGS` (settings.ts:27) — single source of truth for FR-001's three defaults (None / None / Keep one copy).

## Load-time validation (FR-006)

`loadSettings()` (main.ts:41–47) extends the existing `Object.assign({}, DEFAULT_SETTINGS, loaded)` pattern with **per-field validation**:

1. Each of the three fields is checked against its union of accepted values.
2. Invalid (unknown string, wrong type, `null`, missing key in a corrupted partial save) → that field falls back to its default; valid fields keep their loaded values.
3. The validated object replaces `this.settings`; a subsequent `saveSettings()` re-persists clean values (self-healing `data.json`).

**Rationale**: Constitution II.6 (defensive data operations, sensible defaults); FR-006 US1.8 (corrupted/invalid persisted value falls back to its default; valid values persist across restarts).

## Save rules

4. Every dropdown change saves immediately (existing pattern: settings.ts:59–65 `onChange` → `saveSettings()`); no debounce needed (user-driven, rare).
5. No new storage files, no board-file writes, no secrets in settings (Constitution II.4).
6. The interrupted-run indicator is NOT persisted — tier 3 in-memory (FR-025, session-state assumption). `data.json` never contains run state.

## Portability note (amends the reading of board-file-format.md:55)

7. Presets are organization **preferences**, not board structure: the map remains fully reproducible from board files alone without this plugin's settings (003 guarantee intact). Uninstall → reinstall reproduces the map; organization presets reset to defaults (accepted — they are plugin UX, and the vault files keep whatever organization the user ran). Recorded in amendments-003.md.

## Test obligations

> Blocked-by prerequisite: `settings.ts` imports `PluginSettingTab`/`Setting` from `obsidian`, which vitest aliases to `tests/helpers/obsidian-stub.ts` — these tests cannot import until the stub is extended (§7.9; plan.md test-infrastructure EXTEND, incl. the `Plugin` persistence seam).

- Unit (`tests/unit/settings.test.ts`): fresh install → three defaults; valid values round-trip; each invalid shape (unknown string, number, null, missing) → default; mixed valid/invalid → per-field fallback; validated settings re-save clean.
- Integration: dropdown change → `saveData` called with the new value (mock `Plugin.loadData/saveData`).
