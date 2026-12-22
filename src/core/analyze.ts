/** Analiza nagrania: uderzenia, tempo, barwa. Bez przeglądarki, więc da się ją testować. */
export interface Envelope { hz: number; hit: Float32Array; low: Float32Array; mid: Float32Array; high: Float32Array }

/** Energia w trzech pasmach co 10 ms oraz jej nagłe przyrosty, czyli „uderzenia”. */
export function envelope(l: Float32Array, r: Float32Array | null, rate: number): Envelope {
  const hop = Math.round(rate / 100), n = Math.max(1, Math.floor(l.length / hop));
  const low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n), hit = new Float32Array(n);
  const kl = 1 - Math.exp((-6.2832 * 180) / rate), kh = 1 - Math.exp((-6.2832 * 2500) / rate);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    let sl = 0, sm = 0, sh = 0;
    for (let k = i * hop; k < (i + 1) * hop; k++) {
      const x = r ? (l[k] + r[k]) / 2 : l[k];
      a += kl * (x - a); b += kh * (x - b);
      sl += a * a; sm += (b - a) * (b - a); sh += (x - b) * (x - b);
    }
    low[i] = Math.sqrt(sl / hop); mid[i] = Math.sqrt(sm / hop); high[i] = Math.sqrt(sh / hop);
  }
  const g = (x: number) => Math.log(1 + 60 * x);
  // porównanie z chwilą o 20 ms wcześniejszą łapie też łagodniejsze ataki
  for (let i = 0; i < n; i++) for (const e of [low, mid, high]) hit[i] += Math.max(0, g(e[i]) - g(e[i - 2] ?? 0));
  return { hz: rate / hop, hit, low, mid, high };
}

/** Miejsca uderzeń w sekundach; `sens` 0..1 to czułość. */
export function findHits(e: Envelope, sens = 0.5): number[] {
  const { hit, hz } = e, out: number[] = [], w = Math.round(hz * 0.25), max = hit.reduce((a, b) => Math.max(a, b), 0);
  let last = -Infinity;
  for (let i = 0; i < hit.length; i++) {
    let sum = 0, n = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(hit.length - 1, i + w); k++) { sum += hit[k]; n++; }
    const need = (sum / n) * (3 - 2 * sens) + max * (0.22 - 0.2 * sens);
    if (hit[i] > need && hit[i] >= (hit[i - 1] ?? 0) && hit[i] > (hit[i + 1] ?? 0) && i - last > hz * 0.06) { out.push(Math.max(0, i - 1) / hz); last = i; }
  }
  return out;
}

/** Stałe tempo i położenie pierwszego uderzenia. */
export function findTempo(e: Envelope): { bpm: number; offset: number } {
  const { hit, hz } = e, n = hit.length;
  if (n < hz * 2) return { bpm: 120, offset: 0 };
  const mean = hit.reduce((a, b) => a + b, 0) / n, x = hit.map((v) => v - mean);
  // zgrubnie: autokorelacja, z lekką przewagą zwykłych temp
  const corr = (lag: number) => { const k = Math.floor(lag), f = lag - k; let s = 0; for (let i = 0; i + k + 1 < n; i++) s += x[i] * (x[i + k] * (1 - f) + x[i + k + 1] * f); return s / (n - k); };
  const rough: { bpm: number; s: number }[] = [];
  for (let b = 65; b < 190; b += 1) { const lag = (60 * hz) / b; rough.push({ bpm: b, s: (corr(lag) + 0.6 * corr(lag * 2) + 0.4 * corr(lag * 4)) * Math.exp(-0.5 * (Math.log2(b / 118) / 0.75) ** 2) }); }
  const peaks = rough.filter((r, i) => r.s > 0 && r.s >= (rough[i - 1]?.s ?? 0) && r.s >= (rough[i + 1]?.s ?? 0)).sort((x, y) => y.s - x.s).slice(0, 5);
  // dokładnie: grzebień przez całe nagranie, razem z przesunięciem
  const comb = (b: number, from: number) => { const p = (60 * hz) / b; let s = 0, c = 0; for (let t = from; t < n - 1; t += p) { const k = Math.floor(t), f = t - k; s += hit[k] * (1 - f) + hit[k + 1] * f; c++; } return s / c; };
  const scan = (from: number, to: number, step: number) => {
    let top = -Infinity, at = { bpm: from, offset: 0, s: 0 };
    for (let b = from; b <= to + 1e-9; b += step) for (let o = 0; o < (60 * hz) / b; o++) { const s = comb(b, o); if (s > top) { top = s; at = { bpm: b, offset: o / hz, s }; } }
    return at;
  };
  // 116 i 174 BPM mają podobną autokorelację; dopiero siatka przez całe nagranie pokazuje, które tempo naprawdę trafia w dźwięki
  let r = { bpm: 120, offset: 0, s: 0 }, best = 0;
  for (const k of peaks) { const c = scan(k.bpm - 1.5, k.bpm + 1.5, 0.1); if (k.s * c.s > best) { best = k.s * c.s; r = c; } }
  // co drugie uderzenie zawsze trafia mocniej, więc bardzo wolne tempo to zwykle połowa właściwego
  if (r.bpm < 80) r = scan(r.bpm * 2 - 0.2, r.bpm * 2 + 0.2, 0.1);
  r = scan(r.bpm - 0.1, r.bpm + 0.1, 0.01);
  // tempo studyjne to zwykle liczba całkowita; zaokrąglamy, gdy różnica nie przesunie końca o więcej niż 30 ms
  const whole = Math.round(r.bpm), drift = (Math.abs(whole - r.bpm) / r.bpm) * (n / hz);
  if (drift < 0.03 || Math.abs(whole - r.bpm) < 0.021) r = scan(whole, whole, 1);
  const out = { bpm: Math.round(r.bpm * 100) / 100, offset: Math.max(0, r.offset - 1 / hz) };
  // żywe granie nie trzyma siatki, więc pierwsze uderzenie bierzemy ze śledzenia
  const live = follow(e, out.bpm);
  return better(e, live, steady(e, out.bpm, out.offset)) ? { bpm: out.bpm, offset: live[0] } : out;
}

