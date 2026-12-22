import type { SongEvent } from './types';
import { padKey } from './types';

/** `reset`: przed krokiem utwór wybrał stronę, więc jej pady zaczynają od pierwszego dźwięku. */
export interface PracticeStep { t: number; page: number; keys: string[]; reset?: boolean }
/** Łączy nuty zaczynające się niemal równocześnie w jeden krok do zagrania. */
export function practiceSteps(song: SongEvent[], window = 0.045): PracticeStep[] {
  const out: PracticeStep[] = [];
  let reset = false;
  for (const e of song) {
    if (e.type === 'page') reset = out.length > 0;
    if (e.type !== 'on') continue;
    const last = out.at(-1);
    const key = padKey(e.page, e.r, e.c);
    if (last && e.t - last.t <= window && last.page === e.page) { if (!last.keys.includes(key)) last.keys.push(key); }
    else out.push({ t: e.t, page: e.page, keys: [key], ...(reset && { reset }) });
    reset = false;
  }
  return out;
}
/** `missed`: nuty, których nie zagrano na czas (tylko bez czekania). `late` i `early` to wyczucie czasu. */
export interface Score { hits: number; wrong: number; missed: number; combo: number; best: number; total: number; perfect: number; good: number; early: number; late: number }
export const newScore = (total: number): Score => ({ hits: 0, wrong: 0, missed: 0, combo: 0, best: 0, total, perfect: 0, good: 0, early: 0, late: 0 });
export const accuracy = (s: Score) => (s.hits + s.wrong + s.missed ? Math.round((100 * s.hits) / (s.hits + s.wrong + s.missed)) : 100);
export type Grade = 'perfect' | 'good' | 'early' | 'late';
/** Ocena trafienia po błędzie w sekundach; ujemny to za wcześnie. */
export const grade = (err: number): Grade => (Math.abs(err) <= 0.06 ? 'perfect' : Math.abs(err) <= 0.13 ? 'good' : err < 0 ? 'early' : 'late');
/** Równość gry: 100% to same trafienia w punkt. */
export function timing(s: Score): number | null { const n = s.perfect + s.good + s.early + s.late; return n ? Math.round((100 * (s.perfect + s.good * 0.7 + (s.early + s.late) * 0.2)) / n) : null; }
export interface Result { at: number; accuracy: number; timing: number | null; speed: number; part: boolean }

/** Zdarzenia zapętlone na odcinku beatów [from, to). */
export function loopWindow<T extends { b: number }>(events: T[], beats: number, from: number, to: number): { e: T; at: number }[] {
  const out: { e: T; at: number }[] = [];
  for (const e of events) {
    let at = Math.ceil((from - e.b) / beats - 1e-9) * beats + e.b;
    for (; at < to - 1e-9; at += beats) if (at >= from - 1e-9) out.push({ e, at });
  }
  return out.sort((a, b) => a.at - b.at);
}
