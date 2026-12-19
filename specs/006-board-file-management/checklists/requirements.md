# Specification Quality Checklist: Board File Management

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-14
**Feature**: [spec.md](../spec.md)

## Content Quality

- [X] No implementation details (languages, frameworks, APIs)
- [X] Focused on user value and business needs
- [X] Written for non-technical stakeholders
- [X] All mandatory sections completed

## Requirement Completeness

- [X] No [NEEDS CLARIFICATION] markers remain
- [X] Requirements are testable and unambiguous
- [X] Success criteria are measurable
- [X] Success criteria are technology-agnostic (no implementation details)
- [X] All acceptance scenarios are defined
- [X] Edge cases are identified
- [X] Scope is clearly bounded
- [X] Dependencies and assumptions identified

## Feature Readiness

- [X] All functional requirements have clear acceptance criteria
- [X] User scenarios cover primary flows
- [X] Feature meets measurable outcomes defined in Success Criteria
- [X] No implementation details leak into specification

## Notes

- Items marked incomplete require spec updates before `/speckit.clarify` or `/speckit.plan`
- Validated 2026-12-14 (iteration 2, after three independent reviews — architect, SSOT, QA): all 16 items re-verified pass. Iteration 1 had marked "testable/unambiguous", "SC measurable", "edge cases identified", and "FRs have clear acceptance criteria" pass prematurely; the QA review exposed real gaps in those four, now fixed (see below).
- Domain vocabulary (`usm-board`, `usm-object`, wikilinks, frontmatter title slots) is retained deliberately: it is the vault data model users see, not an implementation choice. No module names, file paths, or Obsidian API symbols appear in requirements.
- Zero `[NEEDS CLARIFICATION]` markers: all product decisions (D1–D15) were closed in pre-spec v2.9 (`docs/board-file-management.md`, eight review rounds).
- **Fixes applied in iteration 2** (from the three reviews, deduplicated):
  - Owner-board domain ("among the boards linking to this note") added to FR-016/FR-017 + "Owner board" defined in Key Entities (architect MAJOR-1, SSOT #4, QA MAJOR-6).
  - `---###` merged User Story 6 header split into a proper heading (architect MINOR-4, SSOT #1).
  - FR-025 "consistent partial state" given an operational definition in the US5 Independent Test (QA MAJOR-1).
  - SC-004 rewritten to exclude the FR-027 frontmatter update from "zero file modifications" (QA MAJOR-2).
  - FR-027 shared-note target + no-copies-on-single-rename clause added; new informed assumption flags it for owner review (QA MAJOR-3).
  - FR-029 file-name sanitization added (typed title, prefix, board suffix, collision suffix; NFC comparison; storage as-is) (QA MAJOR-4, SSOT #7).
  - FR-020/FR-024 planner determinism (sort by path, ci+NFC, tie by title; suffix + report order follow it) added (QA MAJOR-5).
  - FR-016/FR-017 structure-applies-within-owner-folder clarified; US4 IT/US4.1 pin "By note type"; §7.17 composition matrix referenced in Assumptions (QA MAJOR-6).
  - New FR-028 content-modification ban beyond FR-014/FR-018 (architect MINOR-3, D8 negative).
  - FR-003 gate-state freshness (section re-renders on settings change) + FR-011 board re-render after a run, debounced, no event loop (architect MINOR-2, QA MINOR-8, SSOT #8, pre-spec §7.6).
  - FR-002/FR-009 case-insensitive matching for `usm-board`/`usm-object` after trimming + type-folder case-merge edge case (QA MINOR-3).
  - FR-014 slot-fill condition corrected for stories (canonical slot or `title` fallback, no alias); US2.2 asserts the `story` slot value (SSOT #3, QA MINOR-5).
  - FR-017 split owner-designation vs placement (resolves the (b)+None tension) + (b)+naming copies-prefixed edge case (architect MINOR-1, QA MINOR-4, SSOT #5).
  - FR-030 creation location (D10) codified as a requirement; assumption provenance softened to "interpretation of D10" + None case + test path (architect MINOR-5, SSOT #2, QA MINOR-6).
  - Dependencies now cite `board-file-format.md:57` (SSOT #9).
  - SC-001 exceptions + "as a result of the run" wording; SC-006 `(new)` format aligned; SC-008 made testable (QA MINOR-2, SSOT #10).
  - US1 narrative "board files are never touched" corrected to the precise FR-002 list (QA MINOR-7).
  - Mobile wording rephrased: verification deferred, multiplatform support preserved (constitution I.4) (architect MINOR-6).
  - Acceptance scenarios added to anchor FR-001/005/006/010/019/022/024/025 (QA MINOR-1, SSOT #6).
- **Three informed assumptions remain, flagged for owner review** (none is a new product decision): (1) slot-fill value = pre-rename display title (FR-014/SC-002); (2) creation location per D10 = structure preset, now FR-030; (3) shared-note inline rename follows the FR-016 owner rule with no copies on a single rename (FR-027). The owner may veto any of them before `/speckit.plan`.
- **Re-review (iteration 3, single reviewer combining architect + SSOT + QA lenses) — verdict NEEDS-FIX with 1 MAJOR + 5 MINOR, all six applied**:
  - F1 (MAJOR): US6.1 acceptance oracle corrected — **Full prefix** + Task yields `Task/Task - Fix login.md` (was wrongly `Task/T - …`, the letter form).
  - F2 (MINOR): FR-028 got a dedicated anchor — new US1 scenario 11 (note body byte-identical outside the FR-014 slot fill and FR-018 copy re-point).
  - F3 (MINOR): case-insensitive + trim matching for `usm-board`/`usm-object` (FR-002/FR-009) documented in Assumptions as a defensive interpretation — the pre-spec registers ci only for collisions/folders/owner keys/sorting; consistent with constitution II, D9 preserved.
  - F4 (MINOR): FR-011's API-flavored example removed (no implementation details); the re-render mechanism deferral to plan is now noted in Assumptions (pre-spec §7.6 wanted a spec-level decision; FR-011 pins the testable contract).
  - F5 (MINOR): the **Leave in place** corner of shared-note inline rename (note outside every linking board's folder) is explicitly named in informed assumption 3 for owner review.
  - F6 (MINOR): the composition-oracle assumption no longer attributes the (b)+None cell to edge cases — it is covered by FR-017 and US4.4.
- Reviewer also confirmed: iteration-2 fixes all landed correctly (owner-board domain, US6 header, FR-025 operational definition, SC-004↔FR-027 consistency, FR-029/028/030, determinism, 003 citations `:47/:48/:49/:57`, scenario anchors); no Undo/journal/fourth-skip-reason traces; all 30 FR testable; SC-001–008 measurable. None of the three informed assumptions requires an owner decision before `/speckit.plan` — all may proceed on the veto path.