# Status projektu (22.12.2026)

Wersja 0.9.3: 0.9.2 (osobny wątek dla eksportu i analizy nagrań) oraz poprawki ASIO i okna ustawień.
Opis funkcji i budowy kodu: `README.md`.

## Ustalenia z użytkownikiem

- Sprzęt: Launchpad Mini z diodami czerwono-zielonymi, w systemie „Launchpad Mini” (potwierdzone 22.12.2026). W prawym górnym rogu nie ma przycisku.
- System: Windows, dźwięk przez ASIO. Rozmowa po polsku.
- Interfejs: domyślnie angielski, do wyboru polski, niemiecki, francuski i japoński. Kluczami tłumaczeń są teksty angielskie.
- Najpierw wersja testowa 0.9.0 w Releases, 1.0.0 po teście na sprzęcie (repozytorium jest publiczne).

## Zrobione

- Przepisanie na TypeScript, Svelte i Electron, z własnym silnikiem dźwięku.
- Pady, pętle, sekwencer, klawisze, mikser, efekty, edytor padów, nagrywanie (utwór, mikrofon, WAV).
- Import UniPack, MIDI i `.lpad`, 9 wbudowanych utworów, tryb nauki, kolejka.
- Pięć języków (`src/core/i18n.svelte.ts`, `src/core/dict.ts`); `tests/i18n.test.ts` pilnuje, żeby żaden tekst nie został bez tłumaczenia.
- Nowy interfejs: zakładki widoków, odtwarzacz na dole, ukrywana lista utworów, ikony, strzałki na siatce, na telefonie dolne menu.
- Wyjście ASIO/WASAPI w osobnym procesie.
- Studio: import MP3/WAV z automatycznym cięciem i trudnością, trudność MIDI, malowanie świateł, oś czasu, dogrywanie,
  układanie wzorów, eksport MP3/WAV/UniPack, cięcie sampli, dopasowanie tempa, głośność kroku, nagrywanie z wejścia ASIO,
  nauka fragmentami z oceną równości i historią, gry i pokazy, Launchpad Pro, klawiatura MIDI, ikona, aktualizacje.
- Ekran startowy, „O programie” z logo Binary Drift Interactive (z repozytorium `mrl808/binarydriftwebsite`), numerowanie wersji (README, „Wersje i aktualizacje”).
- Pytanie o aktualizację przy starcie, wybór karty (Windows/WASAPI/ASIO), test dźwięku i Launchpada, ponowne łączenie,
  skórki i rozmiar padów, pełny ekran z wielodotykiem, klawiatura na całej siatce (`src/core/keyboard.svelte.ts`).
- GitHub Actions instaluje, uruchamia i odinstalowuje program na Windowsie (`tests/windows-install.ps1`), bez Launchpada i ASIO.
- Wydania testowe: 0.9.0 (tylko Windows) i 0.9.1 (Windows, Linux, Mac): https://github.com/mrl808/launchpad-studio/releases
- Linux (AppImage, `.deb`, `.pacman`) i Mac (arm64, x64): GitHub Actions buduje je i uruchamia (`tests/smoke.mjs`), Arch w kontenerze.
  Na Linuksie nie używamy `audify`: jego `rt_callback` zwalnia pamięć z błędnym rozmiarem i Electron kończy za to proces.
  Program jest w `/opt/launchpad-studio`, bo izolacja Chromium nie działa ze spacją w ścieżce. Wersja arm64 powstaje na Macu z Intelem;
  zadanie `mac-arm` uruchamia ją na Apple Silicon, o ile GitHub ma wolną maszynę. Dla 0.9.1 próba się udała.
- Eksport i analiza nagrań w osobnym wątku (`src/core/background.ts`, `worker.ts`). Eksport MP3 sześciominutowego utworu blokował okno
  łącznie przez 19,6 s, teraz przez 0,15 s (kopiowanie nagrania do wątku); pliki są identyczne co do bajtu. Dopasowanie sampli do tempa
  (`stretch.ts`) i dekodowanie zostały po staremu.

- Wtyczki VST3 na Windowsie (własny moduł C++ w `native/`, bo gotowych do Electrona nie ma). Decyzje: tylko karta WASAPI/ASIO, bo wtyczki
  żyją w procesie dźwięku; projekt przechowuje `cid`, nigdy ścieżkę pliku; wtyczka, która zabije proces, jest wyłączana (*Spróbuj ponownie*).
  Sprawdzone w programie ze źródeł i spakowanym (Addictive Keys, TDR Nova): szukanie, granie, efekt, eksport WAV, powrót po zabiciu procesu.
  Poza programem wczytały się też Kotelnikov, UVI Tape Delay, Revolv, LoudMax, Rhino Reverb i Spectral Compressor.
