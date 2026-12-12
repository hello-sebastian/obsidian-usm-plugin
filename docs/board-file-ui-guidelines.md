# Board file management — Obsidian UI guidelines (Figma mapping)

Source of truth: locally installed **Obsidian 1.14.5** (`app.css` + `app.js` from `obsidian.asar`), light theme.
Target: Figma file **"USM Obsidian Board"** (`J3R2VCQfxw6crtOqMm76yY`), page **Design**.
Everything below is built from **reusable components/instances** — no hand-drawn look-alikes.

---

## 1. Buttons

### Obsidian (real values)

| Property | Value |
|---|---|
| base | `inline-flex; center; color --text-normal #222; font-size 13px; border-radius 5px; border 0; padding 4px 12px; height 30px; font-weight 400; background --interactive-normal #fff` |
| input shadow | `--input-shadow: inset 0 0 0 1px rgba(0,0,0,.12), 0 1px 2px 0 rgba(0,0,0,.065)` |
| hover | `background --interactive-hover #fafafa`; `--input-shadow-hover: inset 0 0 0 1px rgba(0,0,0,.17), 0 1px 2px 0 rgba(0,0,0,.1)` |
| focus-visible | `0 0 0 3px --background-modifier-border-focus #bdbdbd` |
| **disabled** | **`opacity: 0.7`** + `cursor: not-allowed` |
| `mod-cta` | `background --interactive-accent (~#9873F6 / #8A5CF5)` + white text |
| `mod-warning` | `background #e93147` + white text |
| ghost-like (`.clickable-icon`) | transparent; hover `--background-modifier-hover rgba(0,0,0,.067)`; `.is-disabled` → not-allowed + opacity .7; padding 4px 6px; radius 4px; color `--text-muted #5c5c5c` |
| other disabled (`.setting-item.mod-action`, `.checkbox-container`, `.dropdown.mod-disabled`) | `opacity: 0.5` |
| `.menu-item.is-disabled` | `cursor: default` + `--text-faint #ababab` |

### Figma mapping — component set `Button` `204:462`

Variants: `State = Default | Hover | Disabled` × `Variant = Ghost | Bordered | Filled`, plus `Variant = CTA` at `State = Default | Hover | Disabled` — **12 variants** (Disabled×CTA `408:4071` added in the v2.8 quality package).

- **NEW this round — Disabled variants** (clone of each Default + frame `opacity = 0.7`, matching `button[disabled]`):
  - `State=Disabled, Variant=Ghost` → `391:948`
  - `State=Disabled, Variant=Bordered` → `391:956`
  - `State=Disabled, Variant=Filled` → `391:964`
  - Default/Hover untouched.
