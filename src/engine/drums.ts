/** Wbudowany zestaw perkusyjny, liczony przy starcie (bez plików). */
export const KIT = ['kick', 'snare', 'clap', 'hat', 'openhat', 'tom', 'rim', 'cowbell', 'crash', 'shaker'] as const;
export type Drum = (typeof KIT)[number];
export const KIT_NAMES: Record<Drum, string> = { kick: 'Stopa', snare: 'Werbel', clap: 'Klask', hat: 'Hi-hat', openhat: 'Otwarty hat', tom: 'Tom', rim: 'Rim', cowbell: 'Cowbell', crash: 'Crash', shaker: 'Shaker' };

export function renderDrum(d: Drum, sr: number): Float32Array {
  let seed = 12345;
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const len = { kick: 0.45, snare: 0.28, clap: 0.3, hat: 0.07, openhat: 0.4, tom: 0.4, rim: 0.05, cowbell: 0.3, crash: 1.6, shaker: 0.1 }[d];
  const n = Math.floor(len * sr);
  const out = new Float32Array(n);
  let ph = 0, prev = 0, hp = 0;
  const hiss = (c: number) => { const x = noise(); hp = c * (hp + x - prev); prev = x; return hp; };
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const e = (k: number) => Math.exp(-t * k);
    let y = 0;
    switch (d) {
      case 'kick': ph += (48 + 160 * e(38)) / sr; y = Math.sin(ph * 6.2832) * e(8) + noise() * 0.15 * e(300); break;
      case 'snare': ph += (180 + 60 * e(50)) / sr; y = Math.sin(ph * 6.2832) * 0.5 * e(20) + hiss(0.8) * 0.6 * e(17); break;
      case 'clap': { const b = t < 0.033 ? Math.exp(-(t % 0.011) * 260) : Math.exp(-(t - 0.033) * 22); y = hiss(0.7) * b * 0.8; break; }
      case 'hat': y = hiss(0.35) * e(70) * 1.1; break;
      case 'openhat': y = hiss(0.35) * e(11) * 0.9; break;
      case 'shaker': y = hiss(0.4) * Math.sin(Math.PI * Math.min(1, t / len)) * 0.6; break;
      case 'tom': ph += (95 + 70 * e(18)) / sr; y = Math.sin(ph * 6.2832) * e(9) * 0.9; break;
      case 'rim': y = (Math.sin(t * 1700 * 6.2832) + Math.sin(t * 2560 * 6.2832)) * 0.45 * e(110); break;
      case 'cowbell': y = (Math.sign(Math.sin(t * 540 * 6.2832)) + Math.sign(Math.sin(t * 800 * 6.2832))) * 0.22 * e(14); break;
      case 'crash': y = hiss(0.5) * e(3) * 0.6; break;
    }
    out[i] = y * Math.min(1, (n - i) / (0.004 * sr));
  }
  return out;
}
