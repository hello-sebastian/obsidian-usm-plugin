# Phase 1 Data Model: Board File Management

**Feature**: `006-board-file-management` | **Date**: 2026-12-17 | **Plan**: [plan.md](plan.md)

All entities are defined at the WHAT level; concrete TypeScript types live in the modules named per entity. Validation rules cite spec FRs. State tiers follow Constitution VI/VII.

## 1. Settings entities (tier 1 — `data.json`)

### StructurePreset / NamingPreset / MultiBoardStrategy

Closed string unions persisted in `UsmSettings` (src/obsidian/settings.ts):

| Union | Values | Default | FR |
|-------|--------|---------|----|
| `StructurePreset` | `none` \| `flat` \| `by-type` | `none` | FR-001/FR-008 |
| `NamingPreset` | `none` \| `letter` \| `full` | `none` | FR-001/FR-012 |
| `MultiBoardStrategy` | `leave` \| `keep-one` \| `copy` | `keep-one` | FR-001/FR-016 |

**Validation (FR-006)**: on load, each value MUST be a member of its union; anything else (unknown string, wrong type, missing) falls back to the default. No partial writes: a corrupted `data.json` yields defaults for every invalid field, valid fields keep their values.

### BoardFileSettings

The three presets as one settings group (field names `fileStructure`, `fileNaming`, `multiBoard`). User-facing labels: **File structure** (None / Flat / By note type), **File names** (None / Letter prefix / Full prefix), **Notes on multiple boards** (Leave in place / Keep one copy / Copy to each board (experimental)) — copy verbatim from pre-spec §4.1 (FR-001, Assumptions).

## 2. Domain entities (pure — `src/domain/file-organization.ts`, `src/domain/file-naming.ts`)

### NoteType + TypeTable

| Type | `usm-object` value | Folder | Letter prefix | Full prefix | Canonical title slot |
|------|--------------------|--------|---------------|-------------|----------------------|
| story | `story` | `Story` | `S` | `Story` | `story` (fallback `title`) |
| epic | `epic` | `Epic` | `E` | `Epic` | `title` |
| task | `task` | `Task` (singular, even for many) | `T` | `Task` | `title` |
| activity | `activity` | `Activity` | `A` | `Activity` | `title` |
| release | `release` | `Release` | `R` | `Release` | `title` |
| undefined | anything else / missing | `Undefined` | — (no prefix) | — | n/a |

**Validation (FR-009)**: `usm-object` matched case-insensitively after trimming (`STORY`, ` task ` resolve); anything not in the five known values → `undefined`. Folder names are fixed English; an existing folder differing only by case merges into the preset spelling (never duplicated/suffixed); empty type folders are never deleted.

### NoteRecord (planner input row)

Pure snapshot of one note relevant to planning:

| Field | Source | Notes |
|-------|--------|-------|
| `path` | vault path (as-is) | sort key (ci+NFC, FR-020) |
| `basename` | file name without `.md` | current name |
| `type` | TypeTable lookup | FR-009 |
| `titleSlotValue` | canonical slot (or `title` fallback for stories), trimmed | slot-fill condition input |
| `hasAlias` | frontmatter aliases non-empty | slot-fill condition input |
| `displayTitle` | resolved cascade (story: `story`→`title`→alias→file name; hierarchy: `title`→alias→file name) — reuse `resolveStoryCascade`/`resolveHierarchyCascade` | FR-014 fill value = pre-rename display title (assumption 1) |
| `linkingBoards` | board files whose body links this note (via existing board parser) | owner-board input |
| `isBoard` | `usm-board: true` (ci+trim, FR-002) | boards are never planned for move/rename/copy |

### BoardRecord (planner input row)

| Field | Notes |
|-------|-------|
| `path`, `basename`, `folder` | board file location anchors organization |
| `linkedNotes` | paths of notes linked from its body (deduplicated; duplicates in body are link occurrences, not separate notes) |
| `isBoard` | always true by construction |

