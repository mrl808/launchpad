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
export interface Score { hits: number; wrong: number; combo: number; best: number; total: number }
export const accuracy = (s: Score) => (s.hits + s.wrong ? Math.round((100 * s.hits) / (s.hits + s.wrong)) : 100);

/** Zdarzenia zapętlone na odcinku beatów [from, to). */
export function loopWindow<T extends { b: number }>(events: T[], beats: number, from: number, to: number): { e: T; at: number }[] {
  const out: { e: T; at: number }[] = [];
  for (const e of events) {
    let at = Math.ceil((from - e.b) / beats - 1e-9) * beats + e.b;
    for (; at < to - 1e-9; at += beats) if (at >= from - 1e-9) out.push({ e, at });
  }
  return out.sort((a, b) => a.at - b.at);
}
