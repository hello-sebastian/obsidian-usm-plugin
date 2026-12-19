# Contract: Naming Helpers (pure domain)

**Feature**: `006-board-file-management` | **Module**: `src/domain/file-naming.ts` (NEW) + hardening of `sanitizeFileName` in `src/domain/templates.ts` | **Layer**: `src/domain/` — zero Obsidian imports

All name transformations and comparisons used by the planner and executor. FR-029 makes file names a trust boundary (typed titles arrive from user input).

## Interface (design-level TypeScript)

```ts
// src/domain/file-naming.ts (NEW)
export function sanitizeVaultName(raw: string): string;        // FR-029 full rules
export function isPathEqual(a: string, b: string): boolean;    // NFC + ci, FR-029
export function comparePathCiNfc(a: string, b: string): number;// deterministic sort, FR-020
export function applyTypePrefix(basename: string, type: NoteType, preset: NamingPreset): string; // FR-012/FR-013
export function stripKnownPrefix(basename: string): string;    // FR-013
export function nextSuffixName(base: string, taken: (candidate: string) => boolean): string; // FR-020 adapter

// src/domain/templates.ts (MODIFY — extend sanitizeFileName in place)
// existing export name and UNTITLED fallback preserved; the 5 existing call sites
// (board-view.ts:1140/1236/1316/1441/1768) unaffected.
```

**Single implementation (no second sanitizer)**: `sanitizeVaultName` IS the hardened `sanitizeFileName` — the hardening lands in `templates.ts` in place; `file-naming.ts` re-exports it under the feature name so planner/executor consumers have one import path. All callers (the existing 5 call sites + 006) run the same rules.

## Rules (normative)

### Sanitizer (FR-029)

1. Remove characters a file name cannot hold: `\ / : * ? " < > | # ^ [ ]`.
2. Strip trailing dots and spaces; collapse/trim whitespace (existing behavior kept).
3. Windows-reserved names — `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9` (case-insensitive, with or without extension) — replaced via the `UNTITLED` fallback path, **preserving the extension**: `CON` → `Untitled`, `CON.md` → `Untitled.md` (informed assumption, owner-veto path — review A-8).
4. NFC-normalize the result; the stored name is exactly the sanitizer output (no later mutation).
5. Empty usable result → `UNTITLED` (existing constant, templates.ts:19).
6. Basename length cap: the basename is truncated to at most 200 characters before the extension (the extension never counts toward the cap) — informed assumption, owner-veto path (review A-10). Rationale: an over-long generated name risks rejection by the runtime; without a deterministic cap, every re-run would abort identically (re-abort loop). The exact runtime limit is unverified — spot-check during implementation.
7. The title slot receives the title **exactly as typed** — sanitization applies to file names only (FR-027/US6.6).

### Comparisons (FR-029)

8. Every path/name comparison in the feature (collision detection, folder merge, owner key, sort, resume lookups) uses NFC-normalized, case-insensitive equality/ordering. No ad-hoc `toLowerCase()` comparisons elsewhere.

### Prefix transformation (FR-012/FR-013)

9. Letter map: Epic→`E`, Task→`T`, Activity→`A`, Release→`R`, Story→`S`; separator ` - ` (space-dash-space). Full map: type name + ` - `.
10. Strip ANY known prefix (letter or full form) from the beginning first, then apply the note's own type prefix. A name containing ` - ` that matches no known prefix is NEVER stripped.
11. Undefined-type notes keep their names (no prefix, no strip).

### Numeric suffix adapter (FR-020)

12. Duplicates get ` 2`, ` 3`, … appended before the extension; detection ci+NFC; the original spelling of the base name is preserved (no case folding in output).
13. Assignment is deterministic given the plan order (planner contract rule 7).

## Invariants

- Pure functions; no I/O; no throws on malformed input (defensive — Constitution II.6).
- Sanitizer output is always a valid, non-empty vault file name.
- `applyTypePrefix` never produces a name with two prefixes (strip-then-apply).

## Test obligations (TDD)

- Sanitizer: each forbidden char; `#`, `^`, `[`, `]` (new vs current behavior); trailing dots/spaces; each Windows reserved name ± extension ± case — **extension preserved on replacement** (`CON` → `Untitled`, `CON.md` → `Untitled.md`, rule 3); **basename >200 chars truncated to the cap, extension untouched** (rule 6); NFC input/output; `UNTITLED` fallback; regression — inputs unaffected by the newly-added rules (forbidden chars, trailing dots, reserved names, length cap, NFC normalization) produce byte-identical output (R-09 scoping); output changes for unsafe inputs (e.g. `Fix login #bug`) are intended and covered by the new-char cases above.
- Comparisons: `Ä` vs `A`-decomposed NFC/NFD equivalence; ci path equality; sort stability.
- Prefix: cross-type replacement; unknown-` - `-name untouched; Undefined untouched; idempotent re-apply.
- Suffix: ci collision detection; spelling preservation; sequence 2,3,…; interleaving with plan order.
