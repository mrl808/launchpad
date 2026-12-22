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
| `.lpad` | projekt zapisany w tym programie (zip z `project.json` i samplami) |

**Słuchaj** odtwarza całość ze światłami. **Ucz się grać** podświetla kolejne pady i czeka, aż je zagrasz.
Wbudowane utwory to uproszczone aranżacje dzieł z domeny publicznej oraz własne demo.

## ASIO

*Ustawienia → Wyszukaj sterowniki ASIO*, potem wybierz urządzenie. Potrzebny jest sterownik ASIO karty dźwiękowej albo ASIO4ALL.
Trzaski oznaczają, że trzeba zwiększyć bufor lub zapas.

## Obsługiwane urządzenia

- Launchpad, Launchpad S, Launchpad Mini MK1/MK2: diody czerwone i zielone, inne kolory są przybliżane
- Launchpad Mini MK3, Launchpad X, Launchpad MK2: pełne kolory (niesprawdzone na sprzęcie)

## Budowa

- `src/engine`: silnik dźwięku bez zależności od przeglądarki. Ten sam kod działa w AudioWorklet i w procesie ASIO (`electron/engine-host.ts`).
- `src/midi/launchpad.ts`: protokoły urządzeń
- `src/core`: projekty, import, utwory, pętle, sekwencer
- `src/ui`: interfejs (Svelte)
- `src/core/dict.ts`: tłumaczenia; kluczem jest tekst angielski z `t('…')`. Język wybiera się w ustawieniach, domyślny to angielski

Testy: `npm test`, typy: `npm run check`. Licencja: GPLv3.