const steady = (e: Envelope, bpm: number, offset: number) => { const out: number[] = []; for (let i = 0, t = offset; t < e.hit.length / e.hz - 0.05; t = offset + (++i * 60) / bpm) out.push(t); return out; };
/** Uderzenia względem otoczenia, żeby ciche fragmenty liczyły się tak samo jak głośne. */
function local(e: Envelope): Float32Array {
  const { hit, hz } = e, n = hit.length, w = Math.round(hz * 2), out = new Float32Array(n), sum = new Float64Array(n + 1), sq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { sum[i + 1] = sum[i] + hit[i]; sq[i + 1] = sq[i] + hit[i] * hit[i]; }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w), b = Math.min(n, i + w), m = (sum[b] - sum[a]) / (b - a), d = Math.sqrt(Math.max(0, (sq[b] - sq[a]) / (b - a) - m * m));
    out[i] = Math.min(4, (hit[i] - m) / (d + 0.02));
  }
  return out;
}
/** Śledzi uderzenia wykonawcy: każde w podobnym odstępie od poprzedniego, ale tam, gdzie coś słychać. `from` przypina pierwsze. */
function follow(e: Envelope, bpm: number, from?: number): number[] {
  const { hz } = e, x = local(e), n = x.length, period = (60 * hz) / bpm, start = from === undefined ? 0 : Math.min(n - 1, Math.round(from * hz) + 1);
  const score = new Float32Array(n), prev = new Int32Array(n).fill(-1), lo = Math.round(period * 0.7), hi = Math.round(period * 1.4);
  const cost = Float32Array.from({ length: hi + 1 }, (_, k) => (k < lo ? 0 : 150 * Math.log(k / period) ** 2));
  for (let i = start; i < n; i++) {
    // bez przypięcia ścieżka może zacząć się w dowolnym miejscu pierwszych dwóch uderzeń
    let top = from === undefined ? (i < 2 * period ? 0 : -1e9) : i === start ? 0 : -1e9, at = -1;
    for (let k = lo; k <= hi && i - k >= start; k++) { const s = score[i - k] - cost[k]; if (s > top) { top = s; at = i - k; } }
    score[i] = top + (x[i] + 0.5 * Math.max(x[i - 1] ?? 0, x[i + 1] ?? 0)) / 1.5; prev[i] = at;
  }
  let end = Math.max(start, n - Math.round(period));
  for (let i = end; i < n; i++) if (score[i] > score[end]) end = i;
  const out: number[] = [];
  for (let i = end; i >= 0; i = prev[i]) out.push(Math.max(0, i - 1) / hz);
  return out.reverse();
}
/** Czy `a` trafia w dźwięki wyraźnie częściej niż `b`. */
function better(e: Envelope, a: number[], b: number[]): boolean {
  const x = local(e), mean = (l: number[]) => { let s = 0; for (const t of l) { const i = Math.round(t * e.hz) + 1; s += Math.max(x[i - 1] ?? 0, x[i] ?? 0, x[i + 1] ?? 0); } return s / Math.max(1, l.length); };
  return a.length > 3 && mean(a) > mean(b) * 1.25 + 0.1;
}
/** Uderzenia do cięcia: równa siatka, a gdy nagranie wyraźnie od niej odpływa, to ślad wykonawcy. */
export function findBeats(e: Envelope, bpm: number, offset: number): number[] {
  const grid = steady(e, bpm, offset), live = follow(e, bpm, offset);
  return better(e, live, grid) ? live : grid;
}
