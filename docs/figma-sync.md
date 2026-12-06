# Figma Component Sync — operator runbook

A repo-side developer tooling layer that maps the plugin's in-scope Figma
components to their code paths and reports drift. It is **not** part of the
plugin: nothing in `src/` imports `sync/` and the `/usm-figma-sync` skill —
not the plugin, not an npm script — is the only developer-facing trigger.

- **What it does**: validates the component manifest, reports per-component
  drift (in sync / out of date / unmapped / unknown), builds a confirmed
  edit plan, applies mechanical code-side ops, and leaves an append-only
  audit trail per sync. No component is created or migrated by it.
- **What it does not do**: no Figma-side design-content edits without the
  user's explicit request; no `npm run` channel; no plugin-side trigger.

## Trigger

`/usm-figma-sync` in the OpenCode chat session (the `.opencode/skills/usm-figma-sync/SKILL.md`),
which drives the deterministic scripts: `report.ts` → `apply.ts --baseline-only` (when
stale) → `plan.ts` → user confirms → `apply.ts --plan --confirm` → `apply.ts --audit-only`.

## Prerequisites

- Figma Desktop + the Desktop Bridge plugin running in the USM-Obsidian-Board file (`Local · ready` pill).
- `FIGMA_ACCESS_TOKEN` exported in the shell env (never committed — `{env:FIGMA_ACCESS_TOKEN}`).
- MCP bridge registered in `.opencode/opencode.json`.
- Node 26.x.

## Runtime files (repo root)

- `design-system.map.json` — the canonical manifest (version-controlled; written only by confirmed apply/baseline).
- `sync-state.json` — per-run state (overwritten by confirmed apply/baseline; read-only otherwise).
- `sync-audit.json` — append-only record of every applied sync (`--audit-only`).

## Never-touch rules

- Never commit tokens, metadata or intent files (`.cache/`).
- Never edit the private Figma file's design content without the user's explicit request.
- Never bypass the confirmation gate — nothing applies without the user-reviewed plan hash.
- Never run `apply.ts` against the real repo without the user's confirm.
- Never hand-craft a plan file to dodge the confirmation gate.
- Never commit temp files — metadata, intent and run records travel as `.cache/figma-sync-<ts>.json` (gitignored) and are deleted after every run, whether it succeeded or failed.
- Never apply without a fresh re-check — if the Figma file was edited between the read and the apply, refuse and ask the user for re-review (E-19); never overwrite blindly.

Details: `specs/004-figma-component-sync/` (spec, plan, contracts, quickstart).
