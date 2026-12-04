# Root-cause repair — design-system catalog mechanism

**Cel (root-cause, nie łata objawów):** naprawić mechanizm podglądu/katalogu
(`sync/scripts/catalog-runner.ts` + `sync/scripts/catalog.ts` + `sync/domain/catalog.ts`
+ `sync/scripts/catalog-preview-map.json` + harness testowy) tak, żeby **kolejne
sync / build katalogu dla nowych komponentów i nowych funkcji** nie zatrzymały się na tych samych
7 problemach, które ujawnił użytkownik (live preview). Bez dotykania Figma, bez commitów
katalogu, bez zmiany plugin src/.

**Protokół (usm-task-protocol / Logical Atomicity, constitution):** jeden task = jeden
behavioral increment; sequencing gate (nie startować T(n+1) przed `[X]` T(n)); checkoff natychmiast;
commit per-faza; po przerwaniu — re-read pliku, sprawdzić odznaczone.

---

## Root causes (wspólne u 7 zgłoszonych ustaleń)

**RC1 — harness hard-coded constructor/handler wiring.** `catalog-runner.ts:236-245`
buduje `BoardRenderer` pozycyjnie hard-coded — `onAddStory` dostaje `undefined` (przycisk
`+ Add story` nie renderuje się — #1, #5), ewentualne callbacki rendererów USM (`onToggle`,
`onAddHierarchy`) są tak same in-harness `undefined`. W przypadku kolejnego komponentu harness
musi ponownie znać konstruktor, jego pozycje i jakie callbacks przekazać — nic w mechanizmie tego
nie chroni.

