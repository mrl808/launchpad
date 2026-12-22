import { DICT } from './dict';

export const LANGS = { en: 'English', pl: 'Polski', de: 'Deutsch', fr: 'Français', ja: '日本語' } as const;
export type Lang = keyof typeof LANGS;
const COLUMN = { pl: 0, de: 1, fr: 2, ja: 3 } as const;

const memory = () => (typeof localStorage === 'undefined' ? undefined : localStorage);
const saved = memory()?.getItem('lang');
let current = $state<Lang>(saved && Object.hasOwn(LANGS, saved) ? (saved as Lang) : 'en');

export const lang = (): Lang => current;
export function setLang(l: Lang): void { current = l; memory()?.setItem('lang', l); }

const find = (en: string) => (Object.hasOwn(DICT, en) ? DICT[en] : undefined);
/** Kluczem jest tekst angielski; bez tłumaczenia wraca on sam. `{0}`, `{1}` to kolejne wartości. */
export function t(en: string, ...values: (string | number)[]): string {
  const s = current === 'en' ? en : find(en)?.[COLUMN[current]] ?? en;
  return values.length ? s.replace(/\{(\d)\}/g, (_, i) => String(values[+i])) : s;
}
/** Nuta B po polsku i niemiecku nazywa się H. */
export const letter = (n: string): string => (n === 'B' && (current === 'pl' || current === 'de') ? 'H' : n);
/** Nazwy zapisane w projekcie: tłumaczy tylko domyślne, na przykład „Channel 3”, „Kick” albo nuty. */
export function tn(name: string): string {
  const m = /^(Channel|Loop|Track|Bass|Chord) (\S+)$/.exec(name);
  return (m ? `${t(m[1])} ${m[2]}` : t(name)).replace(/(^| )B(-?\d)$/, (_, a, b) => a + letter('B') + b);
}
export const bars = (n: number): string => (n === 1 ? t('1 bar') : current === 'pl' && n > 4 ? `${n} taktów` : t('{0} bars', n));
/** Błędy powstają po angielsku, a tłumaczymy je dopiero przy pokazaniu. */
export function message(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e);
  if (s.includes('disconnected or the sample rate changed')) return t('The card was disconnected or its settings changed');
  const m = /^(Device not found|The plugin did not load): (.*)$/s.exec(s);
  return m ? `${t(m[1])}: ${m[2]}` : t(s);
}