- Nagrane instrumenty i perkusja (tylko źródła CC0). Biblioteki Cymatics, Loopmasters, Novation i nagrania z Addictive Keys są komercyjne: nie dodawać.
- GitHub Actions: samoczynnie tylko `master`, Mac tylko ręcznie i przy wydaniu (użytkownik nie chce maili o nieudanych budowach).

## Do zrobienia

1. **Zapytać o wydanie 0.9.4.** Gałąź `claude/nice-goodall-dnajn1` scalona do `master` 22.12.2026: poprawka ASIO, wtyczki VST3, nagrane brzmienia, cztery gry,
   nowe adresy, zgoda na skrypty npm. Sprawdzić, czy budowanie na GitHubie (pierwsze z `build:vst`) przeszło. Wydane są 0.9.0–0.9.3.
   Gdy GitHub nie przydzieli Maca („not acquired by Runner”): `gh api -X POST …/runs/{id}/rerun-failed-jobs`.
   Następne wydania tylko na prośbę użytkownika: `npm version patch --no-git-tag-version`, scalenie do `master`,
   workflow `build.yml` z `publish=true`. Wersja 1.0.0 dopiero po udanych testach z punktów 2 i 3.
   Fork odłączony, repozytorium nazywa się od 22.12.2026 `launchpad-studio`. Wersje do 0.9.3 mają stary adres i korzystają
   z przekierowania GitHuba, więc nie zakładać nowego repozytorium o nazwie `launchpad`. Nowe adresy są na `master`, wejdą do następnej wersji.
   Do zmiany opis repozytorium (*About*), nadal jest z pierwowzoru. Z sesji w chmurze się nie da, lokalnie przez `gh repo edit`:
   opis `Launchpad Studio: play, loop, record and learn songs on a Novation Launchpad. MP3, MIDI and UniPack import, ASIO. Windows, Linux, Mac.`,
   strona `https://github.com/mrl808/launchpad-studio/releases`, tematy launchpad, novation, midi, asio, unipack, sequencer, looper, music, electron, svelte.
2. **Test na prawdziwym sprzęcie** (Windows, Launchpad Mini, 22.12.2026): diody, gra, ASIO i aktualizacja 0.9.x → 0.9.3 działają.
   W 0.9.3 kilka zmian karty w panelu sterownika pod rząd (ponad 3 w 20 s) program brał za awarię i przechodził na wyjście systemowe.
   Poprawione na gałęzi i potwierdzone na sprzęcie: awaria to dopiero 5 przerw krótszych niż 2 s, a potem program sam wraca do karty (`recover`, `comeBack` w `app.svelte.ts`).
   Zostało do sprawdzenia:
   - czy przy ASIO nic nie trzeszczy i przy jakim buforze, nagrywanie z wejścia ASIO,
   - klawiatura MIDI i malowanie świateł z Launchpada, miganie,
   Użytkownik przenosi się do VS Code na Windowsie, żeby testować z Claude na miejscu (`npm run app`); pady naciska i słucha sam.
   Lokalnych sampli i nagrań nie dodawać do repozytorium, jest publiczne.
   - wtyczki: okna wtyczek otwierane z programu, opóźnienie i trzaski przez ASIO, brzmienie nowych instrumentów na ucho.
     ASIO4ALL na tym komputerze otwiera się, ale nie odbiera dźwięku (także bez programu), dlatego lokalnie `smoke.mjs` się na nim zatrzymuje.
3. **Test prawdziwej paczki UniPack**, najlepiej tej, której użytkownik chce używać. Format jest już sprawdzony z kodem UniPada (niżej),
   ale żadna prawdziwa paczka nie była jeszcze wczytana.

## Zgodność z UniPadem

Import i odtwarzanie porównano z kodem `kimjisub/unipad-android` i jego zestawem przypadków
(`app/src/test/resources/unipack-conformance/corpus.json`). Najważniejsze zasady pilnuje `tests/unipack.test.ts`.

