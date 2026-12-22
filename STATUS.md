# Status projektu (22.12.2026)

Gałąź robocza: `claude/ecstatic-gates-vg0nyz`. Nie jest scalona z `master` i nie ma pull requesta.
Opis funkcji i budowy kodu: `README.md`.

## Ustalenia z użytkownikiem

- Sprzęt: „chyba” Launchpad Mini MK2 (diody czerwono-zielone), do potwierdzenia.
- System: Windows, dźwięk przez ASIO. Interfejs i rozmowa po polsku.
- Użytkownik zgodził się na publikację wersji 1.0.0 w Releases (repozytorium jest publiczne).

## Zrobione

- Przepisanie na TypeScript, Svelte i Electron, z własnym silnikiem dźwięku.
- Pady, pętle, sekwencer, klawisze, mikser, efekty, edytor padów, nagrywanie (utwór, mikrofon, WAV).
- Import UniPack, MIDI i `.lpad`, 9 wbudowanych utworów, tryb nauki, kolejka.
- Wyjście ASIO/WASAPI w osobnym procesie.
- GitHub Actions buduje pliki `.exe`. Udany przebieg z commita `208f8d2`:
  https://github.com/mrl808/launchpad/actions/runs/51008957341 (artefakt wygasa 22.03.2027).

## Do zrobienia

1. **Wydanie 1.0.0.** Tag `v1.0.0`, pliki `Setup` i `Portable` z artefaktu powyżej. Poprzednia sesja dostała 403:
   „Creating, editing, or deleting releases is not permitted for this session type”, a pobranie artefaktu blokowała sieć
   (`productionresultssa7.blob.core.windows.net`). Jeśli nowa sesja ma to samo, wydanie publikuje użytkownik ręcznie:
   https://github.com/mrl808/launchpad/releases/new?tag=v1.0.0
2. **Test na prawdziwym sprzęcie**, najlepiej przed wydaniem:
   - czy program uruchamia się na Windowsie i wykrywa Launchpada,
   - czy przyciski i kolory zgadzają się z ekranem, w tym górny rząd i prawy przycisk G,
   - czy miganie działa,
   - czy ASIO gra i przy jakim buforze nie trzeszczy.
3. **Test prawdziwych paczek UniPack.** Dokumentacja unipad.io była zablokowana, format odtworzono z wyników wyszukiwania i wiedzy ogólnej.
   Do sprawdzenia: znaczenie `loop`, numeracja `mc`, kolejność `x`/`y`.
4. Decyzja o scaleniu z `master`.

## Znane ograniczenia

- Brak nagrywania z wejścia ASIO: mikrofon idzie przez zwykłe wejście systemu.
- UniPack: pomijane są światła logo oraz okrągłe przyciski z dołu i lewej strony, a siatka jest ograniczona do 8×8.
- Launchpad Mini MK3, X i MK2 (duży) są zaprogramowane z pamięci protokołu i niesprawdzone. Launchpad Pro nie jest obsługiwany.
- Pliki `.exe` nie są podpisane.
- Zmiana czegokolwiek w utworze wbudowanym (także głośności w mikserze) tworzy kopię „(moja wersja)”.

## Pomysły na później

Gry i animacje świetlne, eksport utworu do WAV bez grania na żywo, układanie utworu z kilku wzorów sekwencera, ikona programu, praca offline w przeglądarce.

## Testy

```
npm test                       # testy jednostkowe
npm run check                  # typy
npm run build:electron         # potrzebne przed testami poniżej
node tests/e2e/asio-host.cjs   # proces ASIO z atrapą sterownika
npx vite preview --port 4173   # w osobnym terminalu, potem:
node tests/e2e/app.cjs         # cały scenariusz z udawanym Launchpadem (wymaga playwright)
node tests/e2e/take.cjs        # nagranie i odtworzenie utworu
```