### OwnerBoardResolution

**Rule (FR-016, Key Entities "Owner board")**: among the boards linking to a shared note — the board whose folder already contains the note; otherwise the alphabetically first such board (key: board file basename, ci+NFC; ties broken by path). Pure function; deterministic. Applies to `keep-one` and `copy` strategies and to FR-027 single renames.

### VaultSnapshot

The planner's total input: `boards: BoardRecord[]`, `notes: NoteRecord[]`, `presets: BoardFileSettings`, `existingPaths: Set<string>` (ci+NFC-normalized, for collision pre-flight), `gateOn: boolean`. Built by the adapter (R-08) from `metadataCache` + vault listing — no synchronous disk reads (Constitution V.1).

### PlanItem (discriminated union)

| Variant | Fields | FR |
|---------|--------|----|
| `move` | `notePath`, `targetPath` (folder per preset + sanitized name) | FR-008/FR-016 |
| `rename` | `notePath`, `targetPath` (prefix applied, slot-fill decision attached) | FR-012/FR-013 |
| `slot-fill` | `notePath`, `slot`, `value` (pre-rename display title) | FR-014 |
| `copy` | `sourcePath`, `targetPath` (`<name> (<board>)` or qualified `<folder> - <board>`), `repointBoardPath` | FR-017 |
| `link-repoint` | `boardPath`, `notePath`, `copyPath` (line surgery on list-item matches only) | FR-018 |
| `skip` | `notePath`, `reason: SkipReason`, `detail` | FR-022 |

**Ordering (FR-020)**: items derive from notes sorted by `path` (ci+NFC), ties by `displayTitle`; suffix assignment and report rows follow this order. Two runs over the same snapshot produce byte-identical plans and reports.

### SkipReason (closed enum — exactly three)

`source-vanished` | `target-occupied` | `folder-collision` (Key Entities; FR-022). A board link to a non-existent file counts as `source-vanished`. No fourth reason exists.

### CollisionInfo

`{ plannedName, existingOrPlannedCompetitor[], exampleLine }` — drives the pre-flight dialog (count + list + `Note → Note 2` example, FR-020). Detection is ci+NFC, including collisions **inside the plan itself**.

### NumericSuffixAdapter (pure)

Assigns ` 2`, ` 3`, … to duplicates in plan order; detection ci+NFC; **original spelling of the base name preserved** (FR-020). Deterministic given the sort order.

### SanitizedNameRules (pure — FR-029)

- Removed/replaced chars: `\ / : * ? " < > | # ^ [ ]`
- Trailing dots and spaces stripped; Windows-reserved names (`CON PRN AUX NUL COM1–9 LPT1–9`, ci, ± extension) replaced — **extension preserved** (`CON` → `Untitled`, `CON.md` → `Untitled.md`; informed assumption, owner-veto path — review A-8)
- Basename capped at 200 characters before the extension (informed assumption, owner-veto path — review A-10): a deterministic over-long-name guard — without it, a name the runtime rejects would abort every re-run identically
- Output NFC-normalized; stored verbatim
- Comparisons (paths, names, folders, owner key, sort) use the shared ci+NFC helper
- `UNTITLED` fallback when nothing usable remains (existing behavior kept)

### PrefixTransformation (pure — FR-013)

Strip **any** known prefix (letter or full form, ` - ` separator) from the beginning, then apply the note's **own type's** prefix in the selected form. ` - ` matching no known prefix is never stripped. Undefined-type notes keep their names (FR-012).

### SlotFillDecision (pure — FR-014)

