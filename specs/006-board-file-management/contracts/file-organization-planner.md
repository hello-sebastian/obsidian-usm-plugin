# Contract: File Organization Planner (pure domain)

**Feature**: `006-board-file-management` | **Module**: `src/domain/file-organization.ts` (NEW) | **Layer**: `src/domain/` — ZERO Obsidian imports (Constitution III.10/VII.2)

Computes the full deterministic plan for one action from a pure `VaultSnapshot`. No I/O, no Obsidian types, no side effects — the executor (vault-executor.md) is the only consumer of Obsidian APIs.

## Interface (design-level TypeScript)

```ts
export type PlanAction = 'reorganize' | 'apply-prefixes';

export interface PlanInput {
  snapshot: VaultSnapshot;          // data-model.md §2
  action: PlanAction;
}

export interface PlanResult {
  items: PlanItem[];                // ordered per FR-020
  collisions: CollisionInfo[];      // empty → no dialog (FR-020)
  needsSlotFills: SlotFillItem[];   // FR-014 decisions — apply-prefixes ONLY; always
                                    // empty for the structure action (rule 5 scope)
}

export function planAction(input: PlanInput): PlanResult;
export function resolveOwnerBoard(note: NoteRecord, boards: BoardRecord[]): BoardRecord | null;
export function computeTargetPath(note: NoteRecord, board: BoardRecord, presets: BoardFileSettings): string;
```

## Rules (normative — cite FR)

1. **Discovery scope**: only notes linked from any board's body are planned (FR-008). Board files are never planned for move/rename/copy (FR-002). Attachments, embeds, unlinked files are out of scope (spec Assumptions).
2. **Structure placement** (FR-008): `none` → no items; `flat` → board folder; `by-type` → `<board folder>/<TypeFolder>/` with the TypeTable from data-model.md §2 (`Undefined` for missing/invalid `usm-object`).
3. **Multi-board** (FR-016): shared note (≥2 boards in different folders) → `leave`: untouched; `keep-one`: move to owner board's folder per structure (no-op when structure = `none`); `copy`: original per owner rule + structure, one copy per non-owner board (FR-017 naming). Same-folder boards are NOT a multi-board case (edge cases).
4. **Naming** (FR-012/FR-013): `apply-prefixes` renames via PrefixTransformation; `none` naming → no rename items. Structure action never renames (FR-010); naming action never moves (separate actions, FR-001).
5. **Slot fill** (FR-014 — naming action ONLY, review A-2): SlotFillDecision from data-model.md §2 — fires iff the action is `apply-prefixes` AND the plan renames this note AND the canonical slot (or `title` fallback for stories) is empty AND no alias → fill with pre-rename `displayTitle`. The structure action never renames (FR-010) and produces zero fills (FR-028 authorizes content writes only for the rename-scoped fill + the FR-018 re-point); FR-027 inline renames write the typed title unconditionally via their own path — not FR-014 fills. Assumption 1 (veto path): value = pre-rename display title, NOT a prefix-stripped variant.
6. **Collision pre-flight** (FR-020): every target name checked ci+NFC against `existingPaths` AND against names inside the plan. Collisions → `CollisionInfo` list (count + files + `Note → Note 2` example); the executor opens the dialog before ANY write.
7. **Determinism** (FR-020/FR-024): notes sorted by `path` ci+NFC, ties by `displayTitle` ci+NFC; suffix assignment, collision detection, and item order follow it. Same snapshot → byte-identical plan.
8. **Idempotency** (FR-023): a note already at its target path yields no items.
9. **Resume** (FR-026): the planner has NO memory of previous runs — the snapshot IS the state. A copy at its expected path (copy strategy) yields no duplicate; a different file there → collision.

## Invariants

- Zero mutation of inputs (pure).
- Every planned file appears in at most one path-changing item (no loss/duplication — US5 consistency invariant).
- No item may target a board file path or a path outside the vault.
- `PlanResult.items` order === report row order (FR-024).

## Test obligations (TDD — Red first, Constitution III.9)

- Every §7.17 matrix cell (D1 structure × D13 strategy × D2 naming) incl. the non-obvious ones: (c)+None no-op, (a)+By note type shared in folder root, (b)+naming copies prefixed, (b)+None copies in root.
- Owner rule: contained-in-folder wins; else alphabetically first among linkers; tie-break by path; ci+NFC key.
- Determinism: shuffled input order → identical plan; suffix assignment stability.
- Slot fill: story `story`→`title` fallback; alias present → no fill; plugin-created note → no fill; Undefined type → no fill, no prefix; **scope pin (review A-2): a `reorganize` action produces zero fills even when slots are empty — fills attach only to notes the `apply-prefixes` plan renames**.
- Prefix: cross-type replacement (`E - X` story + Full → `Story - X`); unknown ` - ` name never stripped; Undefined keeps name.
- Copy naming: board suffix; qualified `folder - board` on identical basenames; suffix stays last under prefixes; **board basename containing a forbidden char (e.g. `#`) is sanitized in the copy name (review A-11)**.
- Idempotency: second pass over an organized snapshot → empty plan.
- Type resolution (FR-009): `STORY` / ` task ` (ci+trim) → Story/Task; typo (`epis`) → Undefined **even when a `story`/`title` slot is present** (D9); folder spelling on disk is always the preset's.
- Board exclusion (FR-002/edge): board files never appear as items even when linked from another board; a board at the vault root plans normally.
- Resume corner (rule 9): a different file at an expected copy path → collision entry (not silent reuse).
- Out-of-scope pin: embeds (`![[...]]`) and unlinked files produce no items (the board parser regex cannot match embeds — pin it so a parser change cannot silently widen scope).
