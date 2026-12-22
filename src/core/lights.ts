import type { LedAnim, LedStep } from './types';
import { cell } from './types';

/** Animacja jako klatki do malowania: w pliku są tylko zmiany, a człowiek myśli obrazami. */
export interface Frame { ms: number; cells: (string | null)[]; page?: number }
/** `stay`: po końcu światła zostają zapalone (tak robi UniPad, gdy brakuje „off”). */
export interface Lights { frames: Frame[]; loop: number; stay: boolean }

const empty = (): (string | null)[] => Array<string | null>(81).fill(null);
export const newLights = (): Lights => ({ frames: [{ ms: 200, cells: empty() }], loop: 1, stay: false });

export function toLights(a: LedAnim): Lights {
  const frames: Frame[] = [];
  let state = empty();
  const starts = [...new Set([0, ...a.steps.map((s) => s.t)])].sort((x, y) => x - y);
  let i = 0;
  starts.forEach((t, k) => {
    state = [...state];
    const f: Frame = { ms: Math.round(Math.max(0, (starts[k + 1] ?? a.length) - t) * 1000), cells: state };
    for (; i < a.steps.length && a.steps[i].t <= t; i++) {
      const s = a.steps[i];
      if (s.page !== undefined) f.page = s.page; else if (s.cell >= 0 && s.cell < 81) state[s.cell] = s.color;
    }
    frames.push(f);
  });
  const stay = state.some(Boolean);
  // końcowe zgaszenie jest domyślne, więc nie trzeba osobnej pustej klatki
  if (!stay && frames.length > 1 && frames.at(-1)!.ms === 0 && frames.at(-1)!.page === undefined) frames.pop();
  return { frames, loop: a.loop, stay };
}

export function fromLights(l: Lights): LedAnim {
  const steps: LedStep[] = [];
  let t = 0, state = empty();
  // przy powtarzaniu początek musi zgasić to, co zostało z poprzedniego obiegu
  if (l.stay && l.loop !== 1) state = l.frames.at(-1)!.cells.map((c, i) => (c && !l.frames[0].cells[i] ? c : null));
  for (const f of l.frames) {
    if (f.page !== undefined) steps.push({ t, cell: -1, color: null, page: f.page });
    f.cells.forEach((c, i) => { if (c !== state[i]) steps.push({ t, cell: i, color: c }); });
    state = f.cells; t += f.ms / 1000;
  }
  if (!l.stay) state.forEach((c, i) => { if (c) steps.push({ t, cell: i, color: null }); });
  return { loop: l.loop, length: t, steps };
}

export const PRESETS = ['Ripple', 'Cross', 'Rain', 'Sweep', 'Spiral', 'Sparkle', 'Frame', 'Blink'] as const;
export type Preset = (typeof PRESETS)[number];
/** Gotowe wzory liczone od wskazanego pada; dają zwykłe klatki, które można dalej malować. */
export function preset(kind: Preset, r0: number, c0: number, color: string): Lights {
  const make = (n: number, ms: number, on: (r: number, c: number, i: number) => boolean): Lights => ({
    loop: 1, stay: false,
    frames: Array.from({ length: n }, (_, i) => {
      const cells = empty();
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (on(r, c, i)) cells[cell(r + 1, c)] = color;
      return { ms, cells };
    }).filter((f, i) => i === 0 || f.cells.some(Boolean)),
  });
  const far = Math.max(r0, 7 - r0, c0, 7 - c0);
  switch (kind) {
    case 'Ripple': return make(12, 60, (r, c, i) => Math.round(Math.hypot(r - r0, c - c0)) === i);
    case 'Cross': return make(far + 1, 60, (r, c, i) => (r === r0 || c === c0) && Math.abs(r - r0) + Math.abs(c - c0) === i);
    case 'Rain': return make(12, 80, (r, c, i) => { const d = i - ((c * 5 + 3) % 6) - r; return d === 0 || d === -1; });
    case 'Sweep': return make(8, 60, (_, c, i) => c === i);
    case 'Spiral': {
      const path: number[] = [];
      let r = 0, c = -1, dr = 0, dc = 1;
      for (const n of [8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1]) { for (let i = 0; i < n; i++) { r += dr; c += dc; path.push(r * 8 + c); } [dr, dc] = [dc, -dr]; }
      return make(24, 45, (r, c, i) => { const d = i * 3 - path.indexOf(r * 8 + c); return d >= 0 && d < 9; });
    }
    case 'Sparkle': return make(10, 80, (r, c, i) => ((r * 73 + c * 151 + i * 97 + r * c * 31) >>> 0) % 11 === 0);
    case 'Frame': return make(4, 90, (r, c, i) => Math.min(r, c, 7 - r, 7 - c) === 3 - i);
    case 'Blink': return { ...make(1, 120, () => true), loop: 2, frames: [...make(1, 120, () => true).frames, { ms: 120, cells: empty() }] };
  }
}