Fires **iff** the action is `apply-prefixes` AND the plan renames this note AND the canonical slot (story: `story`, else `title`) is missing/empty AND `title` fallback (stories) is missing/empty AND `hasAlias` is false. Value = pre-rename `displayTitle` (assumption 1, veto path). **Scope (FR-014, review A-2)**: FR-014 is a rename-scoped rule ("A rename MUST NOT change any card's display title … MUST first write …") — the structure action never renames (FR-010) and produces zero fills; FR-028 authorizes content writes only for this fill + the FR-018 re-point. FR-027 inline renames write the typed title unconditionally via their own path (inline-rename contract A) — they are not FR-014 fills. Plugin-created notes always carry their slot → no fill (US2.4).

### CopyNameBuilder (pure — FR-017)

`<original sanitized name> (<sanitized board basename>)` — the board basename passes through the same sanitizer before interpolation (board files come from disk; FR-029's trust boundary covers every generated name — review A-11); identical board basenames across boards → `<parent folder name> - <sanitized board basename>`; further collisions → NumericSuffixAdapter. Copies follow naming presets: type prefix applied, board suffix stays last (edge case: `E - Auth overhaul (Archive)`).

## 3. Run entities (tier 3 — in-memory; adapter-owned)

### RunPlan

`{ action: 'reorganize' | 'apply-prefixes', items: PlanItem[], collisions: CollisionInfo[], reportLines: ReportLine[] }` — recomputed from scratch on every invocation (FR-026 stateless resume; no persisted plan, no journal — pre-spec D12/D15).

### ReportLine

`{ oldPath, newPath, isNew: boolean }` rendered as `old path → new path`, created files/copies as `→ new (new)` (FR-024, SC-006). One line per **file** (never per link); counters count files, current run only.

### RunSessionState

`{ status: 'idle' | 'running' | 'interrupted', action?: RunPlan['action'], filesChanged?: number, interruptedAt?: SkipReason | 'gate-off' }` — tier-3 in-memory (Constitution VI.5); the settings-section indicator renders from it; disappears after an Obsidian restart (FR-025, session-state assumption).

### Run lifecycle (state transitions)

```
idle ──click──▶ running (controls disabled; second click ignored, FR-007)
running ──gate re-read fails / first error──▶ interrupted (stop immediately;
        consistent partial state per US5 IT; notice + indicator; FR-025)
running ──collisions found (pre-flight)──▶ dialog (Cancel → idle, zero changes;
        Continue → suffixes applied → running continues, FR-020)
running ──all items done──▶ report dialog → idle (zero-change run →
        "Nothing to change" message instead, FR-023/FR-024)
interrupted ──Run it again──▶ running (fresh plan from current vault state, FR-026)
interrupted ──Obsidian restart──▶ idle (indicator gone, session state)
```

**Consistency invariant (US5 IT / FR-025)**: at every stop point, every file from the plan exists at exactly one path (old or new — no loss, no duplication); every completed move has its links updated (gate on); no board card is broken for any file that exists.

## 4. Relationships

- A `BoardRecord` links 0..n `NoteRecord`s (body wikilinks); a `NoteRecord` is linked by 0..n boards (shared when ≥2, in different folders — FR-016).
- `OwnerBoardResolution` maps a shared `NoteRecord` → exactly one owning `BoardRecord`.
- `PlanItem`s reference notes by path; `link-repoint` references the non-owner `BoardRecord` + the `copy` item's target.
- `RunPlan` owns its `ReportLine`s 1:1 with changed files (SC-006).
- `RunSessionState` is written only by the executor; read only by the settings UI.

## 5. What is NOT modeled (deliberately)

- **No journal/undo state** — removed by owner decision (pre-spec D4 undo, D12 journal); recovery is manual via the report.
- **No persisted run plan** — stateless resume (FR-026).
- **No board-file mutations** — boards are identification anchors only (FR-002); never moved, renamed, copied, or deleted — the sole body write is the FR-018 copy-list re-point in non-owner boards (FR-028; mirrors spec Key Entities); the `usm-view` frontmatter is not touched by this feature.
- **No copy lifecycle tracking** — copies are ordinary files after creation; the plugin never deletes/merges/cleans them (FR-019), so no registry is needed.
