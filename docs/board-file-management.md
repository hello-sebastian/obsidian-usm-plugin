# Zarządzanie plikami tablicy (board file management) — raport feature'u (v2.9)

- **Status:** raport pre-spec (analiza). Nie jest specyfikacją — wejście dla fazy spec (`/speckit-specify`).
- **Wersja:** v2.9 (2026-12-12, integracja rundy #8 — pięć przeglądów po v2.8; decyzje właściciela: częściowy raport przy przerwaniu, scalenie `broken-link` z `source-vanished`, gate bez zmian, kolejność przycisków dialogów = Obsidian-native; poprawki edycyjne MINORów rundy #8 — rejestr §11.7). v2.8 (2026-12-11, integracja rundy #7 — pięć przeglądów; **usunięcie Undo decyzją właściciela**; pin D2 regułą „typ w meta rozstrzyga"; pakiet jakości Figma wg UI designera — naniesiony w pliku Figmy, rejestr §11.6 pkt 5). v2.7 (2026-12-11, readability copy-pass §4.1 — edycje UX Writera). v2.6 (2026-12-11, integracja rundy #6 — cztery przeglądy v2.5). v2.5 = 2026-12-10 (runda #6 — decyzje właściciela Q1–Q8). v2.4 = 2026-12-10 (runda #5 — krytyczny przegląd 4-perspektywowy). v2.3 = 2026-12-10 (runda #4 — O-3 i O-4 domknięte), v2.2 = 2026-12-10 (runda #3 — struktura i typy), v2.1 = 2026-12-10 (runda #2 — multi-board), v2 = 2026-12-10 (runda #1), v1 = 2026-12-09.
- **Zmiany v2 względem v1:** zakres = wszystkie tablice w vault (rewizja D7); undo one-shot; i18n wycofane z iteracji; inline-rename tytułu staje się operacją plikową; model błędów = rollback; nowa decyzja D13 (strategie multi-board); folder Story zniknął z D1.
- **Zmiany v2.1:** multi-board dokończony — domyślna strategia (c) jedna kopia; reguła folderu (c) = „już zawierający notatkę, jak brak pierwsza alfabetycznie"; strategia (b) = opcja eksperymentalna (wyraźnie oznaczona); pisownia folderu „Undefined" potwierdzona; O-3 zbadane (`renameFile` aktualizuje linki zgodnie z gate; sloty frontmatteru → test implementacyjny).
- **Zmiany v2.2:** folder **Story przywrócony** (rewizja D9 — `usm-object: story` to poprawna wartość → folder Story); mapa prefixów rozszerzona o **S / `Story - name.md`**; drzewka None/Flat/Subfolders **potwierdzone przez usera** (§3.1); **Flat = bez folderu Undefined** (notatki bez typu leżą płasko); folder **Task** l.poj.; foldery per tablica → konflikt multi-board zostaje, D13 aktualne; UI: brak `usm-object` wyświetlany jako „story" (dług UX — badge/styl w późniejszej iteracji).
- **Zmiany v2.3:** **O-3 domknięte** — dowody: Obsidian traktuje frontmatter-property, którego całą wartością jest jeden link, jako realny link i **aktualizuje go przy rename** (README Frontmatter Markdown Links + obsidian-help, §10); sloty wtyczki to dokładnie ten przypadek (`epic: [[Nazwa]]`) → decyzja: ufamy `fileManager.renameFile`, strażnik = test E2E, fallback slot-rewrite pre-approved (§7.5). **O-4 domknięte** — finalne copy EN całego panelu ustawień, dialogów i notyfikacji: tabela kluczy `en.ts` w §4.1; poprawka ścieżki „Files & links" → „Files and links" (oficjalna z docs).
- **Zmiany v2.4:** krytyczny przegląd czterech perspektyw (architekt, security, UX, QA — niezależni reviewerzy read-only, wyniki w §11). Poprawki BLOCKER/MAJOR naniesione w miejscu: tablice to pliki `.md` z frontmatterem `usm-board: true`, a **nie** `*.board` (§3.1, D7); kaskada tytułu `title → alias → nazwa pliku` (§2); sufiks kolizji z adapterem case-insensitive (D6); schemat journala v2 `{v, action, at, moves[], filled[]}` + reguły no-op / write-ahead / walidacja / partial-undo (D12, §6); rollback w kolejności odwrotnej + re-read gate per move + abort przy zmianie w trakcie partii (D15); seam klasyfikatora typu zamiast `kindOf` + granica właścicielstwa mutacji + odczyt gate fail-closed (§5); default gate **ON** per docs Obsidianu (D5); strażnik E2E uczyniony wykonywalnym (§7.5); poprawki copy (§4.1); nowe ryzyka §7.14–16; pytania produktowe otwarte → §11.
- **Zmiany v2.5:** decyzje właściciela na Q1–Q8 (runda #6). **Q1:** strategia **(b) „copy per board" wchodzi w pełni** — Wariant X: kopia dostaje sufiks = nazwa pliku tablicy (`Auth overhaul (Archive).md`), oryginał trzyma czystą nazwę, każda tablica linkuje do swojej kopii → pełna separacja, zero ambiguicji. **Świadomy override rekomendacji 4/4 reviewerów („nie wysyłać (b)")** — to decyzja właściciela, nie przeoczenie. Amendant D8 (tworzenie kopii + przepięcie linków w body = jedyny wyjątek, w którym wtyczka dotyka treści). Nowa §3.2 (mechanika (b)); D13 rozszerzone; journal śledzi `copies[]`; undo/rollback usuwa kopie (chyba że zmodyfikowane); ostrzeżenie w UI. **Q2:** undo **sesyjne (in-memory, Nie zapisywane na dysk; Model A)** — błąd partii = stop, vault w spójnym stanie częściowym, user wybija „dokończ" (idempotentny resume) lub „Undo"; **BEZ auto-rollbacku** (D15 przepisy). Zamyka sec-L2/L3 i QA-S4c/S4f (brak persystencji journala → brak write-ahead, walidacji load, corruption, sync/prywatności). **Q3:** domyślne None/None potwierdzone. **Q4:** pełna macierz D1×D13×D2 (§7.17). **Q5:** minimum (disabled w trakcie + raport końcowy) potwierdzone. **Q6:** **mobile pominięte całkowicie** — emulacja w harnessie to UI/layout only (ten sam desktop Obsidian i file API), nie daje pokrycia zarządzania plikami. **Q7:** angielskie nazwy folderów (EN-only) + ujawnienie w release notes potwierdzone. **Q8:** mock Figmy rozszerzony o multi-board, dialog kolizji, stany disabled, raport.
- **Zmiany v2.6:** integracja rundy #6 — cztery przeglądy v2.5 (architekt, security, UX, QA; wszystkie NEEDS-FIX) zamknięte w miejscu, bez nowych decyzji produktowych (dwie APPLY istniejących decyzji: komórka (c)+None = no-op z D1; persystencja dropdownów z konwencji AGENTS.md). Poprawki: nazwy API undo kopii na wzorzec repo (`app.fileManager.trashFile` + runtime-check → fallback `app.vault.delete` z jawnym disclosure bezkoszowego kasowania); polityka `mtime` per-copy (`createdAt`, fail-safe = trzymaj w wątpliwości); obwiednia rewrite'u body (wyłącznie dopasowania `parseBoardLinks`, zachowanie raw/alias/kotwic, jawny zakres, `vault.process` + re-weryfikacja linii); kolejność undo (b) (linki → walidacja → kopie) + straż istnienia oryginału (martwy link wykluczony); resume (b) sterowane journalsesyjnym (kopia z journala = reuse, nie kolizja; journal akumuluje partie tej samej akcji); rozstrzygnięta komórka (c)+None; stan przerwania: trwały wskaźnik + notice action-aware i uwarunkowany gate; sesyjność undo skomunikowana w copy; cykl życia kopii (b) udokumentowany (przeżywają restart i zmianę strategii); testy: primitivum mtime w mocku, seam failure-injection, nazwany test rewrite (b); amendant mapowany na klauzule `board-file-format.md` + komentarz `types.ts:4-6`.
- **Zmiany v2.7:** readability pass copy §4.1 (edycje UX Writera, decyzja właściciela): prostszy język bez zmiany znaczenia technicznego — gate "These settings need…", dialog "Duplicate file names", copy.desc (b) rozbity na zdania, undo "Undo … History is kept until you close Obsidian"; Figma używa tych samych stringów; zero decyzji produktowych.
- **Zmiany v2.8:** integracja rundy #7 — pięć przeglądów (UX APPROVE; security, architekt, UI designer, QA NEEDS-FIX; rejestr w §11.6) + **decyzja właściciela: bez Undo** (nadpisuje D4/D12 — zniesione: journal, undo w §6, siedem kluczy §4.1, wiersz Undo w czterech stanach Figmy; odzysk ręczny na bazie raportu końcowego). Resume **bezstanowe**: ponowne wywołanie = re-plan ze stanu vaulta (plik w celu = no-op; kopia (b) pod oczekiwanej ścieżką = reuse; inny plik w celu = kolizja D6 — §6). Środek ostrożności zamiast Undo: **raport końcowy z listą zmian per plik (`z → na`)** (`dialog.report.*`). **D2 spięte regułą właściciela: typ w `usm-object` rozstrzyga, prefiks to opcjonalna ozdobna nawigacyjna** — zdejmij znany prefiks z mapy, nałóż prefiks typu notatki wg presetu (QA MAJOR 3 domknięte). Decyzja B (link na zmodyfikowaną kopię) i notice osierocenia martwe bez Undo. Cztery stringi `dialog.skipped.reason.*` dodane (QA MAJOR 2 domknięte); QA MINOR 4–13 naprawione w miejscu (spójność §4↔klucze, pochodne liczników, determinizm planisty, format sufiksu kwalifikowanego, pisownia folderów, (b)+None, luki mapy testów). Lista kolizji w modalu i trzy brakujące mocki Figma → §9 (odłożone, spójnie z decision właściciela).
- **Zmiany v2.9:** integracja rundy #8 (przeglądy po v2.8: architekt, security, UX, QA, UI designer — rejestr §11.7) + **decyzje właściciela:** (1) **przerwana partia emituje częściowy raport** `dialog.report.*` (lista zmian tej partii per plik) — inwariant §1 przeredagowany na raport per-run; (2) **`broken-link` zscalony z `source-vanished`** — zostają trzy powody skipów, licznik liczy pliki; (3) **gate bez zmian logiki** — fail-closed przy braku klucza `alwaysUpdateLinks` zostaje (fałszywe ostrzeżenie na świeżym vault zaakceptowane); (4) **kolejność przycisków dialogów = Obsidian-native** — [Cancel] [CTA po prawej]; zweryfikowane w `obsidian.asar` 1.14.5 (`addCancelButton()` → `addButton(setCta…)`); repoński `ConfirmModal` (akcja first, Cancel last) nie jest wzorcem tych dialogów. Poprawki edycyjne MINORów rundy #8 w miejscu: model celu preflight/resume vs mid-execution (§6), re-check celu per move — TOCTOU (§5), wskaźnik przerwania = stan sesyjny in-memory (§4/§5), `settings.interrupted.desc` wariant gate przez reuse `notice.operation.interrupted.gate` (UX MINOR-5), `dialog.skipped.*` w inwentarzu mocka (UX MINOR-7), fixture'y E2E — realne luki `S4.md` (§7.5), cytaty źródłowe (`board-view.ts`, `constitution.md`), wiszące odesłania E1/E4 → D6/D2, ślad `linkRewrites[]` (§7.8), domknięcie pkt 15 (§7.17), strzałka v2.8 do Q2 (§9), stan 3 = placeholder (Figma), ukryte węzły Undo → zbiorcze sprzątanie (§11.7); guidelines zsynchronizowane (`board-file-ui-guidelines.md`).
- **Źródła:** rejestr decyzji (rozmowa + formularze), design Figma `J3R2VCQfxw6crtOqMm76yY` node `356:1690`, stan kodu (odnoszenia `plik:linia`), przeglądy rundy #5 (§11) i rundy #6 (§11.5), przeglądy rundy #7 (§11.6).

## 1. Cel

Feature porządkuje pliki notatek powiązanych z tablicami w vault:

- **struktura** — usadowienie plików względem folderów tablic (None / Flat / subfoldery typów),
- **naming** — nazwy plików z prefiksem typu (None / litera / pełny).

Inwarianty:

- integralność vaulta — wszystkie linki między notatkami dalej działają po operacji;
- odzyskiwalność (**v2.8: brak Undo**) — wtyczka nigdy nie kasuje ani nie cofa plików; raport końcowy wymienia wszystkie zmiany per plik (`z → na`, §4.1 `dialog.report.*`) — audyt i ręczny odzysk; operacja jest idempotentna i można ją bezpiecznie ponowić po przerwaniu (§6);
- **v2.9 (decyzja właściciela, runda #8): raport jest per-run** — każda partia (run) ma własny raport zmian; **przerwana partia emituje częściowy `dialog.report.*` z listą zmian tej partii per plik** (nie tylko udane runy), więc lista zmian nie ginie wraz z przerwaniem (§6, §4.1);
- widoczność na tablicy nie zależy od folderu — notatki wykrywane są po wikilinkach w body tablic.

## 2. Stan obecnego kodu (punkty odniesienia)

- Tablica = plik `.md` z frontmatterem `usm-board` (`readBoardConfig`, `src/obsidian/board-parser.ts:66-91`); rozszerzenia `.board` nie ma w repo (korekta v2.4, QA-B1).
- Typy notatek: `usm-object: release|activity|task|epic` → typy hierarchiczne; w przeciwnym razie story (`kindOf`, `board-parser.ts:130-144`).
- Wykrywanie notatek: wikilinki w body tablicy (`parseBoardLinks`, `src/domain/board-file.ts:86-113`) + rezolucja ścieżek przez `metadataCache`.
- Tworzenie: wyłącznie w folderze tablicy (`createNote`, `src/obsidian/board-file-writer.ts:74-85`); unikalność przez retry ` 2` (`createUniqueNote`, `src/obsidian/board-view.ts:1139-1149`); skan tylko rodzeństwa (`folderNoteNames`, `board-view.ts:1881-1907`).
- Rename tytułu: tylko frontmatter (`renameTitle`, `board-file-writer.ts:94-129`); inline-edit `board-view.ts:1155-1182`, menu rename `:1495-1537`.
- Kaskady tytułu: story → title → alias → nazwa pliku; hierarchie: title → **alias** → nazwa pliku (`src/domain/templates.ts:49-89`; korekta v2.4, QA-S14 — v2.3 pomijało alias w hierarchiach).
- Persystencja: jeden blob `data.json` (`src/obsidian/main.ts:41-51`); inwariant „plugin owns no persistent data" (`src/domain/types.ts:6`). **v2.6: presety dropdownów (§5, D12) dodadają trwały stan → amendant komentarza `types.ts:4-6` na liście §7.8.**
- i18n: słownik EN-only `src/ui/en.ts`, `t()` bez locale (konwencja R-09); brak `fileManager.renameFile` i `alwaysUpdateLinks` w repo.

## 3. Rejestr decyzji (v2.5; v2.6 — domknięcia przeglądów rundy #6)

| # | Temat | Decyzja |
|---|---|---|
| D1 | Struktura | Presety: `None` (zero ruszanych plików), `Flat` (wszystkie notatki bezpośrednio w folderze tablicy, **bez podfolderów typów ani Undefined**), `Type subfolders` (jeden poziom: po jednym folderze na typ + Undefined). Foldery **per tablica** (w folderze każdej tablicy), płasko (rodzeństwo), przypisanie 1:1 po `usm-object`: **Story, Epic, Task, Activity, Release, Undefined**. Task — l.poj. Potwierdzone drzewka: §3.1. |
| D2 | Naming | Presety: `None` (**domyślne**), `letter prefix`, `full prefix`; separator ` - `. Mapa liter: **Epic→E, Task→T, Activity→A, Release→R, Story→S** (np. `E - name.md`); pełny: `Epic - name.md` … `Story - name.md`. Undefined — bez prefiksu. Zmiana presetu letter→full = podmiana znanego prefiksu (`E - X` → `Epic - X`); tytuł zawierający ` - ` bez zgodnego z mapą prefiksu nie jest zdejmowany; strip→kolizja przechodzi preflight D6 (v2.4, QA-S12). **v2.8 (reguła właściciela + QA MAJOR 3): typ w `usm-object` rozstrzyga; prefiks to opcjonalna ozdobna nawigacyjna.** Algorytm: (1) typ notatki z `classifyKind`; (2) Undefined (brak poprawnego typu) → nazwa nietknięta, bez prefiksu; (3) znany typ → zdejmij z początku nazwy **dowolny** znany prefiks z mapy (forma literowa lub pełna, separator ` - `), niezależnie od tego, której typu „brzmi", potem nałóż prefiks typu notatki w formie wybranego presetu. Przykład: story `E - X.md` + preset full → `Story - X.md`; + letter → `S - X.md`. Komórka testowa: §7 pkt 9. |
| D3 | Akcje | Dwa niezależne przyciski: struktura i naming. Brak akcji łączonej. |
| D4 | Undo | **ODWOŁANA (v2.8, decyzja właściciela — runda #7): brak Undo.** Funkcja nigdy nie kasuje ani nie cofa plików; odzysk ręczny na bazie raportu końcowego z listą zmian per plik (`z → na`, §4.1 `dialog.report.*`) i bezstanowego resume (D15, §6). Historia: v2–v2.7 definiowały one-shot Undo sesyjny (journal in-memory) — zdjęte, by zminimalizować mechanikę iteracji 1 (organizator + kolizje + raport + gate + resume, najpierw zweryfikowane na systemie plików). Mock `356:1690` nadal pokazuje wiersz Undo (read-only wizja pełnego feature'u); artefakty build nie mają go w v2.8. |
| D5 | Gating | Gate = `app.vault.config.alwaysUpdateLinks` (**default ON** wg brzmienia obsidian.md/help: „Turn this off to be prompted instead" — korekta v2.4; v2.3 pomyłkowo „default OFF"; logika gatingu bez zmian). Odczyt: jawny cast + sprawdzenie istnienia klucza w runtime, **fail-closed** (brak klucza/`vault.config` = OFF; `vault.config` nie jest w publicznym API `obsidian.d.ts` — arch-S5). Wyłączony: ostrzeżenie + **wszystkie kontrolki disabled**; włączony: kontrolki włączone, bez ostrzeżenia. Re-read gate na starcie każdej akcji **i per move**; zmiana w trakcie partii = **abort + stop** (vault w spójnym stanie częściowym; user decyduje „dokończ" — re-run, D15 Model A, **brak auto-rollbacku**, v2.5). Re-render przy zmianie ustawienia (G4) — trigger do nazwania w spec (QA-S6). **v2.6 (UX-MAJOR-1/arch-m4): przerwanie partii przy gate OFF nie może odsyłać do zablokowanego Finish — notice przerwania jest uwarunkowany gate (najpierw prosi o ponowne włączenie „Automatically update internal links", dopiero potem Finish), a reguła §4 „kontrolki wracają do dostępu" obowiązuje tylko przy gate włączonym.** |
| D6 | Kolizje | Preflight przed pierwszym zapisem; wykrywa kolizje **również wewnątrz partii**; porównania case-insensitive; **v2.4 (sec-S2/QA-B2):** `computeDuplicateTitle` jest case-sensitive (`src/domain/duplicate.ts:21,36`) — organizer potrzebuje adaptera ci: taken-set foldowany do lowercase, zwracany kandydat zachowuje pisownię oryginału (na ci-FS `name 2` ≠ `Name 2` w zbiorze); jeden modal we wzorcu `ConfirmModal` (`src/ui/dialogs.ts:35-100`) tylko gdy kolizje wykryte: „Continue" = auto-sufiks ` 2`, „Cancel" = zero zmian; modal pokazuje liczbę i listę kolidujących plików (v2.4, UX-L2). **v2.9 (decyzja właściciela, runda #8): kolejność przycisków = Obsidian-native — [Cancel] [Continue (CTA)], czyli anuluj po lewej, primary po prawej; dowód w `obsidian.asar` 1.14.5: rdzeń buduje modale jako `addCancelButton()` → `addButton(…setCta()…)` (np. modale ustawień/konta/merge), CTA dostaje `setInitialFocus()`; repoński `ConfirmModal` (akcja first, Cancel last) NIE jest wzorcem tych dialogów — mock `394:2318` jest zgodny.** |
| D7 | Zakres | **Wszystkie tablice w vault** (rewizja v1: nie aktywna tablica). Pliki tablic wykluczone **po fladze `usm-board: true`, nie po rozszerzeniu** (korekta v2.4, QA-B1: tablice to `.md`); kotwica folderu = folder każdej tablicy; aktualizacja linków = cały vault (Obsidian, przez gate). Zero tablic w vault → kontrolki disabled + podpowiedź. |
| D8 | Zmiany treści | Wyłącznie: (1) odniesienia linków w body — **przepisuje wyłącznie Obsidian** (`renameFile`, gate ON; wtyczka nigdy nie przepisuje body — korekta v2.4, sec-S1); **wyjątek v2.5 (Q1, strategia b):** przy kopiowaniu per tablica wtyczka przepisuje link w body tablicy na jej kopię (§3.2) — jedyny celowy dotyk treści poza wypełnianiem slotów; (2) wypełnienie slotu `title`/`story` gdy braku **zarówno tytułu, jak i aliasu** (kaskada §2). **v2.8: brak Undo** — zmiany treści są forward-only; nie ma inwersji ani journala. Semantyka forward wypełniania (który slot per typ, jaka wartość, relacja do D14) → zadanie fazy spec (§9; reszta QA MAJOR 1 — straży undo już nie ma, bo nie ma undo). |
| D9 | Typy notatek (rewizja v2.2) | **`usm-object: story` to poprawny typ** → folder **Story** (cofa v2-owe usunięcie folderu Story). Pliki bez poprawnego `usm-object` (brak wartości, literówka np. `epis`, **nawet ze slotem `story`/`title`**) → folder **Undefined** = kolejka przeglądu (pliki do przeglądnięcia / poprawienia / dopisania `usm-object`). Bez prefiksu; nazwa folderu nie jest lokalizowana. **Wyjątek: w trybie Flat nie ma folderu Undefined** — nieotypowane leżą płasko (D1, §3.1). UI: notatki bez `usm-object` są wyświetlane obecnie jako „story" (obecne zachowanie) — **dług UX**: w późniejszej iteracji badge/styl wizualny (jak missing note) odróżnia je i wskazuje problem. |
| D10 | Nowe pliki | Tworzone z tablicy → konfiguracja wtyczki; poza tablicą → ustawienia Obsidian bez zmian. |
| D11 | i18n | **Wycofane z tej iteracji**: EN-only przez istniejące `t()`. Przyszłość: zestaw słników podlegający ustawieniom lokalizacyjnym Obsidianu. Copy-pass obejmuje tylko EN. |
| D12 | Journal | **ODWOŁANY (v2.8, decyzja właściciela): brak journala** — Undo zdjęte (D4), resume bezstanowe (§6): brak persystencji, brak write-ahead, brak walidacji przy loadcie — nie ma czego zapisywać (sec-L2/L3, QA-S4c/S4f zamknięte mocniej: brak stanu ≠ stan zżółkły). **Klauzula przeżywająca (v2.6, sec-m1): presety dropdownów persystują wzorcem `settings.ts` (saveData) z walidacją wczytanej wartości do defaulta** — zmienia komentarz `types.ts:4-6` („the only persisted state is the debugMode setting") → amendant na liście §7.8. Historia (v2.4–v2.7): one-shot sesyjny journal `{action, at, moves[], filled[], copies[], linkRewrites[]}` — martwy razem z Undo. |
| D13 | Multi-board | Notatki linkowane z 2+ tabli o różnych folderach: **dropdown w ustawieniach** z trzema strategiami. **Domyślna: (c)** jedna kopia w folderze wybranej tablicy (linki wszystkich tabli zachowane; jedno źródło prawdy). Reguła wyboru folderu dla (c): **folder już zawierający notatkę; jak brak — pierwsza tablica alfabetycznie** (klucz = nazwa pliku tablicy, case-insensitive; tie-break ścieżką — v2.4, UX-Q2/QA-S10). (a) zostaw na miejscu. **(b) kopiuj do każdej tablicy — WCHODZI W PEŁNI (v2.5, Q1, Wariant X; świadomy override rekomendacji 4/4 „nie wysyłać")**: oryginał zostaje w folderze pierwszej tablicy (czysta nazwa), każda kolejna tablica dostaje własną kopię z sufiksem = nazwa pliku jej tablicy (`Auth overhaul (Archive).md`), a link w body tej tablicy jest przepisywany na kopię (§3.2, amendant D8). Wrodzona wada (dryf kopii) akceptowana + **ostrzeżenie w UI** (§4.1). |
| D14 | Inline-rename | Edycja tytułu (inline i menu) staje się operacją plikową: **pełna konfiguracja** (folder docelowy + prefix), kolizja = auto-sufiks ` 2` jak przy tworzeniu, **przy gate OFF wyłącznie frontmatter only + hint**. Poza zakresem organizatora (v2.8: brak journala; edycje usera nigdy nie są cofane). **v2.4:** pusta wartość = no-op na **obu** entry pointach (ścieżka inline `board-view.ts:1174-1180` nie ma dziś guardu, menu `:1523-1525` ma — QA-S11); auto-sufiks gdy nazwa pliku ≠ wpisany tytuł = notice (`notice.inline-rename.suffix`); gate ON = symetryczny notice potwierdzający rename pliku (UX-L1: dziś cisza). |
| D15 | Błędy partii | **Model A (v2.5, Q2): stop + wybór usera, BEZ auto-rollbacku.** Pierwszy błąd (także zmiana gate w trakcie partii, D5) → **przerywamy; vault zostaje w spójnym stanie częściowym** (Obsidian synchronizuje linki na dotąd wykonanych move'ach, gate ON). **v2.8: resume bezstanowy** — brak journala; user wybija **„Dokończ" = ponowne wywołanie akcji**: planista przelicza plan ze stanu vaulta — plik już w folderze docelowym / przemianowany = no-op; kopia (b) pod oczekiwaną ścieżką (§3.2 krok 2: sufiks = nazwa tablicy) = reuse/no-op; każdy inny plik pod ścieżką celu = kolizja D6 (dialog). Opcji „Undo" nie ma (D4 odwołana). **Auto-rollback z v2.4 odwołany**; siatka „rollback padł" już niepotrzebna. Komunikat przerwania + trwały wskaźnik (§4.1); kontrolki wracają do dostępu tylko przy gate włączonym (D5). **Historia v2.6 (sec-M5/QA-M1/arch-M1/UX-MAJOR-3):** idempotentność (b) była sterowana journalsesyjnym (`copies[]`, akumulacja wpisów) — journal zniknął (D12), a ta sama semantyka wynika ze stanu: oczekiwana ścieżka kopii jest deterministyczna (sufiks = nazwa tablicy), więc re-run znajduje własne kopie i nie tworzy ich ponownie; przepis linku idempotentny (cel już = kopia → no-op). |

### 3.1. Drzewka struktury — potwierdzone przez usera (v2.2; rozszerzenie poprawione v2.4)

Przykład: tablica w `Projects/Sprint-12/`. Plik tablicy (`.md` z frontmatterem `usm-board: true` — **nie** `*.board`; korekta v2.4, QA-B1/arch-S4) nigdy nie jest ruszany (D7).

**None** — bez zmian (żaden plik nie jest ruszany, nawet te wcześniej w podfolderach typów):

```
Projects/Sprint-12/
├── Sprint-12.md
├── Auth overhaul.md      (epic)
├── Fix login bug.md      (task)
├── Daily standup.md      (activity)
├── v1.2.md               (release)
├── User profile.md       (story)
└── Old note.md           (brak usm-object)
```

**Flat** — wszystkie notatki bezpośrednio w folderze tablicy; **bez podfolderów typów i bez Undefined** (nieotypowane też płasko):

```
Projects/Sprint-12/
├── Sprint-12.md
├── Auth overhaul.md
├── Fix login bug.md
├── Daily standup.md
├── v1.2.md
├── User profile.md
└── Old note.md
```

**Type subfolders** — jeden poziom podfolderów, po jednym na typ + Undefined (kolejka przeglądu):

```
Projects/Sprint-12/
├── Sprint-12.md
├── Epic/
│   └── Auth overhaul.md
├── Task/
│   └── Fix login bug.md
├── Activity/
│   └── Daily standup.md
├── Release/
│   └── v1.2.md
├── Story/
│   └── User profile.md
└── Undefined/
    └── Old note.md       ← dopisz/popraw usm-object
```

Naming (D2) dokłada prefiks do nazw plików, nie zmienia folderów; przy letter prefix: `Epic/E - Auth overhaul.md`, `Task/T - Fix login bug.md`, `Story/S - User profile.md` … Undefined bez prefiksu. Błędna wartość `usm-object` (np. `epis`) → Undefined, tak jak brak (D9). Pustych folderów typów **nie kasujemy** po move (mogą trzymać pliki poza zakresem D8 — v2.4, QA-rec-9; v2.8: brak Undo).

### 3.2. Mechanika strategii (b) — „copy per board" (Wariant X, v2.5)

Kiedy: notatka linkowana z **2+ tabli o różnych folderach** (D13). Cel: każda z tych tabli ma **własną kopię** w swoim folderze, a oryginał zachowuje czystą nazwę. To jedyna strategia, w której wtyczka celowo dotyka treści tablic (amendant D8).

**Kroki (dla każdej wspólnej notatki):**

1. **Właściciel oryginału** — wśród tabli **linkujących do notatki** (zbiór multi-board), nie wśród wszystkich tabli w vault (v2.6, arch-m3): tablica, w której folderze notatka już leży; jak żadna, to **pierwsza tablica alfabetycznie** (ta sama reguła co strategia (c), D13; klucz = nazwa pliku tablicy, ci, tie-break ścieżką). Oryginał **trzyma czystą nazwę** i ląduje w folderze właściciela (struktura D1 ew. go tam przenosi; przy D1 = None zostaje, gdzie jest).
2. **Kopie dla pozostałych tablic** — każda nie-właściciel dostaje kopię w swoim folderze (po zastosowaniu struktury D1), z **sufiksem = nazwa pliku (basename) jej tablicy** w nawiasie: tablica `Archive.md` → `Auth overhaul (Archive).md`. Sufiks przechodzi ten sam `sanitizeFileName` + adapter kolizji ci (D6) co zwykłe nazwy; dalsza kolizja → sufiks liczbowy (`… (Archive 2).md`). **v2.6: dwie tablice o identycznym basename w zbiorze → sufiks kwalifikowany nazwą folderu-rodzica tablicy (po `sanitizeFileName`); dalsza kolizja = adapter D6 (QA-N1 rozstrzygnięty, test komórki nieodłożony). v2.8 format (QA MINOR 6): kwalifikator = `nazwa folderu-rodzica - nazwa pliku tablicy` (separator ` - `): tablice `Projects/Archive.md` i `Sprint/Archive.md` → `Auth overhaul (Projects - Archive).md` i `Auth overhaul (Sprint - Archive).md`; jeśli kwalifikatory też by się zbiegły (identyczne nazwy folderów-rodziców w różnych ścieżkach) → adapter D6 (sufiks liczbowy).**
3. **Przepięcie linku (amendant D8, jedyny dotyk treści) — obwiednia v2.6 (sec-M3/arch-M2):** rewrite wyłącznie na **dopasowaniach `parseBoardLinks`** (linie = opcjonalny marker listy + sam wikilink, `board-file.ts:18,86-113`) — wzmianki inline w liniach nielinkowych **nie są przepisywane** (celują w oryginał; zakres jawny w spec/copy, spójny z detekcją). Podmiana dotyczy **samej części target**: istniejący alias i kotwice `#heading`/`#^block` są **zachowane** (alias dokładany tylko gdy go nie ma), marker listy i surowe bajty linii zachowane (`BoardLink.raw`, `board-file.ts:38-39`); **wszystkie wystąpienia** (duplikaty to osobne entry, `types.ts:99-102`). Zapis przez `vault.process` + **re-weryfikacja linii przed mutacją** (wzorce `board-file-writer.ts:99`, `types.ts:116-121`). **Forward-only (v2.8: brak journala/Undo)** — przepisu nie cofa się. **Linki właściciela i linki w innych notatkach są nietknięte.**
4. **Wtyczka nie kasuje plików (v2.8).** Kopie to realne pliki, które przeżywają restart aplikacji i zmianę strategii; jedyną ścieżką ich usunięcia jest ręczna (user / kosz Obsidianu). Brak journala i Undo (D4/D12 odwołane) — decyzja B (link na zmodyfikowaną kopię) i notice osierocenia / „retained copy" straciły wyzwalacz i są martwe.

**Edge cases (dopracowanie w spec):**
- 2+ tablice **w tym samym folderze** → to nie multi-board (jeden folder); obsługuje zwykła struktura D1, (b) nie działa.
- Dwie tablice o **identycznym basename** → rozstrzygnięte v2.6 + format v2.8 (krok 2: kwalifikator `folder - tablica` z przykładem); test tej komórki nie jest odłożony (QA-N1).
- **Resume po przerwanej partii (v2.8: bezstanowe):** re-run wylicza tę samą oczekiwaną ścieżkę kopii (sufiks = nazwa tablicy) — plik pod tą ścieżką = **reuse/no-op** (nie kolizja; przepis linku też no-op, jeśli cel już = kopia — krok 3); każdy inny plik pod ścieżką celu = kolizja D6 (sufiks + raport).
- **Cykl życia kopii (v2.6, UX-MAJOR-4):** kopie to realne pliki, które **przeżywają restart aplikacji**; późniejsza zmiana strategii z (b) na (a)/(c) **ich nie sprząta** (nie są konsolidowane — to już osobne pliki); brak ścieżki cleanup w tej iteracji — ujawnione w ostrzeżeniu UI (§4.1) i §8.
- Interakcja ze strukturą D1 i naming D2 → macierz §7.17.

## 4. UX — panel ustawień

Design Figma node `356:1690` pokrywa dwie grupy + Undo; v2 dodaje trzeci dropdown (D13) i wymagane stany. **v2.8: w artefaktach build wiersz Undo zdjęty** (D4 odwołana) — mock `356:1690` zostaje nietknięty jako read-only wizja pełnego feature'u:

- **Files structure**: select + przycisk + ostrzeżenie (gate OFF);
- **Files naming**: select + przycisk + ostrzeżenie (gate OFF);
- **Multi-board notes** (D13): select (zostaw na miejscu / jedna kopia / kopiuj per tablica); przy **(b)** ostrzeżenie o dryfie kopii i sufiksie nazwy (§3.2, copy §4.1);
- ~~**Undo last**~~ — **v2.8: kontrolka zdjęta** (D4 odwołana); w czterech stanach build (frames `391:973`/`392:1277`/`392:1602`/`392:1906`) wiersz Undo **ukryty (hide-not-delete** — węzły pozostają; zbiorcze usunięcie odłożone do najbliższej sesji porządkowej, decyzja właściciela — §11.7);
- ostrzeżenie warunkowe (gate OFF) z guidance notacją strzałek: Settings → Files and links → Automatically update internal links (oficjalna ścieżka z obsidian-help; mock pisał „Files & links");
- raport po operacji: przeniesione / przemianowane / pominięte (z powodami) / copy (**tylko strategia b** — v2.8, QA MINOR 4: (c) to move, nie generuje licznika copy); kanoniczny przykład notice = `notice.report.structure.copy` (§4.1);
- **Stan przerwania (v2.5→v2.6, D15 Model A; v2.8 bez Undo):** po błędzie partii notice jest **action-aware** (imię akcji: „Reorganize files interrupted — N files changed; run it again to finish" — **v2.8: bez odniesienia do Undo**, D4 odwołana); przy gate OFF notice **uwarunkowany gate** (najpierw prosi o ponowne włączenie gate, D5); **trwały wskaźnik** stanu przerwania = **opis sekcji `settings.interrupted.desc`** („Interrupted — {done} files changed during "{action}". Run it again to finish.") aż do rozstrzygnięcia — **v2.8: przeniesiony z wiersza Undo (którego już nie ma) na poziom sekcji**; **v2.9: wskaźnik jest stanem sesyjnym (in-memory)** — znika po restarcie Obsidianu (brak persystencji, D12); przy gate OFF pokazuje treść `notice.operation.interrupted.gate` (reuse, nie nowy klucz — UX MINOR-5 rundy #8); ponowne kliknięcie akcji = bezstanowy resume (D15, §6); kontrolki wracają do dostępu **tylko przy gate włączonym**;
- **Widok tablicy (v2.2):** notatki bez `usm-object` wyświetlane są obecnie jako „story" — dług UX (badge/styl wizualny jak missing note w późniejszej iteracji, D9); folder Undefined (tylko tryb Subfolders) = kolejka przeglądu plików do dopisania `usm-object`.

Poprawki copy względem mocka (copy-pass EN, D11): zdanie zerwane „…Board i selected preset"; „None – files management if off"; „Menage" → „Manage"; „single letter" dla pełnego prefixu; zdublowane ostrzeżenie z „This File structure require…" w grupie naming; **„Always update inside links" nie istnieje** — właściwa etykieta „Automatically update internal links"; gramatyka „require" → „requires"; czerwień ostrzeżenia (ocena UX writera).

Elementy **do dodania w mocku (Q8; build jednorazowy po spięciu copy v2.6 — decyzja właściciela):** trzeci dropdown multi-board z ostrzeżeniem (b) including owner wording i lifecycle kopii (D13), dialog kolizji (D6), stany disabled (D5), raport po operacji, stan przerwania z trwałym wskaźnikiem i notice uwarunkowanym gate (D15 Model A); **v2.9 (UX MINOR-7): modal `dialog.skipped.*` (lista pominiętych + powody) — w inwentarzu; budowa odłożona razem z listą kolizji (§9).** **v2.8: „opis undo cross-board + zakres sesyjny" wypada** (D4 odwołana — brak Undo w artefaktach); **trzy brakujące mocki odłożone do §9** (stan przerwania z wskaźnikiem sekcji, stan no-boards, finalny raport per plik — decyzja właściciela, spójnie z odłożeniem listy kolizji). Wcześniejszy status „draft" (UX-Q6) zamknięty; mock node `356:1690` dziś pokrywa tylko dwie grupy + Undo (mock read-only, nietknięty).

### 4.1. Finalne copy EN — domknięcie O-4 (v2.3); poprawki v2.4; readability pass v2.7; v2.8 (bez Undo + `dialog.report.*` + `dialog.skipped.reason.*`)

Konwencje: klucze płaskiego rekordu `en.ts` (dotted semantic IDs, konwencja istniejących `settings.debug-mode`, `dialog.delete.title`); `t()` fallbackuje na klucz. Stringi są **czystym tekstem** (`Setting.setDesc` nie renderuje markdownu) → literalne etykiety UI w cudzysłowach, nawigacja strzałkami, sentence case wszędzie (AGENTS.md). Placeholdery podstawia wywołujący kod (słownik bez interpolacji; konwencja `{moved}` itd. — ujednolicona v2.4, UX-S6); **v2.9 — pełna lista placeholderów:** `{moved}`, `{renamed}`, `{copied}`, `{skipped}`, `{count}`, `{done}`, `{action}`, `{name}`, `{from}`, `{to}`. Opcje dropdownu: `DropdownComponent` zna tylko value→label, opisy opcji = tekst pomocniczy pod selectem odświeżany przy zmianie wyboru (uwaga implem.).

**Nagłówek sekcji i gate (D5, D7):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `settings.board-files` | `Board files` | nagłówek sekcji (`Setting.setHeading()`) |
| `settings.board-files.desc` | `Manage the note files behind your boards: folders, name prefixes, notes on multiple boards.` | opis sekcji; obejmuje wszystkie trzy grupy (v2.4, UX-S5); **v2.8: usunięto „, and undo"** (D4 odwołana — QA MINOR: §4↔klucze spójne) |
| `settings.gate.warning` | `These settings need Obsidian to update links automatically. Turn on "Automatically update internal links" in Settings → Files and links.` | tylko przy gate OFF; **raz**, na poziomie sekcji (mock dublował w obu grupach — błąd); czerwień = klasa CSS (uwaga implem., nie copy); poprawia „Always update inside links" (faktyczna etykieta z obsidian-help) i gramatykę „require" |
| `settings.no-boards` | `No boards found in this vault. Board file management works on the notes your boards link to.` | stany disabled z D7 (zero tablic); first-run: no-boards pierwszy, gate pod nim (v2.4, UX-Q8/L8) |

**Grupa: struktura (D1, D3):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `settings.structure` | `File structure` | nazwa grupy (mock: „Files structure" — gramatyka) |
| `settings.structure.desc` | `Where note files live inside each board's folder.` | opis grupy |
| `settings.structure.option.none` | `None` | opcja (preset `none`); **domyślny preset struktury = None** (v2.4, UX-Q1: symetria z naming, zero niespodzianek przy pierwszym kliknięciu) |
| `settings.structure.option.none.desc` | `Leave files where they are.` | helper (mock: „None – files management if off" — zdanie zerwane) |
| `settings.structure.option.flat` | `Flat` | opcja (preset `flat`) |
| `settings.structure.option.flat.desc` | `Put all notes directly in the board's folder.` | helper; bez wzmianki o Undefined (D9 — Flat go nie ma) |
| `settings.structure.option.types` | `By note type` | opcja (preset `subfolders`; etykieta przyjaźniejsza niż „Type subfolders") |
| `settings.structure.option.types.desc` | `One folder per type: Story, Epic, Task, Activity, Release, and Undefined.` | helper; kolejność jak w D1/§3.1 |
| `settings.structure.apply` | `Reorganize files` | przycisk akcji (D3 — niezależny od naming) |

**Grupa: naming (D2, D3):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `settings.naming` | `File names` | nazwa grupy |
| `settings.naming.desc` | `Add a note-type prefix to file names. Notes without a known type keep their name.` | opis; zapowiada zachowanie nazwy dla Undefined (D2/D9); „known type" = poprawny `usm-object` (D9) |
| `settings.naming.option.none` | `None` | opcja (domyślna) |
| `settings.naming.option.none.desc` | `Leave file names unchanged.` | helper |
| `settings.naming.option.letter` | `Letter prefix` | opcja |
| `settings.naming.option.letter.desc` | `Use a single letter, e.g. "E - Auth overhaul".` | helper; separator ` - ` widoczny w przykładzie |
| `settings.naming.option.full` | `Full prefix` | opcja |
| `settings.naming.option.full.desc` | `Use the full type name, e.g. "Epic - Auth overhaul".` | helper; naprawia mockowe „single letter" przy pełnym prefiksie — oba przykłady obok siebie rozróżniają tryby |
| `settings.naming.apply` | `Apply prefixes` | przycisk akcji (D3) |

**Grupa: multi-board (D13, O-5):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `settings.multiboard` | `Notes on multiple boards` | nazwa grupy |
| `settings.multiboard.desc` | `What to do when a note is linked from boards in different folders.` | opis |
| `settings.multiboard.option.single` | `Keep one copy` | opcja — **domyślna** (O-5); pierwsza na liście |
| `settings.multiboard.option.single.desc` | `Move the file to the folder of the board that already has it, or the first board alphabetically. Only works when File structure is set to something other than None. Links from all boards keep working.` | helper; treść reguły folderu z D13/(c); **v2.6: podpowiedź, że konsolidacja wymaga struktury ≠ None (arch-M3; (c)+None = no-op, §7.17)** |
| `settings.multiboard.option.inplace` | `Leave in place` | opcja (a) |
| `settings.multiboard.option.inplace.desc` | `Don't move files shared between boards.` | helper |
| `settings.multiboard.option.copy` | `Copy to each board (experimental)` | opcja (b) — **wchodzi w pełni v2.5 (Q1, Wariant X)**; „eksperymentalna" zostaje jako oznaczenie ryzyka dryfu (D13) |
| `settings.multiboard.option.copy.desc` | `The first board keeps the original file. Each other board gets its own copy, named after that board (e.g. "Auth overhaul (Archive)"). Edits to one copy don't change the others. Copies stay until you delete them — changing this setting doesn't remove them.` | helper v2.6: **owner wording (UX-MINOR-1)** — pierwsza tablica trzyma oryginał (Wariant X, §3.2), edycje nie propagują się (dryf), kopie przeżywają restart i zmianę strategii (UX-MAJOR-4) |
| `settings.multiboard.option.copy.rewrite.desc` | `Every other board's links are updated to point at its copy. Links in other notes, or inside sentences, still point at the original.` | **v2.8 (QA MINOR 5): jawny klucz ostrzeżenia o zakresie rewrite'u (b)** — druga linia helpera (b); spina §3.2 krok 3 (wyłącznie dopasowania `parseBoardLinks`) z copy; string wypracowany w rundzie #7 (security follow-up) |

**Stan przerwania i notyfikacje (D15 Model A; v2.8: bez Undo — grupa „Undo (D4)" zdjęta, klucze `settings.undo*`/`notice.undo*` martwe):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `settings.interrupted.desc` | `Interrupted — {done} files changed during "{action}". Run it again to finish.` | **v2.8 (po nadpisaniu UX-MAJOR-2 v2.6):** trwały wskaźnik stanu przerwania — **na poziomie sekcji** (był w wierszu Undo, którego już nie ma); znika po rozstrzygnięciu (udany re-run); `{action}` = imię akcji (action-aware) |
| `notice.operation.interrupted` | `{action} interrupted — {done} files changed before it stopped. Run it again to finish.` | v2.5 (D15 Model A); v2.6: action-aware; **v2.8: usunięto odniesienie do „Undo last action"** (D4 odwołana — nie ma czym cofnąć, jest czym dokończyć) |
| `notice.operation.interrupted.gate` | `Turn "Automatically update internal links" back on in Settings → Files and links to finish the interrupted action.` | **v2.6 (UX-MAJOR-1/arch-m4/D5):** wariant gdy gate wyłączono w trakcie partii — Finish jest disabled, dopóki gate nie wróci; **v2.8: „or undo" zdjęte** |

**Dialog kolizji (D6) i raport po operacji** (v2.9: kolejność przycisków we wszystkich modalach = Obsidian-native — [Cancel] [CTA po prawej], D6):

| Klucz | String EN | Uwagi |
|---|---|---|
| `dialog.collisions.title` | `Duplicate file names` | tytuł modala (wzorzec `ConfirmModal`) |
| `dialog.collisions.message` | `{count} files would end up with the same name. Example: "Note" → "Note 2". Continuing adds a number to each duplicate; Cancel changes nothing.` | treść + **lista kolidujących plików w modalu** (v2.4, UX-L2: skala 2 vs 500 musi być widoczna przed decyzją); „Note 2" = auto-sufiks; **v2.8: lista w modalu odłożona do §9 (decyzja właściciela — mock jej nie buduje; copy zostaje wymogiem spec)** |
| `dialog.collisions.continue` | `Continue` | potwierdzenie (D6: „Kontynuuj") |
| — | `Cancel` | **reuse** istniejącego `dialog.cancel` |
| `notice.report.structure` | `Board files reorganized — {moved} moved, {skipped} skipped.` | po akcji struktury (strategie a/c) |
| `notice.report.structure.copy` | `Board files reorganized — {moved} moved, {copied} copied, {skipped} skipped.` | wariant dla strategii (b) |
| `notice.report.naming` | `File names updated — {renamed} renamed, {skipped} skipped.` | po akcji naming |
| `notice.report.noop` | `Nothing to change — files are already up to date.` | akcja zero-move; nie czyta się jak awarii (v2.4, UX-L3) |
| `dialog.skipped.title` | `Skipped files` | modal z listą pominiętych + powodami, tylko gdy `skipped > 0`; **v2.8 (QA MAJOR 2): konkretne stringi przyczyn poniżej** — **v2.9: enum = trzy powody** (source vanished / target occupied / folder collision); UX-L4: flow modala + powrót do listy do spec |
| `dialog.skipped.reason.source-vanished` | `File was moved, renamed, or deleted before it could be processed` | przyczyna: źródło zniknęło między planem a ejecją (G6); **v2.9 (decyzja właściciela, runda #8): klucz `broken-link` zscalony tutaj** — link tablicy wskazujący na nieistniejący plik to ten sam fakt (plik zniknął), nie osobna przyczyna; licznik `{skipped}` liczy **pliki**, nie linki |
| `dialog.skipped.reason.target-occupied` | `A different file is already at that location` | przyczyna: ścieżka celu zajęta przez plik spoza adaptera D6 (nigdy nadpisanie — QA-S4d); resume: inny plik pod ścieżką celu = kolizja (§6) |
| `dialog.skipped.reason.folder-collision` | `A file or folder with that name already exists` | przyczyna: docelowa nazwa folderu koliduje (ci) z istniejącym plikiem lub folderem; istniejący folder o tej samej nazwie ci = merge, bez sufiksu (§7.3) |
| `dialog.report.title` | `Files changed` | **v2.8: tytuł modala raportu końcowego** — środek ostrożności zamiast Undo (D4 odwołana): audyt + ręczny odzysk zmian (`z → na`) |
| `dialog.report.line` | `{from} → {to}` | wiersz listy zmian **per plik**; `from`/`to` = ścieżki; utworzone pliki i kopie (b): `→ {to} (new)`; placeholdery podstawia kod; kolejność deterministyczna (§7 pkt 2, QA MINOR 12); **v2.9: raport per-run, emitowany także częściowo po runie przerwanym (§1, §6)** |
| `dialog.close` | `Close` | zamknięcie modala raportu |

**Pochodne liczników (v2.8, QA MINOR 9):** liczniki `{moved}`/`{renamed}`/`{copied}`/`{skipped}` w `notice.report.*` i `settings.interrupted.desc` liczą **tylko zmiany tej partii** (per run) — nie kumulują się między resume'ami (brak journala, D12: nie ma czego kumulować); `dialog.skipped.title` otwiera się tylko gdy `skipped > 0`; akcja zero-move → `notice.report.noop`, nie pusty raport. **Emisja (v2.9, decyzja właściciela rundy #8):** modal `dialog.report.*` otwiera się na końcu **każdego** runa — także runa przerwanego, wtedy **częściowo** (zmiany tej partii per plik); `notice.report.*` podaje liczniki tego samego runu.

**Inline-rename (D14):**

| Klucz | String EN | Uwagi |
|---|---|---|
| `notice.inline-rename.gate` | `Title updated, but the file was not renamed. Turn on "Automatically update internal links" in Settings → Files and links to rename files.` | notice po inline-rename przy gate OFF (frontmatter-only + hint z D14) |
| `notice.inline-rename.done` | `Title updated — file renamed to "{name}".` | v2.4 (UX-L1): gate ON = symetryczne potwierdzenie; dziś operacja plikowa kończy się ciszą |
| `notice.inline-rename.suffix` | `A file with that name already exists, so it was saved as "{name}" instead.` | v2.4 (QA-S11/UX-Q3): auto-sufiks przy kolizji nie jest cichy |

Mapowanie poprawek mocka (§4 wyżej) na finalne copy: zerwane zdanie i „files management if off" → kompletne helpery `.desc`; „Menage" → sekcja `Board files` + opis; „single letter" → jawne przykłady `E - …` vs `Epic - …`; zdublowane ostrzeżenie → jedno `settings.gate.warning` na poziomie sekcji; „Always update inside links" → oficjalna etykieta „Automatically update internal links" (obsidian-help); „require" → nowa gramatyka („These settings need…"); czerwień ostrzeżenia → uwaga implem. (CSS), nie copy. Elementy spoza mocka (dialog kolizji, raport, trzeci dropdown, disabled) pokryte wierszami wyżej; **v2.8: „undo cross-board" wypada** (D4 odwołana — zamiast tego `dialog.report.*`: zmiany per plik we wszystkich tabelach).

## 5. Architektura

- **`src/domain/file-organization.ts`** (czysty): `FileOrganizationSettings {structure, naming, multiBoard}`; mapy kind→folder (z Story) i kind→prefix (E/T/A/R/S); **klasyfikator `classifyKind(rawUsmObject): kind | 'story' | undefined`** (v2.4, arch-S1: istniejący `kindOf` zlewa brak wartości i literówkę w `story` i nie spełnia D9 — planista potrzebuje surowej wartości; dedupe kopii: `board-file-writer.ts:57-66`, inline-checki `board-view.ts:1378/:1398`); `planNewNoteName`, `planMove`, `findCollisions` (case-insensitive, including in-batch); reguła zdejmowania prefiksu zakotwiczona raz (D2); **v2.8: brak typów journala i inwersji** (D12 odwołany — planista zwraca plan + raport zmian per plik `z → na`, nic więcej).
- **`src/obsidian/file-organizer.ts`** (glue): enumeracja notatek **wszystkich** tablic (`parseBoardLinks` + `getFirstLinkpathDest`); gate `linksUpdateEnabled(app)` (cast + runtime-check + fail-closed, D5); **in-flight guard** (drugie kliknięcie w trakcie partii = ignore; kontrolki disabled w trakcie — v2.4, sec-L1/arch-L1/QA); re-weryfikacja per move (plik zniknął/przeniesiony między planem a ejecją → skip + `dialog.skipped.reason.source-vanished`; **v2.9: re-check celu też per move (TOCTOU)** — cel zajęty w trakcie ejecji → skip + `dialog.skipped.reason.target-occupied`, nigdy nadpisanie, model celu §6; konwencja repo: `board-file-writer.ts:404-421`, `board-view.ts:1174-1178`); `applyPlan` przez `fileManager.renameFile`; preflight; **Model A: stop + bezstanowy resume, bez rollbacku (D15)**; **v2.8: brak journala** (D12 odwołany — organizer nie trzyma stanu między wywołaniami; resume = re-plan ze stanu vaulta, §6). **Granica właścicielstwa mutacji (arch-S10):** `board-file-writer` = mutacje edycji 003 (create/edit/renameTitle); `file-organizer` = mutacje organizacji plików (rename/move/copy) — nazwać w spec (AGENTS.md „clear module boundaries").
- **Settings** (`src/obsidian/settings.ts`): trzy selecty + dwa przyciski (**v2.8: brak Undo** — D4 odwołana); gate liczony w `display()` i **ponownie na starcie każdej akcji** (G4/QA-S6); ostrzeżenie gate + podpowiedź no-boards renderowane **raz**, na poziomie sekcji (§4.1); wskaźnik stanu przerwania (`settings.interrupted.desc`) też na poziomie sekcji (v2.8) — **v2.9: stan sesyjny (in-memory), znika po restarcie aplikacji**; stan „busy" (kontrolki disabled w trakcie partii) — §4 v2.4; **v2.6 (sec-m1): presety dropdownów persystują wzorcem `settings.ts` (saveData) z walidacją wczytanej wartości do defaulta** — aktualizacja komentarza `types.ts:4-6` na liście amendamentów (§7.8).
- **Ścieżka tworzenia** (`createUniqueNote` → `createNote`): wyłącznie planista czysty; ripple sygnatury `createNote` + dwa pliki testowe + mocki (`renameFile`, `vault.config`, plus stuby `Notice`/`Setting`/`DropdownComponent` i ref-tracking `registerEvent` — QA).
- **Ścieżka inline-rename (D14)**: planista (ścieżka docelowa z pełnej konfiguracji) + executor single-file (`renameFile` przy gate ON, else `renameTitle` jak dziś) + `renameTitle` na slot; bez journala; guard pustej wartości na obu entry pointach (D14).
- Kierunek zależności: settings/board-view → file-organizer → file-organization (+ board-file, board-parser).
- Odrzucone: dwa moduły per feature (duplikacja ~90% mechaniki); jedna tama (netestowalna logika czysta).
- **Konstytucja (arch-S9, domknięte v2.5; v2.8: jeszcze mocniej):** **brak journala w ogóle** (D12 odwołany) — nie ma stanu operacyjnego, który wymagałby klasyfikacji; trójwarstwowa taksonomia stanu (`constitution.md:72,83`) nie jest dotknięta i nie wymaga amendantu. Persystuje wyłącznie preset dropdownów (saveData — to ustawienia, nie stan operacji).

## 6. Resume po przerwanej partii (v2.8: bezstanowe; historia: journal i undo — zdj.)

> **v2.8: sekcja przepisana.** Wcześniejsza wersja („Journal i undo", v2.5–v2.7: journal sesyjny in-memory, one-shot, inwersja `moves[]`/`filled[]`/`copies[]`/`linkRewrites[]`, undo kopii (b)) jest **martwa** — D4 i D12 odwołane decyzją właściciela (runda #7). Zostaje jeden mechanizm: **bezstanowy resume**.

- **Brak stanu (D12 odwołany):** wtyczka nie trzyma journala — in-memory ani na dysku. Konsekwencje odziedziczone i wzmocnione: **brak write-ahead, brak walidacji przy loadcie, brak corruption, brak sync/prywatności** (sec-L2/L3, QA-S4c/S4f zamknięte mocniej niż w v2.5: brak stanu ≠ stan zżółkły); inwariant `types.ts:6` nietknięty.
- **Model A (D15): brak auto-rollbacku.** Pierwszy błąd partii (także zmiana gate w trakcie, D5) = stop; vault zostaje w spójnym stanie częściowym (Obsidian synchronizuje linki na dotąd wykonanych move'ach, gate ON); notice `notice.operation.interrupted` (+ wariant `.gate`); **v2.9 (decyzja właściciela): częściowy raport `dialog.report.*` tej partii — lista zmian per plik, emisja przy przerwaniu (§1, §4.1)**; trwały wskaźnik `settings.interrupted.desc` na poziomie sekcji aż do rozstrzygnięcia (§4.1; v2.9: stan sesyjny, in-memory). **Opcji „Undo" nie ma** — zmiany są forward-only, a jedyną ścieżką ich cofnięcia jest ręczna, na bazie raportu końcowego (`dialog.report.*`: `z → na` per plik).
- **„Dokończ" = ponowne wywołanie akcji; planista przelicza plan ze stanu vaulta** (nie z journala):
  - plik już w folderze docelowym / już przemianowany = **no-op** (nie liczy się do liczników tej partii — QA MINOR 9);
  - strategia (b): kopia pod **oczekiwaną ścieżką** (sufiks = nazwa tablicy, §3.2 krok 2 — ścieżka deterministyczna, więc re-run znajduje własne kopie) = **reuse/no-op**; przepis linku też no-op, jeśli cel już = kopia (§3.2 krok 3);
  - **inny** plik pod ścieżką celu (ręczna / sprzed akcji / kolizja) = **kolizja D6** (dialog `dialog.collisions.*`, sufiks adaptera);
  - źródło zniknęło między planem a ejecją = skip + raport (`dialog.skipped.reason.source-vanished`, G6; **v2.9: `broken-link` zscalony tutaj** — decyzja właściciela);
  - **model celu (v2.9, ujednolicenie rundy #8):** cel zajęty **wykryty w preflight/resume** → dialog kolizji D6 (`dialog.collisions.*`); cel zajęty **w trakcie ejecji** (ktoś zajął ścieżkę między planem a move) → skip + `dialog.skipped.reason.target-occupied`, **nigdy nadpisanie** (QA-S4d; re-check celu per move, §5 — TOCTOU);
  - **zmiana presetów między runami (v2.9):** presety są odczytywane przy każdym wywołaniu — jeśli user zmieni preset między przerwaniem a „Dokończ", resume planuje wg **nowych** presetów (brak journala, D12: niczego nie pamięta); resume nie jest kontynuacją starego planu, tylko nowym planem ze stanu vaulta.
- **Idempotentność w ogóle:** każda akcja organizer jest idempotentna — re-run na nieszkodzonym vault = `notice.report.noop` (zero zmian, raport nie otwiera się); re-run po przerwaniu dokończa resztę partii. Nie ma scenariusza „zżółkły journal / corrupted journal" — nie ma persystencji, więc nic do zloadowania ani do zżółknięcia.
- Strategia (c) = move, standardowy `{from, to}` planisty; strategia (a) = no-op dla wspólnej notatki (macierz §7.17).
- **Wtyczka nigdy nie kasuje plików** (§3.2 krok 4): kopie (b) i przekształcone pliki przeżywają restart i zmianę strategii; jedyną ścieżką ich usunięcia jest ręczna (user / kosz Obsidianu). Decyzja B (link na zmodyfikowaną kopię) i notice osierocenia martwe — nie ma wyzwalacza.

## 7. Ryzyka i punkty otwarte

1. `sanitizeFileName` (`templates.ts:35-43`) za luźny: `[ ] # ^`, brak zastrzeżonych nazw Windows → ostrzejszy sanitizer w planiście; **v2.4 (sec-L4/QA):** trailing dots/spaces (Windows), NFC/NFD — porównania po normalizacji NFC, storage as-is.
2. Idempotentność naming: zdejmij istniejący prefix raz, zakotwiczony (D2); tytuł zawierający ` - ` nie jest prefixem; zmiana presetu letter→full = podmiana znanego prefiksu; strip→kolizja → preflight D6 (D2 v2.4). **v2.8 (reguła właściciela + QA MAJOR 3): typ w `usm-object` rozstrzyga** — algorytm D2 (zdejmij **dowolny** znany prefiks z mapy, nałóż prefiks **typu notatki** wg presetu; Undefined = bez prefiksu; komórka testowa niżej). **v2.8 (QA MINOR 12): determinizm planisty** — planista idzie po notatkach w deterministycznej kolejności (sort po ścieżce w vault, tie-break tytułem), więc resolución kolizji in-batch, nadawanie sufiksów D6 i kolejność raportu końcowego (`dialog.report.line`) są odtwarzalne i testowalne.
3. Kolizje case-insensitive: foldery i pliki (adapter ci — D6) — na macOS/Windows `Task` i `task` to ten sam katalog; **v2.4 (arch-L5c/QA-rec-10):** planner traktuje foldery ci; target = pisownia presetu; istniejący folder o tej samej ci nazwie = ten sam (merge zawartości, bez sufiksu); adapter ci dla sufiksów plików (D6). **v2.8 (QA MINOR 11): pisownia folderów na dysku = zawsze pisownia presetu (`Story`, nie `story`/`STORY`); istniejący folder różniący się tylko wielkością liter nie jest duplikowany ani sufiksowany (merge); raport końcowy pokazuje faktyczne ścieżki (nie pisownię presetu).**
4. Skan: przy zakresie „wszystkie tablice" — per folder docelowy (taken-set z `getFiles()` filtrowany po prefiksach folderów docelowych), nie cały vault po basename'ach (O1). **Limitacja jawnie (arch-L7):** ten sam basename w różnych folderach docelowych → `[[Name]]` ambiguifyjny; zostawiamy folder-scope (presedens E-10/FR-045) i dokumentujemy — rozszerzenie na vault-wide łamałoby FR-045.
5. `renameFile` ↔ linki i sloty frontmatteru: **domknięte (v2.3, O-3)** — Obsidian aktualizuje linki zgodnie z gate (`alwaysUpdateLinks` ON → auto-rewrite bez promptu; OFF → prompt per rename — **twierdzenie niezweryfikowane, arch-S7/QA-S5: dopiąć do E2E**; stąd D5 disable kontrolek). Dowód dla slotów: Obsidian traktuje frontmatter-property, którego **całą wartością jest jeden link** (`[[Nazwa]]`), jako realny link i **aktualizuje go przy rename** (README pluginu Frontmatter Markdown Links: „Obsidian treats a property whose whole value is one link as a link"; obsidian-help — §10). Sloty wtyczki to dokładnie ten przypadek: `epic: [[Nazwa]]` (`board-file-writer.ts:324`, `templates.ts:120`), zapisywany zawsze jako czysty single-link. **Decyzja: ufamy `fileManager.renameFile`** — brak hybrydowego rewrite'u slotów w implementacji bazowej. Strażnik: **test E2E** (usm-e2e, test-vault), **v2.4 uczyniony wykonywalnym (QA-B5):** rename X→Y akcją wtyczki przy gate ON → asercje: slot kanoniczny przepisany + jeden synonim z kontraktu `story-file-format.md:9-16` (np. `epik:` — QA-S5c: „FR-012" myli, FR-012 to broken-link cards; synonymy żyją w `story-file-format.md`); przypadek z aliasem `[[X|alias]]` (writer produkuje go przy remapie duplicate, `board-file-writer.ts:262`); **asercja linków w body tablicy + render tablicy bez `isBroken`** (`board-parser.ts:228-247`); fixtures: **v2.9 (korekta claimu, runda #8):** `test-vault/S4.md` ma dziś synonimy PL slotu (linie 2–5) — wcześniejszy claim „test-vault ma tylko klucze kanoniczne" był błędny; realne luki: **żadna tablica nie linkuje do S4** oraz **brak fixture'a z aliasem `[[X|alias]]`** (przypadek wyżej) — dodać przy E2E; gate spięty jawnie w `test-vault/.obsidian/app.json` (dziś tylko `promptDelete:false`) + dokumentowany restart/eval; restore fixture po mutacji partii + elementy zadania manualnego wg `task-convention.md:11-23` (nazwa skilla, checklist+scenariusz, tryb, test-vault). **Fallback pre-approved** (budowany tylko jeśli E2E wykaże brak aktualizacji — bez nowej rundy decyzji): deterministyczny idempotentny przebieg slot-rewrite, exact-match `[[staryBaseName]]` → `[[nowyBaseName]]` w polach slotów (klucze z synonimami), w zakresie akcji organizacji; no-op, gdy Obsidian już zaktualizował. Znane ograniczenia Obsidiana poza naszą ścieżką zapisu (nie budujemy na nie obejść): wartości multi-link (`"[[A]] i [[B]]"` — Obsidian nie aktualizuje poprawnie; writer nigdy tego nie zapisze) oraz klucze property z kropką (znany bug — forum; nasze klucze kropek nie zawierają).
6. Brak `vault.on('rename')` (`board-view.ts:2052-2063`); re-render przez `metadataCache 'changed'` (gate ON). Fragile — **v2.4 (sec-L8/QA-S13):** decyzja rejestracji `vault.on('rename')` do podjęcia w spec, nie do odroczenia; partia N renames × gate ON = N re-renderów (debounce 250 ms zdefiniowany w `board-view.ts:207`, wywołania `:2072-2083`); mock nie emituje eventów (`mock-board-vault.ts:290-293`) → test „ograniczona liczba re-renderów / brak pętli" wymaga rozbudowy mocka.
7. ~~Undo cross-board legalny (D4 globalny)~~ — **martwe (v2.8, D4 odwołana).** Zamiast kontrolki globalnej raport końcowy `dialog.report.*` wymienia zmiany **per plik we wszystkich tabelach** — audyt i ręczny odzysk ma jedno miejsce, bez UI (§4.1).
8. **Spec 003 conflicts:** kontrakt „file name … never rewritten" (`specs/003-board-editing/contracts/hierarchy-note-format.md:29`), FR-033, FR-027 — amendamenty świadome; **v2.4 (arch-S8): lista niepełna** — dodać FR-045/E-10 scope „board folder" (`spec.md:299`, `data-model.md:106`; `folderNoteNames` skanuje tylko folder tablicy, a D10 zmienia localizację tworzenia) + komentarze kodu twierdzące „never rewrites the file name" (`templates.ts:12-13`, `board-file-writer.ts:6,88-92`, `board-view.ts:1209,1484-1487`). FR-033 sam w sobie zgodny z D14. **v2.5 (Q1): strategia (b) wymaga amendantu D8** — wtyczka przepisuje link w body tablicy na jej kopię (§3.2), jedyny celowy dotyk treści poza wypełnianiem slotów; dopisać do listy amendamentów. **v2.6 (arch-m6): mapowanie (b) na klauzule `board-file-format.md` — :47 (linie nielinkowe byte-for-byte: zakres rewrite'u §3.2 krok 3 ich nie tknie), :48 (dopuszczalność duplikatów linków: każde wystąpienie to osobny wpis `BoardLink`, `types.ts:99-102`; v2.9: ślad `linkRewrites[]` usunięty — martwy wraz z journalą), :49 (cztery formy wikilinków: rewrite na `BoardLink` z zachowaniem alias/kotwic), :57 („never overwrites user content outside the link list": rewrite dzieje się wewnątrz listy linków = zgodne); + aktualizacja komentarza `types.ts:4-6` o persystencji dropdownów (D12 v2.6).**
9. Ripple testowy: mocki bez `renameFile`/`vault.config`; **v2.4 (QA): dodatkowo stuby `Notice`, `Setting`/`PluginSettingTab`/`DropdownComponent` (import w `settings.ts:13` wywrze resolve w vitest), ref-tracking `registerEvent` (stub no-op, `obsidian-stub.ts:67`), emisja eventów po rename/create, folder-aware `getFirstLinkpathDest`, seam persystencji pluginu (`Plugin` to pusta klasa, `obsidian-stub.ts:306`)**; sygnatura `createNote` → `tests/unit/board-file-writer.test.ts`, `tests/integration/formatting-single-owner.test.ts`; nowe testy: planista (unit), executor (mock), **bezstanowy resume (Model A, D15, §6)** + **macierz interakcji (§7.17)** + scenariusze sec/QA: double-click, gate toggle mid-batch, **resume: kopia (b) pod oczekiwaną ścieżką = reuse, inny plik pod celem = kolizja D6, re-run na czystym vault = no-op** + komórka algorytmu D2 v2.8 (strip dowolnego znanego prefiksu → prefiks typu notatki; `E - X` + full → `Story - X`). **v2.6 (QA-M3/M1/M4): seam failure-injection (np. `vi.spyOn` na metodzie mocka) do testu Model A/resume; nazwany test przepisu linku (b): alias zachowany, linki właściciela i linki w innych notatkach nietknięte, no-op re-run; fixture multi-board w test-vault tylko jeśli kiedyś E2E (b)/(c) — dziś informacyjne (QA-N3).** ~~primitivum mtime/stat + oracle `mtime` vs `createdAt`~~ — **martwe v2.8** (polityka „kopie zmodyfikowane zostają" żyła przy undo kopii; bez undo nic nie sprawdzamy pod mtime). **v2.8 (QA MINOR 13): luka mapy testów — `tests/integration/inline-rename.test.ts`** (asiuje frontmatter-only FR-033; D14 zmienia ścieżkę rename na `renameFile` przy gate ON → ripple do listy amendamentów §7.8 i do mapy), **+ testy `dialog.skipped.reason.*`** (**v2.9: trzy przyczyny → trzy asercje raportu** — source-vanished / target-occupied / folder-collision). **v2.9 (runda #8 — luka testów):** test modala raportu `dialog.report.*` (pełny po udanym runie; **częściowy po runie przerwanym** — decyzja właściciela); test modala kolizji D6 (`dialog.collisions.*`); test wskaźnika `settings.interrupted.desc` (pojawia się po przerwaniu, znika po udanym re-runie; stan sesyjny); test walidacji presetów przy loadcie (nieprawidłowa wartość → default, D12); **test anty-delete: organizer nigdy nie woła `vault.delete`/`fileManager.trashFile`** (spy na mockach vaulta — twarda gwarancja §3.2 krok 4); komórki D2 v2.8: Undefined bez prefiksu, cross-type (`E - X` na story + full → `Story - X`), idempotentność (re-run = no-op), literówka `usm-object` → Undefined; determinizm: klucz sortowania planisty (ci, NFC — §7 pkt 2–3).
10. D13 (b) kopiowanie per tablica — **WCHODZI W PEŁNI (v2.5, Q1, Wariant X, mechanika §3.2)**: ambiguicję `[[Name]]` rozwiązuje sufiks = nazwa tablicy (unikalne basename'y kopii, nie linki path-qualified); rewrite linków każdej tablicy na jej kopię = celowa zmiana treści body (amendant D8, jedyny wyjątek); **v2.8: brak undo — kopie nigdy nie są kasowane** (§3.2 krok 4, forward-only). Pozostałe ryzyka: dryf kopii (akceptowane + ostrzeżenie UI §4.1, w tym zakres rewrite'u: `settings.multiboard.option.copy.rewrite.desc`), edge case identycznych basename'ów tablic (rozstrzygnięty §3.2 v2.6 + format v2.8); **cykl życia (v2.6, UX-MAJOR-4): kopie przeżywają restart aplikacji i zmianę strategii — brak ścieżki cleanup w tej iteracji, ujawnione w UI (§4.1) i §8.**
11. ~~D13 (c) reguła wyboru folderu~~ — rozstrzygnięta (O-2, v2.1): folder już zawierający notatkę; jak brak — pierwsza tablica alfabetycznie (klucz spięty v2.4, D13).
12. UI: notatki bez `usm-object` wyświetlane jako „story" (D9, v2.2) — dług UX; w późniejszej iteracji badge/styl wizualny odróżniający je od realnego Story (jak missing note). Copy nie obiecuje jeszcze rozróżniania Undefined w UI.
13. Wydajność: skan wszystkich tabli = `getFiles()` + `metadataCache` per plik przy każdej akcji — akceptowalne (akcje rzadkie), ale zmierzyć w spec/telemetrii debug (sformułowanie „panel debug (debugMode)", nie „telemetria" — sec-S5); **v2.4 (arch-L10/QA):** N sekwencyjnych await bez progresu/cancelu; semantyka UI w trakcie = disabled + raport końcowy; cancel poza iteracją. **Mobile (Q6, v2.5): pominięte** — emulacja w harnessie to UI/layout only, nie daje pokrycia file management; E2E tylko desktop.
14. **(v2.4, QA-S13)** Watcher feedback i `vault.on('rename')`: patrz §7.6 — decyzja w spec.
15. ~~**(v2.4, QA-S9)** Macierz interakcji D1 (struktura) × D13 (multi-board) × D2 (naming): np. Subfolders + (a) leave-in-place — share'dany note leży w root folderze tablicy czy jedzie do podfolderu typu? (c) + Subfolders — do podfolderu której tablicy? naming + (b) — kopie z prefiksem?~~ — **rozstrzygnięta (v2.5, Q4: pełna macierz §7.17); wpis historyczny zastąpiony pkt 17 (porządki v2.9).**
16. **(v2.4, QA-S15)** AGENTS.md wskazuje martwą ścieżkę skilla E2E (`.github/skills/usm-e2e/SKILL.md`; skill żyje w `.opencode/skills/usm-e2e/SKILL.md`) — naprawić przy amendamencie (poza zakresem raportu, odnotowane).
17. **(v2.5, Q4) Macierz interakcji D1 (struktura) × D13 (multi-board)** — oracle dla planisty i testów. **D2 (naming) jest ortogonalny:** przycisk „Apply prefixes" nakłada prefiks (D2) na nazwy plików niezależnie od struktury/multi-board; jedyna realna interakcja: kopie strategii (b) dostają ten sam prefiks co oryginał (spójność nazewnicza).

    | D13 \ D1 | None | Flat | Type subfolders |
    |---|---|---|---|
    | **(a) zostaw na miejscu** | no-op | shared: bez zmian; reszta → folder tablicy | shared: bez zmian; reszta → podfolder typu |
    | **(c) jedna kopia** | **no-op dla shared (v2.6: aplikacja D1)** | shared → folder właściciela | shared → podfolder typu właściciela |
    | **(b) kopiuj per tablica** | kopia w folderze każdej **nie-właścicielskiej** tablicy; oryginał (czysta nazwa) u właściciela, zostaje gdzie leży | oryginał przenosi się do folderu właściciela (Flat = folder tablicy); kopie u nie-właścicieli | oryginał w podfolderze typu właściciela; kopie w podfolderze typu każdej nie-właścicielskiej tablicy |

    (*) **Rozstrzygnięte v2.6 (arch-M3/QA-M2/UX-MINOR-4):** (c)+None = **no-op dla shared** — aplikacja istniejącej decyzji D1 („None = zero ruszanych plików"), nie nowa decyzja produktowa; helper copy mówi, że konsolidacja wymaga struktury ≠ None (§4.1). Komórka przestaje być warunkowa; test ma jednoznaczną semantkę.

    (**) **v2.8 (QA MINOR 10) — doprecyzowanie (b)+None:** oryginał **nie rusza** (None = zero zmienionych istniejących plików — D1), ale **kopie powstają**: w root folderze każdej nie-właścicielskiej tablicy (utworzenie kopii to mechanika (b), a nie reorganizacja tłumiona przez D1). Sufiks = nazwa tablicy (§3.2 krok 2).

    Rozstrzygnięcia QA-S9: (a)+Subfolders → shared **zostaje w root folderze** tablicy (nie jedzie do podfolderu typu); (c)+Subfolders → do podfolderu typu **właściciela**; (b)+naming → kopie **z prefiksem**. **v2.6: (b) działa w czasie akcji na notatki obecnie shared; po (b) przełączenie na (c)/(a) nie konsoliduje już skopiowanych notatek (trwały dryf — §3.2 edge cases, UX-MAJOR-4).**

## 8. Poza zakresem

- Załączniki i embeds; rename/move plików tablic; pliki niepowiązane linkami z tablic;
- zmiana ustawień Obsidian (wtyczka tylko czyta gate);
- Undo — **cała funkcja (v2.8: D4 odwołana decyzją właściciela; odzysk ręczny na bazie raportu końcowego `dialog.report.*`)**, włącznie z komendą palety; prompty per plik przy kolizjach;
- **lokalizacja PL w tej iteracji** (D11); lokalizacja nazw folderów na dysku (EN na zawsze w tej iteracji — ujawnić w release notes, §11 Q7);
- przepisywanie treści poza D8; jakiekolwiek cofanie zmian (v2.8: forward-only — patrz wyżej);
- kasowanie pustych folderów po move (v2.4, §3.1; v2.8: „po undo" odpada razem z Undo);
- **sprzątanie kopii strategii (b) po zmianie strategii lub po resecie (v2.6, UX-MAJOR-4)** — kopie przeżywają restart aplikacji; brak ścieżki cleanup w tej iteracji, ujawnione w UI (§4.1).

## 9. Pytania i zadania otwarte

**Rozstrzygnięte w rundzie #2 (v2.1):**
- ~~O-1~~ → strategia (b) zostaje jako **opcja eksperymentalna, wyraźnie oznaczona**; pełna mechanika (basename'y kopii, rewrite linków per tablica, journal utworzeń, undo kopii) do dopracowania tylko jeśli (b) wyjdzie z testów pozytywnie. **v2.5: Q1 rozstrzygnięty — (b) wchodzi w pełni (§3.2, Wariant X); wpis historyczny rundy #2 zastąpiony.**
- ~~O-2~~ → reguła folderu dla (c): **folder już zawierający notatkę; jak brak — pierwsza tablica alfabetycznie** (klucz spięty v2.4).
- ~~O-3~~ → **zbadane**: `renameFile` aktualizuje linki zgodnie z gate (ON → auto bez promptu; OFF → prompt — stąd D5 disable; twierdzenie o prompcie niezweryfikowane, §7.5). Sloty frontmatteru: domknięte w v2.3 (patrz runda #4 niżej + §7.5).
- ~~O-5~~ → domyślna strategia multi-board = **(c) jedna kopia**.
- ~~O-6~~ → pisownia folderu = **„Undefined"**.

**Rozstrzygnięte w rundzie #3 (v2.2):**
- ~~Presety struktury~~ → drzewka None/Flat/Subfolders **potwierdzone przez usera** (§3.1); **Flat = bez folderu Undefined** (nieotypowane leżą płasko); foldery per tablica, płasko, przypisanie 1:1 po `usm-object`.
- ~~Folder Story~~ → **przywrócony**: `usm-object: story` to poprawny typ → folder Story (rewizja D9); Undefined = kolejka przeglądu dla braków/literówek.
- ~~Mapa prefixów~~ → z **Story→S** (`Story - name.md`); folder **Task** l.poj.
- ~~D13 a struktura~~ → foldery per tablica → konflikt multi-board zostaje; D13 aktualne bez zmian.

**Nowy dług UX (nie blokuje spec):**
- Rozróżnienie Undefined od Story w UI: badge/styl wizualny jak missing note — późniejsza iteracja (D9).

**Rozstrzygnięte w rundzie #4 (v2.3):**
- ~~O-3~~ → **domknięte**: dowody, że Obsidian aktualizuje przy rename property o wartości = jeden link (§7.5, §10) → decyzja: **ufamy `fileManager.renameFile`**; strażnik = test E2E (rename → asercja slotu `[[Y]]`); fallback slot-rewrite **pre-approved** (budowany tylko jeśli E2E padnie, bez nowej rundy decyzji). **v2.4: strażnik przeprojektowany na wersję wykonywalną (§7.5).**
- ~~O-4~~ → **domknięte**: finalne copy EN całego panelu, dialogów i notyfikacji — tabela kluczy `en.ts` w **§4.1**; wszystkie poprawki mocka z §4 rozpatrzone, ścieżka do ustawienia Obsidianu poprawiona na oficjalną („Files and links"). **v2.4: poprawki copy UX (undo scope+liczniki, lista kolizji, notice inline-rename, no-op report).**

**Runda #5 (v2.4) — krytyczny przegląd 4-perspektywowy:** wyniki i werdykty w **§11**. Poprawki techniczne naniesione w miejscu (drzewka `.md`, kaskada alias, adapter ci, journal v2, rollback, fail-closed gate, E2E guard, copy); pytania produktowe → §11 Q1–Q8.

**Runda #6 (v2.5) — decyzje właściciela Q1–Q8:**
- ~~Q1~~ → strategia **(b) „copy per board" wchodzi w pełni** (Wariant X: sufiks = nazwa tablicy, oryginał czysty, link do kopii; §3.2, amendant D8). **Override rekomendacji 4/4 reviewerów** — świadoma decyzja właściciela.
- ~~Q2~~ → undo **sesyjne (in-memory, bez persystencji); Model A** (błąd = stop, user wybija Dokończ/Undo; bez auto-rollbacku). D4/D12/D15/§6 przepisy. **→ v2.8: nadpisane — Undo odwołane całościowo (D4/D12), §6 przepisane na resume bezstanowe (runda #7); Model A (stop + wybór usera) przetrwał.**
- ~~Q3~~ → domyślne **None/None** potwierdzone.
- ~~Q4~~ → **pełna macierz D1×D13×D2** zapisana (§7.17); D2 ortogonalny.
- ~~Q5~~ → **minimum** (disabled w trakcie + raport końcowy) potwierdzone.
- ~~Q6~~ → **mobile pominięte** (emulacja = UI only; E2E desktop).
- ~~Q7~~ → **angielskie nazwy folderów** (EN-only) + release notes potwierdzone.
- ~~Q8~~ → mock Figmy **rozszerzony teraz** (multi-board, dialog kolizji, disabled, raport); **v2.6: build jednorazowy po spięciu copy (§4) — decyzja właściciela.**

**Runda #6, część integracyjna (v2.6) — cztery przeglądy v2.5 (architekt, security, UX, QA; wszystkie NEEDS-FIX):** wszystkie BLOCKER/MAJOR zamknięte w miejscu (rejestr w §11.5). Dwa rozstrzygnięcia to **aplikacja istniejących decyzji**, nie nowe decyzje produktowe: (c)+None = no-op (D1) i persystencja dropdownów (konwencja AGENTS.md / saveData); etykieta „(experimental)" przy (b) zostaje jako oznaczenie ryzyka (świadomy marker Q1). Pozostałe findingi to domknięcia safety/testowalności bez wpływu na decyzje właściciela.

**Runda #7 (v2.7 → v2.8) — pięć przeglądów + decyzje właściciela:** reviewerzy: **UX (APPROVE**, 5 MINOR), **security (NEEDS-FIX**, 1 MAJOR + 4 MINOR), **architekt (NEEDS-FIX**, 1 MAJOR + 3 MINOR), **UI designer (NEEDS-FIX**, 1 MAJOR + 4 MINOR), **QA (NEEDS-FIX**, 3 MAJOR + 10 MINOR); rejestr findingów i rozstrzygnięć w **§11.6**. **Decyzje właściciela: (1) bez Undo** — nadpisuje D4/D12 (rejestr decyzji §3; §6 przepisane na resume bezstanowe; raport końcowy `dialog.report.*` jako środek ostrożności); (2) **D2 spięte regułą „typ w `usm-object` rozstrzyga, prefiks to ozdobna nawigacja"** (QA MAJOR 3 domknięte). Domknięte w v2.8: QA MAJOR 2 (cztery stringi `dialog.skipped.reason.*` — potrzebne we wszystkich strategiach), QA MINOR 4–13 (w miejscu), string security follow-up — jedyny przeżywalny: `settings.multiboard.option.copy.rewrite.desc` (`notice.copy.orphaned`, `notice.delete.permanent`, `notice.resume.overwritten` martwe bez Undo). **Odłożone do fazy spec/impl (decyzja właściciela, spójnie z listą kolizji):** lista kolidujących plików w modalu (copy jest w §4.1 — mock jej nie buduje); trzy mocki Figma: stan przerwania ze wskaźnikiem sekcji, stan no-boards, finalny raport per plik.

**Nadal otwarte (tylko zadania wykonawcze fazy spec/impl — brak decyzji produktowych):** amendamenty spec 003 (kontrakt `hierarchy-note-format.md:29`, FR-027, FR-033, FR-045/E-10, **+ amendant D8 dla (b) z mapowaniem na `board-file-format.md:47-49,57` i komentarzem `types.ts:4-6`**); **semantyka forward wypełniania slotów (D8 v2.8: który slot per typ, jaka wartość, relacja do D14)**; rozszerzenie mocków (pełna lista §7.9 + v2.6: seam failure-injection); testy planisty/executora/**bezstanowego resume (§6)** + **nazwany test rewrite (b)** + macierz §7.17 + **E2E-strażnik slotów (§7.5)** + ripple `tests/integration/inline-rename.test.ts` (QA MINOR 13) + komórki algorytmu D2 i `dialog.skipped.reason.*` (§7.9); **v2.9 — dopisane z rund #7/#8 (odłożone decyzją właściciela, brak decyzji produktowych):** lista kolidujących plików w modalu `dialog.collisions.*`, trzy mocki Figma (stan przerwania ze wskaźnikiem sekcji, stan no-boards, finalny raport per plik), modal `dialog.skipped.*` w inwentarzu mocka (UX MINOR-7), zbiorcze usunięcie ukrytych węzłów Undo w czterech stanach (§11.7). **Figma: stan 3 `392:1602` = placeholder „reserved"** (undo removed in v2.8) — nie budować do niego treści.

## 10. Odnośnienia źródłowe

- `src/obsidian/board-parser.ts:66-91, 130-144, 228-247`; `src/domain/board-file.ts:18,33-46,62-83,86-113` (obwiednia rewrite'u v2.6);
- `src/obsidian/board-file-writer.ts:6, 34-42, 57-66, 74-85, 94-129, 136-143, 262, 324, 404-421`;
- ~~`node_modules/obsidian/obsidian.d.ts:2796 (fileManager.trashFile), :6476 (vault.delete), :2850 (FileStats.mtime), :6153 (TFile.stat)`~~ — **odnośnienia undo kopii martwe v2.8** (D4/D12 odwołane: wtyczka nie kasuje plików i nie sprawdza mtime; §3.2 krok 4);
- `src/obsidian/board-view.ts:1139-1149, 1155-1182, 1205-1209, 1378, 1398, 1495-1537, 1881-1907, 2052-2083, 2187-2193`;
- `src/domain/templates.ts:12-13, 35-43, 49-89, 120`; `src/domain/duplicate.ts:17-47`; `src/domain/types.ts:6`;
- `src/obsidian/main.ts:39, 41-51`; `src/obsidian/settings.ts:13, 49-67`; `src/ui/en.ts:9-73`; `src/ui/dialogs.ts:35-100`;
- `specs/003-board-editing/contracts/hierarchy-note-format.md:29`, `contracts/story-file-format.md:9-16`, `spec.md:254, 272, 281, 299`, `data-model.md:9-13, 106`;
- `specs/002-e2e-test-env/contracts/task-convention.md:11-23`; `.opencode/skills/usm-e2e/SKILL.md:64-72, 98-103, 152-202, 257-272`;
- Obsidian Help: *Internal links* / *Settings* (gate „Automatically update internal links"; brzmienie „Turn this off to be prompted instead" ⇒ default ON — korekta v2.4; oficjalna ścieżka Settings → Files and links); README + docs pluginu **Frontmatter Markdown Links** (Obsidian przy rename aktualizuje property o wartości = jeden link; multi-link values — poza jego aktualizacją); forum Obsidian: „Property Names with Dots Break Link Updating on Note Rename" (bug krepek w kluczach property);
- `test-vault/.obsidian/app.json` (tylko `promptDelete:false` — gate niespięty, v2.4); `test-vault/boards/T1.md:4` (slot `epic: "[[Board 2 Settings flow]]"`);
- Figma: fileKey `J3R2VCQfxw6crtOqMm76yY`, node `356:1690`.

## 11. Krytyczne przeglądy — runda #5 (v2.4), runda #6 (v2.5 → v2.6) i runda #7 (v2.7 → v2.8)

Cztery niezależne przeglądy read-only (subagenci): **architekt**, **security**, **UX**, **QA**. Werdykty: security NEEDS-FIX (4 MAJOR sprzeczności, 3 MAJOR luki, 0 BLOCKER); UX NEEDS-FIX (4 MAJOR, 2 MAJOR luki); architekt NEEDS-FIX (6 MAJOR); QA NEEDS-FIX (**5 BLOCKER**, 7 MAJOR). Wszystkie BLOCKER i MAJOR o charakterze technicznym naniesione w v2.4 w miejscu (rejestr poprawek niżej); pozostałe to pytania produktowe Q1–Q8.

> **Uwaga (v2.6):** §11.1–11.4 to zapis rundy #5 (przeglądy v2.4). Runda #6 zamknęła Q1–Q8 (§9), **zmieniła D12/D15** (undo sesyjne in-memory; Model A — brak auto-rollbacku) i **dopełniła mechanikę (b)** (§3.2); przeglądy samej wersji v2.5 oraz ich integracja w v2.6 → **§11.5**. Findings w §11.1–11.4 opisują stan po rundzie #5; tam, gdzie późniejsze wersje je nadpisały, decyduje rejestr decyzji (§3) i §9.
>
> **Uwaga (v2.8):** runda #7 (przeglądy v2.7 + decyzja właściciela **bez Undo**) → **§11.6**. Wpisy w §11.1–11.5 dotyczące journala, undo i undo kopii (b) są **historyczne** — D4/D12 odwołane, §6 przepisane na resume bezstanowe; decyduje rejestr decyzji (§3) i §9.

### 11.1. Sprzeczności krzyżowe (zbieżne głosy przeglądów)

1. **Tablice to `.md` z `usm-board: true`, nie `*.board`** — QA-B1, arch-S4. Naprawione: §3.1, D7.
2. **Sufiks case-sensitive pod kolizje case-insensitive** — sec-S2, QA-B2 (`duplicate.ts:21,36`). Naprawione: D6 (adapter ci).
3. **Kto przepisuje linki w body i jak undo cofa wypełnienie slotu** — sec-S1, arch-S2, QA-B3. Naprawione: D8 (body = wyłącznie Obsidian; `filled[]` w journalu).
4. **Schemat journala niepełny** (`{from,to}` bez akcji/daty/wypełnień; partial/corrupted/zero-move/sync nieokreślone) — UX-S2, arch-S3, QA-B4. Naprawione: D12/§6 (schemat v2 + reguły).
5. **Strategia (b) w UI bez mechaniki undo/rollback** — sec-S3, UX-S4, arch-Q1, QA-S8. Otwarte: §11 Q1 (rekomendacja 4/4: nie wysyłać).
6. **Współbieżność partii: single-flight, unload, re-weryfikacja** — sec-L1, arch-L1, QA. Naprawione: §5 (in-flight guard, re-weryfikacja per move), D12 (write-ahead).
7. **Odczyt gate: nie-publiczne API, brak re-renderu, fail-open?** — sec-L5, UX-L7, arch-S5, QA-S6. Naprawione: D5 (cast + fail-closed + re-read per move/akcji); trigger re-renderu do nazwania w spec.
8. **Default gate** — QA („prawdopodobnie ON"): docs „Turn this off to be prompted instead" ⇒ **ON**; „default OFF" w v2.3 błędne. Naprawione: D5.
9. **Rollback: kolejność, gate mid-batch, siatka po padniętym rollbacku** — arch-L2/Q5, QA-S7, sec-S4. Naprawione: D15 (odwrotna kolejność, abort+rollback przy zmianie gate); konsument siatki do spec.
10. **„Pierwsza tablica alfabetycznie" bez klucza sortowania** — UX-Q2, QA-S10. Naprawione: D13 (nazwa pliku tablicy, ci, tie-break ścieżką).
11. **Inline-rename: cisza przy gate ON, pusta wartość, cichy sufiks** — UX-L1, arch-L9/Q7, QA-S11. Naprawione: D14 + copy §4.1.
12. **Strażnik E2E nie wykonywalny tak, jak napisany** — QA-B5, arch-S7. Naprawione: §7.5 (fixtures, gate w `app.json`, asercje body, restore, task-convention).

### 11.2. Luki naprawione w v2.4 (rejestr)

- Seam klasyfikatora typu (`classifyKind`) zamiast `kindOf` (§5, arch-S1).
- Granica właścicielstwa mutacji writer/organizer (§5, arch-S10); konstytucja: klasyfikacja journala (§5, arch-S9).
- Lista amendamentów spec 003 rozszerzona (FR-045/E-10 + komentarze kodu) (§7.8, arch-S8).
- Sanitizer: trailing dots/spaces, reserved Windows names, NFC/NFD (§7.1, sec-L4/QA).
- Puste foldery po move/undo: NIE kasować (§3.1/§8, arch-L5b/QA-rec-9).
- Kolizje folderów ci: merge, pisownia presetu (§7.3, arch-L5c/QA-rec-10).
- Ambiguita basename'ów vault-wide: folder-scope + jawna limitacja (§7.4, arch-L7).
- Watcher feedback / `vault.on('rename')` / mocki eventów (§7.6/§7.14, sec-L8/QA-S13).
- Macierz D1×D13×D2 (§7.15, QA-S9).
- Mocki: pełna lista braków (§7.9, QA).
- Prywatność/sync journala (§6, sec-L3/arch-S12).
- Copy: undo scope+liczniki, martwy `notice.undo.empty`, lista kolizji, no-op report, notice inline-rename (ON + sufiks), opis sekcji z multi-board, first-run kolejność ostrzeżeń (§4.1, UX).
- Kaskada hierarchii z aliasem (§2, QA-S14); a11y disabled/aria-live i flow modala skipped (§4.1/§7.9, UX-L5/L4 — częściowo do spec).

### 11.3. Pytania produktowe (rozstrzygnięte w rundzie #6 / v2.5)

> **Właściciel odpowiedział na Q1–Q8 w rundzie #6 (v2.5); resolutions w §9.** Tabela poniżej zostaje jako historyczny zapis rekomendacji reviewerów — dla Q1 rekomendacja 4/4 („nie wysyłać (b)") została **świadomie nadpisana** przez właściciela. **Drugi override (v2.6, sec-m3):** Q2 z tabeli (write-ahead journal: „TAK") został unieważniony decyzją rundy #6 o journalu **sesyjnym** — brak persystencji oznacza, że nie ma czego zapisywać wyprzedzająco (D12 v2.5: „brak write-ahead"); podobnie **Model A** (stop + wybór usera) świadomie zastąpił auto-rollback partii z v2.4 (§11.4: „rollback partii" jako domknięty instynkt safety). Oba to decyzje właściciela (§9), nie przeoczenia.

| # | Pytanie | Rekomendacja przeglądów |
|---|---|---|
| Q1 | Czy strategia (b) „copy per board" wychodzi w UI tej iteracji? | **NIE** (4/4: sec, UX, arch, QA) — schować opcję do czasu mechaniki undo/rollback kopii; w rejestrze odnotować |
| Q2 | Write-ahead journal (journal planu przed pierwszym rename)? | **TAK** (arch-Q2) — już wpisane w D12 v2.4 |
| Q3 | Domyślny preset struktury przy świeżej instalacji? | **None** (UX-Q1) — wpisane w §4.1 |
| Q4 | Macierz D1×D13×D2 (kombinacje struktura×multi-board×naming)? | tabela kombinacji w spec (§7.15) — zadanie spec, nie decyzja |
| Q5 | Progress/cancel dla dużych vaultów? | min: disabled przycisków w trakcie + raport końcowy; cancel poza iteracją (§7.13) |
| Q6 | Mobile (`isDesktopOnly: false`): gate i panel na mobile? | dodać do E2E/emulacji (§7.13); bez decyzji |
| Q7 | PL-userzy: angielskie nazwy folderów na dysku na zawsze? | akceptować + ujawnić w release notes (UX-Q7) |
| Q8 | Mock Figma bez multi-board/modali/disabled — draft czy rozszerzyć? | oznaczyć draft albo rozszerzyć w fazie impl (UX-Q6) |

### 11.4. Dobrze domknięte (potwierdzone przez wszystkie przeglądy)

- Inwarianty §1; presety i drzewka D1/D9 (po poprawce `.md`); mapa prefixów i separator D2; D3; D7 (po poprawce flagi); D10; D11; kierunek podziału modułów §5; O-3 (łańcuch dowodów + fallback pre-approved, po poprawce E2E); instynkty safety (kolizje in-batch, taken-set per folder docelowy, one-shot ograniczający wzrost do zera, rollback partii, preflight zżółkłego journala); polityka Obsidian (zero sieci/telemetry/remote code; wtyczka tylko czyta gate); konflikt ze spec 003 ujawniony świadomie; copy §4.1 po poprawkach v2.4 (konwencje `en.ts` zweryfikowane punktowo).

**Werdykt rundy #5:** raport **nie jest jeszcze gotowy do `/speckit-specify` w stopie „zero decyzji"** — brakuje odpowiedzi na Q1 (jedyna decyzja produktowa realnie zmieniająca zakres iteracji) i przyjęcia rekomendacji Q2–Q8; po ich zamknięciu pozostałe punkty to zadania wykonawcze fazy spec (amendamenty, mocki, testy, macierz). Wszystkie BLOCKER/MAJOR techniczne v2.4 są zamknięte w miejscu.

**Aktualizacja werdyktu (v2.5, runda #6):** decyzje właściciela Q1–Q8 zamknięte (§9) — w tym Q1 (strategia (b) w pełni, Wariant X, §3.2) i Q2 (undo sesyjne, Model A). **Raport jest gotowy do `/speckit-specify` w stopie „zero decyzji produktowych"**; pozostałe punkty (§9 „Nadal otwarte") to zadania wykonawcze fazy spec (amendamenty w tym D8 dla (b), mocki, testy, macierz §7.17, E2E-strażnik slotów).

### 11.5. Runda #6 — przeglądy v2.5 i integracja v2.6 (rejestr)

Cztery niezależne przeglądy read-only (subagenci: **architekt, security, UX, QA**) raportu v2.5. Werdykty: **wszystkie NEEDS-FIX** (architekt: 4 MAJOR + 6 minor; security: 5 MAJOR + 3 minor; UX: 4 MAJOR + 4 MINOR; QA: **1 BLOCKER** + 4 MAJOR + 3 N). Integracja = v2.6, w miejscu, **bez nowych decyzji produktowych** — dwa rozstrzygnięcia to aplikacje istniejących decyzji: (c)+None = no-op (D1) oraz persystencja dropdownów (konwencja AGENTS.md / `saveData`). Reviewerzy zapowiedzieli, że po naniesieniu tych poprawek raport wraca do statusu „gotowe do `/speckit-specify` w stopie zero decyzji produktowych".

**Motywy zbieżne (rdzeń findingsów):**

| # | Motyw (findings) | Rozwiązanie w v2.6 |
|---|---|---|
| 1 | **Nazwy API undo kopii** — `vault.trashFile`/`deleteFile` nie istnieją w tej formie (arch m1, sec M1, **QA B1/BLOCKER**) | §3.2 krok 4c + §6: wzorzec `deleteNote` (`board-file-writer.ts:131-143`) — `app.fileManager.trashFile` z runtime-checkiem `typeof === 'function'` → fallback `app.vault.delete` **z jawnym disclosure bezkoszowego kasowania**; źródła `obsidian.d.ts:2796,6476` (§10) |
| 2 | **Resume (b) niewbiegający** — recompute z vaulta koliduje z własnymi kopiami (arch M1, sec M5, QA M1) | D15 v2.6: idempotentność **sterowana journalsesyjnym** — kopia w `copies[]` = reuse/no-op, D6 tylko dla nieodnotowanych; journal **akumuluje** tę samą akcję → jedno Undo cofa całość |
| 3 | **Komórka (c)+None = decyzja produktowa** sprzeczna z werdyktem „zero decyzji" (arch M3, QA M2, UX MINOR-4) | §7.17: **no-op dla shared** — aplikacja D1 („None = zero ruszanych plików"); helper copy §4.1 mówi, że konsolidacja wymaga struktury ≠ None |
| 4 | **Przerwanie partii przy gate OFF** odsyła do zablokowanych kontrolek (UX MAJOR-1, arch m4) | D5 v2.6 + §4 + §4.1: notice przerwania **uwarunkowany gate** (`notice.operation.interrupted.gate`) + **trwały wskaźnik** w wierszu Undo; „kontrolki wracają do dostępu" tylko przy gate włączonym |
| 5 | **Undo (b): kolejność i straże** — ryzyko martwego linku i zżółknięcia tablicy (arch M4, sec M4, QA N2) | §3.2 krok 4 / §6: `linkRewrites[]` → **walidacja oryginału** (rezolucja + exact string `to` w body) → kopie; kopie zmodyfikowane **zostają** + notice o osieroceniu |
| 6 | **Obwiednia rewrite'u** nieokreślona — wzmianki inline, aliasy, kotwice, linki właściciela (arch M2, sec M3) | §3.2 krok 3: wyłącznie dopasowania `parseBoardLinks`; alias/kotwice/markery/raw zachowane; wszystkie wystąpienia; `vault.process` + re-weryfikacja linii; **jawny zakres** w spec/copy |
| 7 | **Semantyka mtime + mocki** — `journal.at` vs czas per kopia; w mocku brak primitivum (sec M2, QA M3, arch m2) | D12: `copies[].createdAt`; §3.2 krok 4d: `mtime` > `createdAt` → trzymaj, **każda wątpliwość = trzymaj**; §7 pkt 9: primitivum mtime/stat w mocku + oracle + seam failure-injection + nazwany test rewrite'u |
| 8 | **Sesyjność undo nieskomunikowana** (sec m2, UX MINOR-2) | §1 („sesyjny journal in-memory") + §4.1 `settings.undo.desc` („kept until you close Obsidian") |

**Findings pojedyncze:**

- **arch m3** — dziedzina właściciela: „wśród tabli **linkujących** do notatki", nie wszystkie tablice w vault (§3.2 krok 1).
- **arch m5** — macierz §7.17 wiersz (b): doprecyzowane właściciel / nie-właściciel per komórka (§7.17).
- **arch m6** — mapowanie amendantu na kontrakt: `board-file-format.md:47-49,57` + komentarz `types.ts:4-6` (§7 pkt 8).
- **sec m1** — persystencja dropdownów vs komentarz `types.ts:4-6`: wzorzec `saveData` + walidacja przy wczytaniu (D12, §5; amendant §7 pkt 8).
- **sec m3** — brak notki o override'ach rundy #6: write-ahead (Q2 rundy #5) unieważniony przez journal sesyjny; Model A zastępuje auto-rollback (notka §11.3).
- **UX MAJOR-2** — sam ulotny notice nie wystarcza: **trwały wskaźnik** przerwania + notice action-aware (§4, §4.1).
- **UX MAJOR-3** — niejasny sens „Run it again": resume akumuluje journal, jedno Undo obejmuje całą skumulowaną operację (D15).
- **UX MAJOR-4** — **cykl życia kopii**: przeżywają restart aplikacji i zmianę strategii; brak ścieżki cleanup w tej iteracji (§3.2 edge cases, §4.1 `copy.desc`, §8).
- **UX MINOR-1** — owner wording (b): „The first board keeps the original…" (§4.1).
- **UX MINOR-3** — copy dialogu kolizji: pojedynczy przykład („Example:" zamiast „Examples:") (§4.1).
- **QA N1** — identyczne basename'y tablic: sufiks kwalifikowany nazwą folderu-rodzica (§3.2 krok 2).
- **QA N3** — fixture multi-board w test-vault: informacyjnie — tylko jeśli kiedyś E2E (b)/(c) (§7 pkt 9).

**Werdykt rundy #6 (integracja v2.6):** wszystkie BLOCKER/MAJOR i minor zamknięte w miejscu; **0 findingsów otwartych, 0 nowych decyzji produktowych**. Raport **jest gotowy do `/speckit-specify` w stopie „zero decyzji produktowych"**; pozostałe punkty (§9 „Nadal otwarte") to zadania wykonawcze fazy spec/impl. Dalej wg decyzji właściciela: **jednorazowy build mocka Figmy** (Q8) na spięte copy (§4); ewentualna runda #7 — decyzja właściciela.

### 11.6. Runda #7 — przeglądy v2.7 i integracja v2.8 (rejestr)

Pięć niezależnych przeglądów read-only raportu v2.7: **UX (APPROVE**, 5 MINOR), **security (NEEDS-FIX**, 1 MAJOR + 4 MINOR), **architekt (NEEDS-FIX**, 1 MAJOR + 3 MINOR), **UI designer (NEEDS-FIX**, 1 MAJOR + 4 MINOR — artefakty Figma, nie sam raport), **QA (NEEDS-FIX**, 3 MAJOR + 10 MINOR). Integracja = v2.8. Dominantą rundy nie były poprawki punktowe, tylko **dwie decyzje właściciela**, które przesunęły cały rdzeń safety:

| # | Decyzja / motyw | Rozwiązanie w v2.8 |
|---|---|---|
| 1 | **Sprzeczne semantyki undo dla (b)** (security/arch: undo kopii „trzyma link na zmodyfikowanej kopii" kłóciło się z inwersją `linkRewrites[]`; owner: „przetestuj najpierw zaimplementowane systemy plików") | **Opcja 1 właściciela: Undo zdjęte w całości** — D4/D12 odwołane; §6 przepisane na resume bezstanowe; środek ostrożności = raport końcowy `dialog.report.*` (`z → na` per plik) + idempotentny re-run; wiersz Undo zdjęty z czterech stanów Figmy (mock `356:1690` nietknięty — read-only) |
| 2 | **QA MAJOR 3 / D2** — reguła prefiksów nie rozstrzygała, który typ wygrywa przy `E - X` na story | **Pin właściciela: typ w `usm-object` rozstrzyga, prefiks to opcjonalna ozdobna nawigacja** — algorytm D2 v2.8 (strip dowolnego znanego prefiksu z mapy → prefiks typu notatki wg presetu; Undefined = bez prefiksu); komórka testowa §7.9 |
| 3 | **QA MAJOR 2** — enum powodów skipów bez konkretnych stringów | Cztery klucze `dialog.skipped.reason.*` w §4.1 (broken link / source vanished / target occupied / folder collision) — potrzebne we wszystkich strategiach |
| 4 | **QA MAJOR 1** — mechanika `filled[]`/straż undo wypełnień | Martwa razem z Undo (brak inwersji); **ocala się część forward:** semantyka wypełniania slotów (który slot per typ, wartość, relacja do D14) → zadanie fazy spec (§9, amendant D8) |
| 5 | **UI designer — pakiet jakości Figma** (runda #7, właściciel zatwierdził) | Naniesione + screenshot-verified: halo stroke z CTA zdjęte (`399:3749`/`399:3757`); brakujący 12. wariant Disabled×CTA (`408:4071`, opacity 0.7) w secie `204:462`; wiersz przycisków dialogu `394:2302` jednorodne 33px (padding CTA 8.5/8.5); `394:2301` layoutWrap WRAP + 22.5px góra; `394:2289` minHeight 100; `394:2288` scrim opacity 0.34; osierocony klon `408:4063` usunięty. **Lista kolizji w modalu i trzy mocki (przerwanie z wskaźnikiem sekcji, no-boards, finalny raport) → §9, odłożone** (decyzja właściciela) |
| 6 | **QA MINOR 4–13** | Naprawione w miejscu: 4 (§4 prose: licznik copy tylko dla b), 5 (klucz `settings.multiboard.option.copy.rewrite.desc` — jedyny przeżywalny string security follow-up; `notice.copy.orphaned`/`notice.delete.permanent`/`notice.resume.overwritten` martwe bez Undo), 6 (format sufiksu kwalifikowanego `folder - tablica` + przykład, §3.2 krok 2), 7 (resume (b): reuse po oczekiwanej ścieżce — bezstanowo, §3.2/§6), 8 (martwe — undo przerwania), 9 (pochodne liczników per run, §4.1), 10 ((b)+None doprecyzowane — dopisek v2.8 pod macierzą §7.17), 11 (pisownia folderów = preset, §7.3), 12 (determinizm planisty, §7.2), 13 (luka mapy testów: ripple `tests/integration/inline-rename.test.ts` + komórki D2/skip-reasons, §7.9) |

**Werdykt rundy #7 (integracja v2.8):** wszystkie MAJOR zamknięte (decyzjami właściciela lub w miejscu); MINOR naprawione lub jawnie odłożone do §9 (lista kolizji, trzy mocki — spójnie z decision właściciela). Raport **pozostaje gotowy do `/speckit-specify` w stopie „zero decyzji produktowych"** — v2.8 zamyka dwie decyzje właściciela (bez Undo; pin D2) i nie otwiera nowych. Artefakty Figma (cztery stany build, dialog `394:2287`, sec `204:462`) zsynchronizowane z copy v2.8 w tej samej sesji — **v2.9 korekta (runda #8): „zsynchronizowane" znaczy copy nowych wierszy; ukryte węzły Undo w stanach są ukryte, nie usunięte (zbiorcze usunięcie odłożone — §11.7); stan 3 `392:1602` = placeholder „reserved"**; panel `356:1690` i mastery nietknięte.

### 11.7. Runda #8 — przeglądy po v2.8 i integracja v2.9 (rejestr)

Pięć niezależnych przeglądów read-only raportu v2.8 (architekt, security, UX, QA, UI designer): **wszystkie NEEDS-FIX, 0 BLOCKER.** Tematy zbieżne między lensami: brakującej drugiej linii helpera (b) w stanie 4 Figmy (potwierdzone przez 3 lensy — domknięte w v2.9), dryf guidelines ↔ pre-spec (4 lensy — naniesione w `board-file-ui-guidelines.md`), „trwały wskaźnik" bez notki o sesyjności, zmiana presetów między przerwaniem a resume, niejednoznaczna semantyka `broken-link` vs `source-vanished` (QA: nakładające się wyzwalacze = nie-testowalny oracle), brak drugiej linii helpera w Figmie i fałszywy claim fixture E2E.

**Decyzje właściciela (runda #8):**

| # | Decyzja | Rozwiązanie w v2.9 |
|---|---|---|
| 1 | **Przerwana partia emituje częściowy raport** `dialog.report.*` (lista zmian tej partii per plik) | §1 (inwariant per-run), §4.1 (emisja + format wiersza), §6 (reguła emisji) |
| 2 | **`broken-link` zscalony z `source-vanished`** — jeden fakt (plik zniknął), jedna etykieta | §4.1: trzy powody skipów; licznik liczy pliki; §5/§6/§7.9: jedna asercja zamiast dwóch mylących |
| 3 | **Gate bez zmian logiki** — fail-closed przy braku klucza `alwaysUpdateLinks` zostaje; fałszywe ostrzeżenie na świeżym vault zaakceptowane (copy może być łagodniejsze) | D5 bez zmian; odnotowane tutaj |
| 4 | **Kolejność przycisków dialogów = Obsidian-native** — [Cancel] [CTA po prawej]; zweryfikowane w `obsidian.asar` 1.14.5 (`addCancelButton()` → `addButton(…setCta()…)` + `setInitialFocus()` na CTA); repoński `ConfirmModal` (akcja first, Cancel last) nie jest wzorcem tych dialogów | D6 + §4.1: świadoma decyzja (odstępstwo od `ConfirmModal`); mock `394:2318` już zgodny; guidelines §3 |
| 5 | **Ukryte węzły** (stare wiersze Undo: `397:2602/2603/2762`, `397:2901/2902/3061`, `397:3200/3201/3360`, `397:3499/3500/3679`) — usunięcie zbiorczo przy najbliższej sesji porządkowej, nie teraz | §4 (hide-not-delete), §9 (na liście otwartych), §11.6 (korekta claimu) |

**Findings rundy #8 domknięte w v2.9 w miejscu:** brakująca linia `settings.multiboard.option.copy.rewrite.desc` w stanie 4 Figmy (grupa `397:3659`); model celu preflight/resume vs mid-execution (§6); re-check celu per move — TOCTOU (§5); notka sesyjności wskaźnika (§4/§5/§4.1); `settings.interrupted.desc` bez wariantu gate → reuse `notice.operation.interrupted.gate` (UX MINOR-5, §4); `dialog.skipped.*` brakujące w inwentarzu mocka i §9 (UX MINOR-7, §4/§9); fałszywy claim fixture E2E — `S4.md` ma synonimy PL, realne luki: brak tablicy linkującej do S4 i brak aliasu (§7.5); cytaty `board-view.ts:1509-1513` → `1174-1178`, debounce `2072-2083` → definicja `:207` + call site, `constitution.md:84` → `83` (§5/§7/§10); wiszące odesłania E1/E4 → D6/D2 (§5/§7); ślad `linkRewrites[]` (§7.8); pkt 15 zastąpiony pkt 17 (§7); strzałka v2.8 do wpisu Q2 (§9); pełna lista placeholderów §4.1; kanoniczny przykład notice §4; dryf guidelines (12 wariantów Button, Disabled×CTA `408:4071`, brak stroke'u na CTA/Hover, nazwa stanu 3, parenthetical mocka `356:1690`, kolejność przycisków) → `board-file-ui-guidelines.md`.

**Werdykt rundy #8 (integracja v2.9):** wszystkie findingi MAJOR/MINOR zamknięte decyzjami właściciela lub w miejscu; **0 decyzji produktowych otwartych** — raport pozostaje gotowy do `/speckit-specify` w stopie „zero decyzji produktowych". QA-owa weryfikacja mostka Figmy padła w połowie audytu — pakiet §11.6 pkt 5 zweryfikowany przez UI designera zamiast QA.