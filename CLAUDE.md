# Launchpad Studio

Na początku pracy przeczytaj `STATUS.md`: ustalenia, stan i lista „Do zrobienia”. Opis funkcji i budowy kodu jest w `README.md`.
Gdy użytkownik prosi ogólnie o pracę nad projektem, streść stan i zacznij od pierwszego punktu, który da się wykonać.
Po większej zmianie zaktualizuj `STATUS.md`.

- Rozmowa po polsku. Teksty interfejsu w kodzie po angielsku przez `t('…')`, tłumaczenia (pl, de, fr, ja) w `src/core/dict.ts`.
- Docelowy sprzęt: Launchpad Mini MK2 (tylko czerwone i zielone diody), Windows, ASIO.
- `src/engine/dsp.ts` nie może używać API przeglądarki ani Node: działa w AudioWorklet i w procesie ASIO.
- Przed commitem: `npm test` i `npm run check`. Testy przeglądarkowe opisuje `STATUS.md`.
