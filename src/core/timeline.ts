import type { SongEvent } from './types';

/** Nuta na osi czasu: naciśnięcie razem z puszczeniem. `i` to pierwotna kolejność, ważna przy równym czasie. */
export interface Note { t: number; end: number; page: number; r: number; c: number; i: number }
export interface Turn { t: number; page: number; i: number }
const MIN = 0.02;

export function toNotes(song: SongEvent[]): { notes: Note[]; turns: Turn[] } {
  const notes: Note[] = [], turns: Turn[] = [], open = new Map<string, Note>();
  song.forEach((e, i) => {
    const k = `${e.page}-${e.r}-${e.c}`;
    if (e.type === 'page') turns.push({ t: e.t, page: e.page, i });
    else {
      const o = open.get(k);
      if (o) { o.end = Math.max(o.t + MIN, e.t); open.delete(k); }
      if (e.type === 'on') { const n = { t: e.t, end: e.t + 0.1, page: e.page, r: e.r, c: e.c, i }; notes.push(n); open.set(k, n); }
    }
  });
  return { notes, turns };
}

/** Składa utwór z powrotem. Zmiany stron zostają, a brakujące są dodawane przed nutą z innej strony. */
export function fromNotes(notes: Note[], turns: Turn[]): SongEvent[] {
  type Item = SongEvent & { rank: number; i: number };
  const items: Item[] = turns.map((x) => ({ t: x.t, type: 'page', page: x.page, r: 0, c: 0, rank: 1, i: x.i }));
  for (const n of notes) {
    const at = { page: n.page, r: n.r, c: n.c, i: n.i };
    items.push({ ...at, t: Math.max(0, n.t), type: 'on', rank: 1 }, { ...at, t: Math.max(0, n.t) + Math.max(MIN, n.end - n.t), type: 'off', rank: 0 });
  }
  items.sort((a, b) => a.t - b.t || a.rank - b.rank || a.i - b.i);
  const out: SongEvent[] = [];
  let page = -1;
  for (const { t, type, page: p, r, c } of items) {
    if (type === 'on' && p !== page) out.push({ t, type: 'page', page: p, r: 0, c: 0 });
    if (type !== 'off') page = p;
    out.push({ t, type, page: p, r, c });
  }
  return out;
}

export const snapTo = (t: number, grid: number) => (grid > 0 ? Math.round(t / grid) * grid : t);