- **NEW this round — CTA variants** (Obsidian `mod-cta` = accent bg + white text), cloned **inside** the set from the corresponding Filled variants and restyled with the file's own tokens:
  - `State=Default, Variant=CTA` → `399:3749`: fill bound to `interactive/accent` (`VariableID:140:235`, #A07BC7); text bound to `text/on-accent` (`VariableID:141:238`, white).
  - `State=Hover, Variant=CTA` → `399:3757`: fill bound to `interactive/accent-hover` (`VariableID:141:253`, #8665AA — the darker-accent hover treatment); same white text; **no stroke** — fill-only; the halo stroke was removed in the v2.8 quality package (pre-spec §11.6 pkt 5). Do not re-add.
  - `State=Disabled, Variant=CTA` → `408:4071` (v2.8 package): Disabled treatment (`opacity 0.7`) on the CTA fill — completes the 3×4 variant grid. Component-property→layer bindings re-written after the clone per the rule in flag #7; verified with temp instances (Label override applies on both variants), temps deleted.
- **Dropdown pattern (owner decision):** there is no separate Dropdown component and none should be created — a dropdown in this design system **is a Button instance with the icon slots enabled** (chevrons glyph in the right slot + Label). Example control nodes: `I356:1690;356:1232;377:601;356:1209;356:1585;356:1144;356:1578` (inside mock `356:1690`).
- `Ghost` ≈ Obsidian's transparent/`.clickable-icon` button (hover fill `rgba(0,0,0,.067)` = `--background-modifier-hover`). ✔
- `Bordered` / `Filled` are **Figma-side extensions** (`#E4E4E4` fill+stroke, 1.33px stroke, ~32.7px height). Obsidian's default button is borderless white + inset shadow at 30px — no core equivalent. ⚠ flagged.
- Icon slots (`Show left icon#356:55`, `Show right icon#356:48`) default **on** in the master; turn them off for text-only action buttons.

---

## 2. Settings (`.setting-item`, `.setting-group`, vertical-tab-content)

### Obsidian (real values)

| Property | Value |
|---|---|
| group surface | `--setting-items-background = --background-primary-alt #fafafa`; padding-x/y 20px; radius `--radius-l` 12px |
| group divider | 1px `--background-modifier-border #e4e4e4` |
| `.setting-item` | `flex; align-items flex-start; row-gap 12px; border-radius 12px; padding 16px; margin-bottom 8px`. Inside `.setting-group`: transparent, padding 20px, `::before` divider = border-**top** inset 20px, **none on first child** |
| `.setting-item-info` | `flex 1 1 auto; min-width 0` |
| `.setting-item-control` | `flex; justify-content flex-end; align-items center; gap 8px` |
| item name | 13px / **400** / `--text-normal #222` |
| group heading | 15px / **600** / `#222` |
| settings modal | `.modal.mod-settings` bg `--modal-background`; `.vertical-tab-header` flex `0 0 25%` (min 200 / max 250px), border-inline-end 1px `--divider-color` |

### Figma mapping

- Reused masters: `settings-group` `356:1208` (itemSpacing 10, `#fafafa`, radius 12 ✔), `setting-item` `356:1143`, `vertical-tab-content` `356:1231`.
- Built states live in frame **"Board files — settings states"** `391:972` (4 states, one `settings-group` master reused via instances):
  1. `State 1 — Normal (gate on)` `391:973`
  2. `State 2 — Gate OFF` `392:1277` (controls = Disabled buttons; gate warning shown **once** at section level)
  3. `State 3 — reserved (undo removed in v2.8; deferred mocks)` `392:1602` (renamed placeholder in v2.8 — do not build content into it; formerly "Empty undo")
  4. `State 4 — Multi-board` `392:1906`
- ⚠ The `vertical-tab-content` master ships a **fixed trailing "Developer" settings-group** that cannot be removed; hide it per instance (`visible=false`).
- ⚠ The `settings-group` master `356:1208` ships **stale pre-copy-fix default items in its Items Slot** ("Files structure"/"Files naming" with the old broken copy and duplicated warnings — the same stale content the read-only mock `356:1690` displays, including its visible Undo row; the mock is intentionally not updated — pre-spec D4). Every fresh instance inherits them: hide per instance (`visible=false`) or clean the master. The `setting-item` master `356:1143` likewise ships a default **"None" Button** in its control Slot — hide per instance on rows without a select.
- ⚠ Instance sublayers whose ids dangle ("The node … does not exist") break `figma_capture_screenshot` for the whole frame. Cause observed: corrupted instances created via deep programmatic nesting; replace such instances instead of repairing them.
- Option sets: per the owner decision, a dropdown is a **Button instance with the icon slots enabled** (pattern + example node ids in §1). The four state frames in `391:972` instead express options as multi-line **Description** helper text — a layout decision for the mock, not a component gap.

---

## 3. Modal / Dialog

### Obsidian (real values)

| Piece | Value |
|---|---|
| `.modal-container` | `flex center; absolute inset 0; z-index 50` |
| `.modal-bg` | `absolute inset 0; background --background-modifier-cover` = `rgba(220,220,220,.4)` (light) × `bgOpacity .85` |
| `.modal` | bg `--modal-background = --background-primary #fff`; radius `--modal-radius = --radius-l 12px` (mac `--radius-xl 24px`); border `--modal-border-width 1px solid --modal-border-color` (`#e4e4e4` or hover `#dadada`); padding 16px; min-height 100px; width `--dialog-width 560px`; max-width 80vw; max-height 85vh; flex column; overflow auto |
| shadow | `--shadow-l: 0 1.8px 7.3px rgba(0,0,0,.071), 0 6.3px 24.7px rgba(0,0,0,.112), 0 15px 30px rgba(0,0,0,.1)` |
| `.modal-title` | 15px / **600**; `margin-inline auto`; text-align start; line-height 1.3 |
| `.modal-content` | `flex 1 1 auto`; font-size 15px |
| `.modal-button-container` | `margin-top 1.5em; flex; justify-content flex-end; gap 8px; flex-wrap wrap` |
| close / header button | `absolute; top 6px; inset-inline-end 6px; padding 4px; z-index 50` (`.mod-cta` → accent) |
| DOM | `modal-container > modal-bg + modal`; modal holds close/header-button, `modal-title`, `modal-content`, `modal-button-container` |

### Figma mapping

- **NEW component `Dialog` `394:2287`** (in the Components section) mirrors the DOM/CSS above: absolute `modal-bg` scrim + centered `modal` (560px, radius 12, 1px `#e4e4e4` inside stroke, the three `--shadow-l` layers, padding 16) with `modal-header` (title + close), `modal-content`, `modal-button-container` (Cancel = Ghost; Continue = Filled Button instances in the component's default row, swapped to the **CTA** variant on instance `394:2318`).
- **Button order (owner decision, round #8): Obsidian-native — [Cancel] left, [primary/CTA] right.** Verified in installed Obsidian 1.14.5 (`obsidian.asar`): core modals build `addCancelButton()` → `addButton(…setCta()…)` with `setInitialFocus()` on the CTA (settings/account/merge dialogs). The repo's `ConfirmModal` (`src/ui/dialogs.ts`, actions first / Cancel last) is **not** the pattern for these dialogs — a conscious spec decision (pre-spec D6).
- **Instance `Dialog — Duplicate file names` `394:2318`** carries the exact collision copy (title, `{count}` message, Continue/Cancel) and already matches the Obsidian-native order.

---

## 4. Flagged mismatches (can't express faithfully — do not fake)

1. ~~No accent/CTA Button variant~~ **RESOLVED**: `State=Default, Variant=CTA` `399:3749` and `State=Hover, Variant=CTA` `399:3757` added to set `204:462` — accent bg bound to `interactive/accent` / `interactive/accent-hover`, white text bound to `text/on-accent`; **plus `State=Disabled, Variant=CTA` `408:4071`** (v2.8 package — set is now 12 variants); Dialog instance `394:2318`'s Continue swapped to CTA (component `394:2287` default row unchanged). The hue mismatch vs Obsidian remains flagged separately (#4).
2. **`cursor: not-allowed`** on disabled controls is inexpressible in Figma.
3. **Bordered/Filled buttons** (`#E4E4E4`, 1.33px, ~32.7px) have no Obsidian core equivalent (Obsidian = white + inset shadow @30px).
4. **Accent hue**: Figma `interactive/accent` `#A07BC7` vs Obsidian `~#8A5CF5 / #9873F6`.
5. **Type weights/colors**: setting-item/group names use Inter Medium 500 `#1A1A1A` vs Obsidian 400/600 `#222`.
6. **Dividers**: Figma `setting-item` draws a bottom divider on the *last* item; Obsidian shows a top-inset divider *between* items only.
7. ~~Cloned Disabled Button variants lose component-property→layer bindings~~ **REPAIRED**: `clone()` (and moving a clone into the set) drops `componentPropertyReferences` on sublayers — proven empirically (master Label refs `{characters:"Label#204:3"}` vs clone `{}`). Fix used: write `componentPropertyReferences` directly on the variant's sublayers (writable per Figma docs on component sublayers), copying the master's ref map by layer name. Label + both icon booleans now apply on all three Disabled variants (`391:948/956/964`, ids unchanged). **Rule for future variants: after any programmatic clone, re-write `componentPropertyReferences` by layer name.**
8. **Close button** is a Ghost Button with a "✕" glyph, not Obsidian's icon-only `.clickable-icon`.
9. ~~No Dropdown/Select component~~ **RESOLVED by owner decision**: a dropdown in this system is a Button instance with the icon slots enabled (pattern + example node ids in §1); no separate component to create. The state frames' Description-text option lists are a layout choice, not a gap.
10. The `vertical-tab-content` master's fixed trailing "Developer" group must be hidden per instance.
