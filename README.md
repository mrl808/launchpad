# Launchpad Studio

Granie na padach, pętle, sekwencer, nauka utworów i kolejka utworów na Novation Launchpad.
Działa na Windowsie (także przez **ASIO**), Linuksie i Macu oraz w Chrome i Edge.

## Uruchomienie

Programy są w [Releases](https://github.com/mrl808/launchpad-studio/releases):

| System | Plik | Instalacja |
|---|---|---|
| Windows | `Setup-….exe` albo `Portable-….exe` | uruchom; przenośna wersja nie wymaga instalacji |
| Ubuntu, Debian | `….deb` | `sudo apt install ./Launchpad-Studio-….deb` |
| Arch, Manjaro | `….pacman` | `sudo pacman -U Launchpad-Studio-….pacman` |
| inny Linux | `….AppImage` | nadaj prawo uruchamiania i otwórz |
| Mac z Apple Silicon | `…-arm64.dmg` | przeciągnij do *Aplikacji* |
| Mac z Intelem | `…-x64.dmg` | przeciągnij do *Aplikacji* |

Pliki nie są podpisane płatnym certyfikatem. Windows może pokazać ostrzeżenie. Mac za pierwszym razem zablokuje program:
otwórz *Ustawienia systemowe → Prywatność i ochrona* i kliknij *Otwórz mimo to*.
ASIO jest tylko na Windowsie. Na Macu można wybrać kartę przez Core Audio, na Linuksie dowolne wyjście systemu.

Program z instalatora odinstalujesz w Windows: *Ustawienia → Aplikacje → Zainstalowane aplikacje → Launchpad Studio*.
Twoje utwory zostają na dysku, więc wrócą po ponownej instalacji. Wersję przenośną wystarczy usunąć.

**Ze źródeł** (Node.js 22+):

```
npm install
npm run dev      # przeglądarka
npm run app      # aplikacja
npm run build:vst  # wtyczki VST3, tylko Windows: CMake i Visual Studio z C++; bez tego program działa bez wtyczek
npm run dist     # instalator .exe (na Windowsie); dist:linux i dist:mac na tamtych systemach
```

## Przyciski Launchpada

| Górny rząd | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| | Graj/wstrzymaj | Nagraj pętlę | Następny utwór | Stop | Pady | Sekwencer | Klawisze | Mikser |

Prawa kolumna (A–H): strona padów, w sekwencerze kroki (A–D) i wzory (E–H), w klawiszach brzmienie, w mikserze wyciszenie kanału.

## Granie bez Launchpada

- **Dotyk i mysz:** przycisk pełnego ekranu nad padami zostawia same pady, można grać kilkoma palcami. Wychodzi się krzyżykiem albo Esc.
- **Klawiatura:** `1–8`, `Q–I`, `A–K`, `Z–,` to dolne cztery rzędy, a z przytrzymanym Shiftem (albo Caps Lockiem) górne cztery.
- **Wygląd:** w ustawieniach są trzy skórki (szkło, mat, płaskie), rozmiar padów i podpisy klawiszy.

Gdy Launchpad jest podłączony, a program go nie widzi, użyj przycisku ponownego łączenia na górnym pasku.
*Ustawienia → Sprawdź Launchpada* zapala wszystkie diody i pokazuje, które przyciski dochodzą do programu.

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
- **Gry**: pamięć, łapanie światła, gaszenie świateł, platformówka z przewijanym poziomem, spadające klocki, ping-pong z komputerem, wąż i pokazy świateł.
  Prawa kolumna Launchpada (A–G) wybiera grę. W platformówce i klockach dwa dolne rzędy to ruch w lewo i w prawo, a pady wyżej skok albo obrót (lewa połowa) i zrzut (prawa).
- **Ucz się grać** (na dole): czekanie na gracza lub nie, powtarzanie fragmentu, równość gry i historia wyników.

## ASIO

*Ustawienia → Graj przez → Sterownik ASIO*; karty wyszukują się same. Potrzebny jest sterownik ASIO karty dźwiękowej albo ASIO4ALL.
Bez ASIO zostaje domyślna karta systemu albo wybrana karta przez WASAPI. *Sprawdź dźwięk* gra trzy tony: z lewej, z prawej i ze środka.
Panelu samego sterownika program nie otwiera, bo biblioteka dźwięku tego nie udostępnia.
Tam też wybiera się wejście karty do nagrywania sampli.
Trzaski oznaczają, że trzeba zwiększyć bufor lub zapas.

## Wtyczki VST3 (Windows)

W widoku *Klawisze* dodaje się instrumenty, a w widoku *Mikser* efekty: na wybrany kanał albo na *Wszystko*.
*Szukaj wtyczek* przegląda standardowe katalogi VST3, *Inny katalog…* dodaje własny. *Otwórz* pokazuje okno wtyczki.
Instrument z wtyczki można potem wybrać także jako dźwięk pada. Ustawienia wtyczek zapisują się w projekcie i grają też w eksporcie.

- Wtyczki grają tylko przez wybraną kartę (Windows albo ASIO), nie przez domyślne wyjście systemu.
- Projekt nie zawiera samych wtyczek. Na komputerze bez nich instrument zastępuje pianino, a efekt jest pomijany.
- Nie ma obsługi VST2 ani wyrównywania opóźnień wtyczek.

## Obsługiwane urządzenia

- Launchpad, Launchpad S, Launchpad Mini MK1/MK2: diody czerwone i zielone, inne kolory są przybliżane
- Launchpad Mini MK3, Launchpad X, Launchpad MK2: pełne kolory (niesprawdzone na sprzęcie)
- Launchpad Pro i Pro MK3: siatka 8×8, górny rząd i prawa kolumna (niesprawdzone na sprzęcie)
- dowolna klawiatura MIDI

## Wersje i aktualizacje

Numer wersji jest w jednym miejscu, w `package.json`. Pokazują go ekran startowy i *Ustawienia → O programie*.
Wersje `0.x` są testowe, `1.0.0` będzie pierwszą sprawdzoną na sprzęcie. Nowa wersja:

1. Opisz zmiany na górze `CHANGELOG.md` pod nagłówkiem `## Unreleased`.
2. `npm version patch` (poprawki, 0.9.0 → 0.9.1) albo `npm version minor` (nowe funkcje, 0.9.0 → 0.10.0).
   Polecenie uruchamia testy, wpisuje numer i datę do `CHANGELOG.md` i tworzy commit.
3. Wyślij zmiany na `master` (tag utworzy wydanie). Na GitHubie wybierz *Actions → Programy (Windows, Linux, Mac) → Run workflow*,
   zaznacz publikację i uruchom. Po udanych testach pliki same trafią do *Releases*. Bez zaznaczenia nic się nie publikuje.

Program sprawdza wydania przy starcie i po kliknięciu *Ustawienia → Sprawdź aktualizacje*. Gdy przy starcie jest nowa wersja, pyta:
*Tak*, *Później* (zapyta przy następnym starcie) albo *Nie pytaj ponownie* (przywrócisz to w ustawieniach). Wersja z instalatora aktualizuje się sama
po zgodzie, tak samo AppImage. Wersja przenośna, `.deb`, `.pacman` i Mac otwierają stronę pobierania. Bez wyższego numeru wersji i pliku `latest.yml` aktualizacja się nie pojawi.

## Budowa

- `src/engine`: silnik dźwięku bez zależności od przeglądarki. Ten sam kod działa w AudioWorklet i w procesie ASIO (`electron/engine-host.ts`).
- `src/midi/launchpad.ts`: protokoły urządzeń
- `src/core`: projekty, import, utwory, pętle, sekwencer
- `src/ui`: interfejs (Svelte)
- `src/core/dict.ts`: tłumaczenia; kluczem jest tekst angielski z `t('…')`. Język wybiera się w ustawieniach, domyślny to angielski
- `src/core/analyze.ts`, `autosong.ts`: tempo i cięcie nagrań; `render.ts`: eksport dźwięku bez grania na żywo
- `src/core/background.ts`, `worker.ts`: osobny wątek dla analizy nagrań i eksportu, żeby okno się nie zacinało. Kod wątku nie może importować plików `.svelte.ts`
- `native/vst-host.cpp`: gospodarz wtyczek VST3 (moduł Node); `electron/vst.ts` używa go w procesie dźwięku i w `render-host.ts` (eksport), `vst-scan.ts` czyta każdą wtyczkę w osobnym procesie
- `tools/sounds.py`: robi nagrane instrumenty i perkusję (`public/samples/inst`, `kit`) oraz tabelę `src/engine/zones.json`
- `build/icon.png`: ikona programu, wyrenderowana z `public/icon.svg`
- `index.html`: ekran startowy, zdejmuje go `src/main.ts`
- `tests/smoke.mjs`: próba gotowego programu na każdym systemie (okno, import i eksport w osobnym wątku, Web MIDI, dźwięk)
- `tests/windows-install.ps1`: próba instalacji, uruchomienia i odinstalowania na Windowsie w GitHub Actions

Testy: `npm test`, typy: `npm run check`.

## Pochodzenie i licencja

Początkiem był [temamagic/launchpad](https://github.com/temamagic/launchpad) (2023), prosty launchpad w przeglądarce.
Launchpad Studio rozwija się od tamtej pory osobno. Autorzy pierwszej wersji są w historii zmian.

Nagrane instrumenty i perkusja pochodzą z bibliotek na licencji CC0: [VCSL](https://github.com/sgossner/VCSL),
Virtuosity Drums i zestawów Karoryfer Samples. Wtyczki obsługuje [VST 3 SDK](https://github.com/steinbergmedia/vst3sdk) (MIT).
VST jest znakiem towarowym Steinberg Media Technologies GmbH.

Licencja: GPLv3, taka sama jak w pierwowzorze. Logo i nazwa [Binary Drift Interactive](https://binarydrift.org/) (`public/binarydrift.webp`) należą do studia i nie są objęte tą licencją.