**RC2 — icon stub to no-op.** `tests/helpers/obsidian-stub.ts:155` — `setIcon` nic nie rysuje.
Każdy przycisk z ikoną (`+ Add story`, `+ Add activity`, chevron release-toggle) renderuje
pusty placehold — `+` i `chevron` niewidoczne (#2, #7). Stub jest pusty nie przez
zmyłkę, ale dlatego, że nigdy nie był kontraktowany: mechanizm nie mówi, co harness ma zrobić
z ikoną, więc placeholder, który daje 0 informacji zostaje.

**RC3 — extractor/comparison dopasowane do CSS-class, nie do komponentu.** Per-entry extractor
(np. `.usm-header-inner` dla top-instance, `.usm-add-btn` dla add-button) wycina fragment,
tk. pill lub sam przycisk — to ten sam fragment jest przekazywany do tabeli porównania
(`classesFromSelector`) i nie pokazuje tego, co użytkownik widzi (#3, #4). Hover
`.usm-header-link:hover .usm-header-inner` (styles.css:386) nigdy nie łapie w preview
(#4). Dla kolejnego komponentu (np. inna komórka, inne state) trzeba będzie ręcznie wydedukować
klasy porównawcze i extractor — a to wiele możliwości błędu, w tym że comparison wybierze wrong
klasy.

**RC4 — fixture nie niosą realnego kontekstu komórki.** `catalog-preview-map.json` zapisuje
sam target element; top-instance fixture nie zapisuje `headerLinks` — pill renderuje się bez
komórki/linku, i hover nie ma szans złapać (#4). Dla komponentu ze stanem (np. rozwijający się panel) brak realnych wartości w fixture = preview zawsze ślepe.

**RC5 — metadata capture nie istnieje.** Skill 004/005 (Step 8) nie zapisuje per-component
Figma parameters — `parameters[]` zostaje pusty → comparison tabela pokazuje `missing-in-figma`
dla 100% komórek (#3 comparison half). Mechanizm nie ma defaultów ani walidacji, więc to zostaje
długotrwale.

**RC6 — mechanizm jest połączony z USM.** `catalog-runner.ts` hard-importuje dwa renderery USM
(`createStoryCard`, `BoardRenderer`) i ma dwa fixture branchy; `catalog-preview-map.json` jest
zależony od hai-curated detalów USM. Dla kolejnego projektu (inny renderer, inny kontrakt, inna
lista fixture-kinds) trzeba forkować mechanizm — nic w mechanizmie tego nie uniemożliwi.

---

## F1 — Adapter registry + generic runner (RC1 + RC6)

- [X] T001 `sync/scripts/catalog-runner.ts` → `sync/scripts/fixture-adapters.ts` (nowy,
      shared) + `sync/scripts/catalog-runner.ts` — od separowania fixture dispatch od renderera.
      Adapterka: `{ kind: 'board' | 'story-entry', render(container, fixture): void }` —
      per-project wiedza zostaje w adapterach (module import, constructor call, inert
      handler defaults — np. `onAddStory: () => {}`, `onAddHierarchy: () => {}`). Runner:
      `adapter = registry[fixture.kind]`; `adapter.render(container, fixture)`; extractor z mapy;
      sanitize; return `PreviewResult`. Weryfikacja: istniejące testy
      (`catalog-preview.test.ts`, add-story-btn integration) przechodzą bez zmian semantic —
      `+ Add story` renderuje się teraz dla board fixtures (nowa asercja). `npx tsc --noEmit`.

- [X] T002 (test) `tests/integration/sync/catalog-other-project.test.ts` — synthetic drugi projekt:
      manifest + preview-map + fixture (≠ USM — inne shapes, no USM imports), pełny pipeline
      (adapter registry → runner → page render → comparison → `index.html`). Dowód, że mechanizm
      nie sprzęga się z USM. Weryfikacja: test przechodzi; mechanizm nie importuje nic z `src/`.

**Checkpoint Phase 1:** `+ Add story` renderuje się w `task-column`/`release`/`release-header`/
`top-instance` bez ręcznych poprawkek; mechanizm podał się na synthetic drugi projekt.

## F2 — Fixture context + comparison derivation (RC3 + RC4)

- [ ] T003 `sync/scripts/catalog-preview-map.json` + `sync/scripts/catalog.ts` — fixture
      contract: fixture niosą pełen realny kontekst komponentu (`headerLinks`, state, labels,
      toggles). Top-instance fixture: `headerLinks: { "activity:fixture activity": "Fixture/Activity.md" }`
      (pill renderuje się jako prawdziwy link); add-button fixture: extractor = whole cell
      (`.usm-header-cell--activity`) — to poziom komponentu jak użytkownik widzi, nie fragment.
      Extractor documentuje się w contracts (catalog-cli.md). Tests: preview zawiera parent cell +
      pill + link; hover class `.usm-header-link` przynależny.

- [ ] T004 `sync/scripts/catalog.ts` (comparison stage) → `classesFromMarkup` — comparison
      classes derivowane z faktycznego rendered markupu (first selector match + all contained
      tag class names), `classesFromSelector(extractor)` zostaje fallback, gdy preview
      unavailable. Test: preview-markup-derived classes → comparison row assert na pill + cell;
      fallback na synthetic second project.

**Checkpoint Phase 2:** top-instance preview pokazuje komórkę z hoveerem (parent + link + pill);
add-button preview pokazuje cell-visible button; comparison table derives classes from markup
dla wszystkich typów fixtures.

## F3 — Honest icons + metadata capture (RC2 + RC5)

- [ ] T005 `tests/helpers/obsidian-stub.ts:155` — `setIcon` renders visible placeholder:
      `<span class="usm-stub-icon" data-icon="<name>">` (+ minimalny SVG glyph jeśli softmax).
      Komentarz honest note (placeholder nie prawdziwa ikona). Update tests
      (`add-story-btn.test.ts`) — assertion na placeholder + data-icon; rerun. `npx tsc --noEmit`.

- [ ] T006 (infrastruktura + dokumentacja) `sync/domain/catalog.ts` + skill Step 8 — repo-side:
      comparison stage propaguje `parameters[]` z metadata (Session-side capture: bridge-driven,
      składowana w metadata JSON przed catalog generate — full specs). Repo-side test: metadata
      z `parameters[]` → comparison rows populated (name, type, defaultValue, delta match).
      Session-side (honesty: session-side, nie repo-side): skill metadata-capture zapisuje Figma parameters per
      component — bez bridge nie do weryfikacji; komponenty bez metadata → honest `missing-in-figma`.

**Checkpoint Phase 3:** glyphy widoczne w add-button / add-story / chevron-release-toggle jako placeholdery; comparison pokazuje Figma parametry gdy metadata jest obecna i honest missing
kiedy nie.

## F4 — Honest markers defaults + docs (RC3 + RC5 defaults)

- [ ] T007 `specs/005-design-system-catalog/contracts/catalog-cli.md` + `docs/catalog.md` +
      `sync/scripts/catalog-preview-map.json` note — dokumentacja contracts: fixture contract
      (kind, module, export, fixture, extractor, context), honest markers default (preview-unavailable
      + reason; unmapped; missing-code-path; missing-in-figma) zamiast per-component heroics; note mapy
      odnosi się do tego contracts. `docs/catalog.md` — §Live preview: inert add-story,
      placeholdery glyph, cell extraction + link context, honest markers; Button → honest
      `preview-unavailable` (Modal runtime, nie do renderu).

- [ ] T008 (verification) — 7 zgłoszonych ustaleń jako checklist:
      #1 `+ Add story` per kolumna release/task-column/release-header/top-instance; #2 chevron
      release-toggle widoczny jako placeholder; #3 top-instance/add-button — cell extraction
      + live preview obecna + comparison purpose-driven; #4 hover dziala (parent + link + pill);
      #5 add-story per kolumna release; #6 Button — honest preview-unavailable (nie wymyślany);
      #7 chevron — release-toggle placeholder + honest unmapped (209:474). Weryfikacja na
      faktycznym page + synthetic drugi projekt (T002).

- [ ] T009 (verification + health) — regenerate `docs/design-system-catalog/index.html`
      (`node sync/scripts/catalog.ts --manifest design-system.map.json --state sync-state.json --out docs/design-system-catalog`)
      — page untracked (nie commit); health-check: `npm run build`, `npx tsc --noEmit`,
      `npm run test:unit`, `npm run test:integration`, `npm run lint`, boundary grep `src/` clean.
      Honest page note: comparison/provenance screenshots degrade gracefully gdy metadata
      puste.

**Checkpoint Phase 4:** page zawiera naprawione 7 ustaleń; mechanizm działa dla synthetic drugi
projekt; docs/quickstart/contracts odpowiadają; suite green; katalog untracked.

---

## Sequencing + phases + commity

- F1: T001 → T002 → commit po T002 (prosty sequencing: T001 → T002 → commit)
- F2: T003 → T004 → commit po T004
- F3: T005 → T006 → commit po T006
- F4: T007 → T008 → T009 → commit po T008; T009 verification only (bez commitu dla page)

## Honest notes (nie-wymyślane)

- Button (Modal runtime, `src/ui/dialogs.ts`) — zostaje `preview-unavailable` z honest reason.
  Nie tworzyć fake button module.
- Chevron 209:474 — unmapped (metadata-only), honest pusty wiersz.
- Placeholder glyphs (`usm-stub-icon`) — oznaczony jako placeholder, nie prawdziwa ikona.
- Parametry Figma: bez metadata bo session-side capture nie zostało uruchomione —
  honest missing-in-figma; repo nie generuje fake values.
- Katalog page — untracked, nie commit; `.cache/` gitignored.

## Otwarte decyzje (user)

- **A** — Comparison classes: derivowane z markupu (T004, preferowane) vs explicit
  `comparisonClasses` w mapie.
- **B** — Extractor semantics: nowy kontrakt (whole-component frame/cell, extractor z mapy) vs
  CSS class per entry.
- **C** — Metadata capture: session-side skill run (T006) — repo-side propagosuje + guard test;
  rzeczywiste bridge capture w skill — potwierdź scope.
- **D** — Honest markers: zostają niezmienne (Button, chevron, icon-as-placeholder) — czy to
  wymaga zewnątrz-handframe extra?
- **E** — Sequencing: F1 (mechanism) POTWIERDZENIA A-D przed implementacją; F4 (docs/verify) jako
  osobny phase po F1-F3; nie mieszcząc symptomu-fixu z mechanizmem.
