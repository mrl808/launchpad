# Launchpad Studio

Granie na padach, pętle, sekwencer, nauka utworów i kolejka utworów na Novation Launchpad.
Działa jako aplikacja Windows (także przez **ASIO**) oraz w Chrome i Edge.

Projekt wyrósł z [temamagic/launchpad](https://github.com/temamagic/launchpad).

## Uruchomienie

**Aplikacja Windows:** pobierz `Launchpad-Studio-Windows` z ostatniego udanego przebiegu w zakładce *Actions*.
W środku jest instalator i wersja przenośna. Pliki nie są podpisane, więc Windows może wyświetlić ostrzeżenie.

**Ze źródeł** (Node.js 22+):

```
npm install
npm run dev      # przeglądarka
npm run app      # aplikacja
npm run dist     # instalator .exe (na Windowsie)
```

## Przyciski Launchpada

| Górny rząd | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| | Graj/wstrzymaj | Nagraj pętlę | Następny utwór | Stop | Pady | Sekwencer | Klawisze | Mikser |

Prawa kolumna (A–H): strona padów, w sekwencerze kroki (A–D) i wzory (E–H), w klawiszach brzmienie, w mikserze wyciszenie kanału.

## Utwory

| Format | Co wczytuje |
|---|---|
| UniPack `.zip` | paczki do UniPada: dźwięki, światła, strony i autoodtwarzanie |
| MIDI `.mid` | wybrana ścieżka trafia na pady, reszta gra jako podkład |
| MP3, WAV, OGG, FLAC | nagranie samo tnie się na pady, dostaje kolory i partię do grania |
| `.lpad` | projekt zapisany w tym programie (zip z `project.json` i samplami) |

**Słuchaj** odtwarza całość ze światłami. **Ucz się grać** podświetla kolejne pady i czeka, aż je zagrasz.
Trudność (*Łatwo, Średnio, Trudno*) wybiera się przed importem MP3 i MIDI, a potem można ją zmienić w zakładce *Utwór* albo *Nauka*.
Plik zapisuje się przyciskiem ze strzałką w dół: projekt, MP3, WAV albo UniPack.

Wbudowane utwory to uproszczone aranżacje dzieł z domeny publicznej oraz własne demo.

## Gdzie co jest

- **Pady**: granie. Obok karty *Pad* (dźwięk, cięcie na pady, dopasowanie tempa), *Światła* (malowanie na ekranie lub Launchpadzie) i *Pętle, efekty*.
- **Utwór**: oś czasu z edycją nut, dogrywanie, powtarzany fragment, układanie wzorów sekwencera.
- **Sekwencer**: wzory i głośność kroku. **Klawisze**: granie melodii, także z klawiatury MIDI. **Mikser**: kanały.
- **Gry**: pamięć, łapanie światła, gaszenie świateł i pokazy świateł.
- **Ucz się grać** (na dole): czekanie na gracza lub nie, powtarzanie fragmentu, równość gry i historia wyników.

## ASIO

*Ustawienia → Wyszukaj sterowniki ASIO*, potem wybierz urządzenie. Potrzebny jest sterownik ASIO karty dźwiękowej albo ASIO4ALL.
Tam też wybiera się wejście karty do nagrywania sampli.
Trzaski oznaczają, że trzeba zwiększyć bufor lub zapas.

## Obsługiwane urządzenia

- Launchpad, Launchpad S, Launchpad Mini MK1/MK2: diody czerwone i zielone, inne kolory są przybliżane
- Launchpad Mini MK3, Launchpad X, Launchpad MK2: pełne kolory (niesprawdzone na sprzęcie)
- Launchpad Pro i Pro MK3: siatka 8×8, górny rząd i prawa kolumna (niesprawdzone na sprzęcie)
- dowolna klawiatura MIDI

## Budowa

- `src/engine`: silnik dźwięku bez zależności od przeglądarki. Ten sam kod działa w AudioWorklet i w procesie ASIO (`electron/engine-host.ts`).
- `src/midi/launchpad.ts`: protokoły urządzeń
- `src/core`: projekty, import, utwory, pętle, sekwencer
- `src/ui`: interfejs (Svelte)
- `src/core/dict.ts`: tłumaczenia; kluczem jest tekst angielski z `t('…')`. Język wybiera się w ustawieniach, domyślny to angielski

- `src/core/analyze.ts`, `autosong.ts`: tempo i cięcie nagrań; `render.ts`: eksport dźwięku bez grania na żywo
- `build/icon.png`: ikona programu, wyrenderowana z `public/icon.svg`

Testy: `npm test`, typy: `npm run check`. Licencja: GPLv3.
