# Idea Intake: Figma ↔ code component sync

- **Slug**: figma-sync
- **Created**: 2026-11-28
- **Source**: https://www.figma.com/design/J3R2VCQfxw6crtOqMm76yY/USM-Obsidian-Board?node-id=175-232
- **URL Trust Policy**: figma.com not on safe list; fetched via Figma MCP (confirmed by user)
- **Type**: new-capability

## Idea (as captured)

> Ta sekcja w firmie zawiera komponenty, które były podstawą do opracowania komponentów w projekcie - taki mini designsystem/ui kit. Zastanawiam się nad opracowaniem, który będzia linkowała komponenty w kodzie z tymi w figmie. Docelowo chciałbym móc wprowadzać zmiany w komponentach i jeśli o to poproszę, żeby były one synchronizowane z projektem i w drugą stronę - kiedy będziesz tworzył komponent np. przycisk, żebyś rozrysował go jako komponent w figmie. Jednym z celówjst możliwość zachowaniakontroli nad wyglądem bez konieczności uciążliwego opisywania wszystkiego słownie, dwa sprawdzenie jak lokalny model radzi sobie z utrzymaniem design systemu w figmie, trzy utrzymanie spójności (już teraz przyciski się nam rozjeżdżają w projekcie (nie są instancjami jednego komponentu / mają różne style)

## Restated

A mini design system / UI kit linking components in the project's code to components in Figma, enabling bidirectional sync: changes to components can be propagated to the project and back (e.g., creating a button in code should render it as a Figma component).

## Origin & Context

- **Raised by**: [NEEDS CLARIFICATION] (user, pasted text)
- **Trigger**: Inconsistency of buttons in the project — they are not instances of one component and have different styles. A company-internal section holds the components that were the basis for the project's components.

## First-Glance Unknowns

- [NEEDS CLARIFICATION: which Figma file/project holds the design system, and who owns it]
- [NEEDS CLARIFICATION: which components are in scope initially (buttons?) and how they should be linked (Code Connect? tokens? other)]
- [NEEDS CLARIFICATION: what "local model" means here and how the sync is expected to run]
- [NEEDS CLARIFICATION: sync direction and conflict resolution (code → Figma, Figma → code, or both)]
- [NEEDS CLARIFICATION: trigger model — manual on request vs. automated]
- [NEEDS CLARIFICATION: what counts as an "instance" today in this plugin — are button components currently duplicated?]

## Figma source content (captured 2026-11-28, node 175:232 "Components")

Section "Components" in file USM-Obsidian-Board (node 175:232, 3067×2184), containing:

- Symbols: Story (7:16), Chips (7:14), Top instance - Activity, Task, Epic (13:1918), Task Column (21:1978)
- Frame "Icon" (25:1995): Icon component with variants (Diary, Body, Error, Mail, Close, Back arrow, Search, Rotate, Chevron Backward/Foreward, Backspace, Fingerprint, Fingerprint Off, Cropfree, Account, Undo, More vertical, Gesture, Draw, Eraser) × Size (Regular/Small) × Fill (True/False) × Active (True/False) — 24px
- Frame "Release header" (57:191): State=Open / State=Close (106×24)
- Frame "Release" (59:901): Release state=Open (771×326) / state=Closed (771×34)

Fetched via Figma MCP `get_metadata`, file key J3R2VCQfxw6crtOqMm76yY, node 175:232.
Note: no component styles/tokens or Code Connect mapping were captured; no screenshot taken.
