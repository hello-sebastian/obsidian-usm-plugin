# Design System Catalog — operator runbook

A repo-side, one-page HTML artifact that shows every component in
`design-system.map.json` and its honest state at generation time: its code
side (`styles.css` comparison), a preview (or an explicit unavailable marker),
a screenshot (when the skill put one in place), and its sync date/status. It
is a **read-only developer artifact** — never a sync trigger, never a plugin
feature. Nothing in `src/` imports it: the plugin never sees the catalog.

- **What it does**: renders the committed manifest + state as a self-contained
  page (no scripts, no network assets) with honest degradation markers where a
  source is missing or unavailable.
- **What it does not do**: never edits or triggers a sync; never renders a
  Figma claim without Figma-side metadata; never invents values, dates,
  statuses, or images. Staleness is decided from recorded state, never
  timestamps.
- **Live preview**: each entry renders the component's real markup (from the
  recorded fixture) with the plugin's real `styles.css` inlined verbatim.
  Previews are context-honest, not thumbnails: every button that has a real
  wiring path renders with **inert** callbacks (`() => {}`) — the button is
  visible and non-functional, never fired and never a drawn look-alike; icons
  render as real glyphs (lucide-style stroke, the same family as Obsidian's
  built-in set) for the icons the plugin uses (`plus`, `chevron-down`,
  `chevron-right`) — the rest stay honest labeled `usm-stub-icon` placeholders
  (the test harness has no icon set beyond those). Extraction is **whole-cell context**
  (e.g. the header cell with the pill, the link and the add button), with real
  link context (`headerLinks`) so hover/link affordances stay reachable. The
  comparison table's default scope is the rendered **root** element (the
  component's own declarations); contained sub-element classes stay in the
  live preview. `Button` (Modal runtime) renders no preview — honest
  `preview-unavailable` with the real reason, never a drawn placeholder. The
  stylesheet is built on Obsidian's runtime CSS variables (`--background-primary`,
  `--interactive-accent`, `--size-4-*`, …), which do not exist in a standalone
  page — so the generator defines a documented **default-theme shim** (approximate
  Obsidian default values, light + dark) in the page's chrome style block. The
  preview is consequently the honest "real markup + real plugin styles with a
  documented default theme" path — **not** a pixel-perfect Obsidian render and
  **not** a screenshot. The header of the page states the shim; the shim's values
  live in the generator (`CHROME_STYLE` in `sync/domain/catalog.ts`).
- **Honest markers are the default**: `preview-unavailable` (with a real reason), `unmapped` (code-side), `missing-code-path`, `missing-in-figma` (Figma-side), `screenshot-missing` — the entry degrades to these, never to a fabricated state (see the Fixture contract in the 005 contracts doc for the full list).
- **Screenshots**: the generator only reads committed files
  (`screenshots/<component-id>.png`) — it never creates or fetches them. Screenshots
  appear only after a skill run that captures them (Figma-side, at metadata-capture
  time — the skill refreshes `<component-id>.png` via the Figma bridge and the page
  is regenerated). No screenshot present → an honest `screenshot-missing` marker
  with the reason, never a broken image and never a fabricated one.

## Trigger

`/usm-figma-sync` in the OpenCode chat session — the catalog regenerates as the
skill's final content step. There is no npm script and no plugin command; the
skill is the single trigger. Never run the generator by hand or wire it into a
build step.

## Output

`docs/design-system-catalog/index.html` + `docs/design-system-catalog/screenshots/`
— git-tracked, regenerated in place each full skill run (atomic write; the
prior page is never overwritten on failure). When a screenshot is genuinely
absent — e.g. a repo with no Figma-side capture yet — the page still renders
with honest `screenshot-missing` markers; this is expected, not a defect
(see the Screenshots section above for the capture flow).

## Regeneration

The skill runs, from the repo root, on every full run:

```bash
node sync/scripts/catalog.ts --manifest design-system.map.json --state sync-state.json --figma <session-metadata.json> --out docs/design-system-catalog
```

with the session metadata in a `.cache/figma-sync-<ts>.json` temp file (deleted
after the run, whether it succeeded or failed). The report then links the
committed page. The generator is idempotent: re-running with unchanged inputs
yields byte-identical output except the isolated `generated-at` region.

## Never-touch rules

- Never hand-edit `docs/design-system-catalog/index.html` — it is regenerated.
- Never commit `.cache/` temp files or raw session metadata
  (`.cache/figma-sync-<ts>.json`) — metadata travels as a temp file and is
  deleted; only the rendered page (and its screenshots) is committed.
- Never commit the page without a skill run that rewrote it — a hand-copied or
  hand-assembled page misrepresents the current state.
- Never commit the generated page or screenshots as anything other than the
  dev artifact they are; never treat it as a build or release artifact.

Details: `specs/005-design-system-catalog/` (spec, plan, contracts, quickstart).