- `x` to wiersz, `y` to kolumna. `mc` 1–8 to góra, 9–16 prawa strona. `loop` 0 = bez końca, n = n razy, ujemne = raz.
- Światło bez `off` świeci dalej i może je zgasić tylko pad, który je zapalił.
- Dźwięk zmienia stronę po 100 ms. Wybranie strony ustawia jej pady na pierwszy dźwięk.
- Celowa różnica: przy brakującym lub błędnym rozmiarze w `info` UniPad odrzuca paczkę, a my przyjmujemy 8×8 i gramy.

## Znane ograniczenia

- Tłumaczeń na niemiecki, francuski i japoński nie sprawdził nikt, kto mówi w tych językach na co dzień.
- Nowe gry (`src/core/arcade.ts`: skoczek, klocki, ping-pong, wąż) sprawdzono testami i w przeglądarce, nie na Launchpadzie: tempo, czytelność kolorów i wygoda sterowania do oceny.
  Skoczek naśladuje układ pierwszej rundy znanej platformówki. Nazwy, grafika i dźwięki są własne, bo repozytorium jest publiczne.
- Nagrywanie z wejścia ASIO, Launchpad Pro i aktualizacje sprawdzono tylko na atrapach lub w kodzie.
- Import nagrań sprawdzono na 8 prawdziwych utworach (7 z `librosa/data`, 1 od użytkownika: 6 minut, ok. 174 BPM, wykryte jako 87).
  W sześciu cięcia zgadzają się z uderzeniami według librosy w 88–99%, także przy pływającym tempie. Słabo wypada orkiestra
  smyczkowa („Taniec węgierski nr 5”, 43%); w folku z wokalem program i librosa wybierają różne tempo, więc wynik jest niepewny.
  Tnie się całe nagranie, bez rozdzielania instrumentów. Najwyżej 512 padów, więc długie utwory mają rzadsze cięcia.
- UniPack: pomijane są światła logo oraz okrągłe przyciski z dołu i lewej strony, a siatka jest ograniczona do 8×8.
- Launchpad Mini MK3, X i MK2 (duży) są zaprogramowane z pamięci protokołu i niesprawdzone.
- Mac nie ma podpisu Apple (płatne konto), więc nie aktualizuje się sam i wymaga zgody przy pierwszym uruchomieniu.
- Pliki `.exe` nie są podpisane. Potrzebny jest płatny certyfikat w sekretach `CSC_LINK` i `CSC_KEY_PASSWORD`; workflow już je czyta.
- Zmiana czegokolwiek w utworze wbudowanym (także głośności w mikserze) tworzy kopię „(moja wersja)”.

## Pomysły na później

Lepsze cięcie muzyki bez wyraźnych uderzeń, rozdzielanie instrumentów, praca offline w przeglądarce.

## Testy

Od npm 12 skrypty bibliotek wymagają zgody; jest w `package.json` (`allowScripts`, z numerem wersji: po aktualizacji
`audify` lub `esbuild` trzeba ją odnowić). Bez niej nie ma ASIO. Nie używać `npm audit fix --force`: cofa electron-builder do starej wersji.

Testy przeglądarkowe puszczać po kolei: kilka naraz przekracza limity czasu. `npm test` uruchamiać w PowerShellu (w Git Bash gubi `vitest`).

```
npm test                       # testy jednostkowe
npm run check                  # typy
npm run build:electron         # potrzebne przed testami poniżej
npm run build:vst              # gospodarz VST3 (CMake, Visual Studio)
node tests/e2e/vst.mjs         # wtyczki w prawdziwym programie: [instrument] [efekt] [katalog]; EXE=… sprawdza gotowy program
node tests/e2e/asio-host.cjs   # proces ASIO z atrapą sterownika
npx vite preview --port 4173   # w osobnym terminalu, potem:
node tests/e2e/app.cjs         # cały scenariusz z udawanym Launchpadem (wymaga playwright)
node tests/e2e/take.cjs        # nagranie i odtworzenie utworu, klawiatura, zmiana języka
node tests/e2e/studio.cjs      # MP3/WAV, nauka, oś czasu, światła, eksport, gry; argument: katalog na zrzuty
node tests/e2e/settings.cjs    # karta dźwiękowa, testy, ponowne łączenie; argument: katalog na zrzuty
node tests/e2e/pads.cjs        # skórki, rozmiar, pełny ekran, dotyk, klawiatura; argument: katalog na zrzuty
node tests/e2e/update.cjs      # pytanie o aktualizację przy starcie, z udawanym Electronem
```
