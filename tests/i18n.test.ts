import { afterEach, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { DICT } from '../src/core/dict';
import { bars, lang, message, setLang, t, tn } from '../src/core/i18n.svelte';
import { INST_NAMES } from '../src/ui/names';
import { KIT_NAMES } from '../src/engine/drums';
import { newProject } from '../src/core/types';

afterEach(() => setLang('en'));
it('każdy tekst z kodu ma tłumaczenie', () => {
  const src = [...readdirSync('src/ui').map((f) => 'src/ui/' + f), ...readdirSync('src/core').map((f) => 'src/core/' + f), 'src/engine/client.ts'].map((f) => readFileSync(f, 'utf8')).join('\n');
  const keys = [...src.matchAll(/(?:\b(?:t|tr)|new Error)\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
  expect(keys.length).toBeGreaterThan(200);
  expect([...new Set(keys)].filter((k) => !(k in DICT) && !['missing', 'Bad note: '].includes(k))).toEqual([]);
});
it('tłumaczenia są pełne i mają te same miejsca na wartości', () => {
  const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
  for (const [en, row] of Object.entries(DICT)) for (const s of row) { expect(s, en).not.toBe(''); expect(slots(s), `${en} → ${s}`).toBe(slots(en)); }
});
it('domyślnie angielski, a domyślne nazwy z projektu idą za językiem', () => {
  expect(lang()).toBe('en');
  expect([tn('Channel 3'), tn('B4'), t('Undo')]).toEqual(['Channel 3', 'B4', 'Undo']);
  setLang('pl');
  expect(newProject().channels.map((c) => tn(c.name)).slice(4)).toEqual(['Kanał 5', 'Podkład', 'Sekwencer', 'Klawisze']);
  expect([tn('Bass B2'), tn('Moje B'), tn(KIT_NAMES.kick), tn(INST_NAMES[0])]).toEqual(['Bas H2', 'Moje B', 'Stopa', 'Pianino']);
  expect([1, 2, 8].map(bars)).toEqual(['1 takt', '2 takty', '8 taktów']);
  expect(message(new Error('Device not found: X'))).toBe('Nie znaleziono urządzenia: X');
  setLang('ja');
  expect(t('Page {0}', 'A')).toBe('ページ A');
});
