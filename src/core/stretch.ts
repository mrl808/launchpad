/** Zmiana tempa bez zmiany wysokości (WSOLA). `speed` 2 = dwa razy szybciej. Kanały przesuwają się razem. */
export function stretch(l: Float32Array, r: Float32Array | null, rate: number, speed: number): { l: Float32Array; r: Float32Array | null } {
  const half = Math.round(rate * 0.02), seek = Math.round(rate * 0.012), n = Math.max(1, Math.round(l.length / speed));
  if (Math.abs(speed - 1) < 1e-4 || l.length < half * 4) return { l, r };
  const L = new Float32Array(n), R = r && new Float32Array(n);
  const mono = r ? l.map((x, i) => x + r[i]) : l;
  const win = Float32Array.from({ length: half * 2 }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / half));
  let prev = 0;
  for (let k = 0, o = 0; o < n; k++, o += half) {
    let pos = Math.round(k * half * speed);
    if (k) {
      // szukamy miejsca, które najlepiej przedłuża poprzedni kawałek
      const want = prev + half;
      let best = -Infinity, at = pos;
      for (let d = -seek; d <= seek; d += 4) {
        const from = pos + d;
        if (from < 0 || from + half > l.length || want + half > l.length) continue;
        let s = 0, e = 1e-6;
        for (let i = 0; i < half; i += 6) { const x = mono[from + i]; s += x * mono[want + i]; e += x * x; }
        s /= Math.sqrt(e);
        if (s > best) { best = s; at = from; }
      }
      pos = at;
    }
    for (let i = 0; i < half * 2 && o + i < n; i++) {
      // pierwszy kawałek zaczyna się od razu, żeby nie zmiękczyć uderzenia
      const g = k === 0 && i < half ? 1 : win[i], from = pos + i;
      if (from >= l.length) break;
      L[o + i] += l[from] * g; if (R) R[o + i] += r![from] * g;
    }
    prev = pos;
  }
  return { l: L, r: R };
}
