import { cell } from '../core/types';

/** Klatka: 81 komórek, 0xRRGGBB, bit 24 = miganie. */
export const FLASH = 1 << 24;
export type Msg = number[];
export interface Device {
  model: string; rgb: boolean; init: Msg[]; exit: Msg[];
  /** komunikaty zmieniające `prev` w `next`; `prev` jest aktualizowane */
  draw(prev: Int32Array, next: Int32Array, blinkOn: boolean): Msg[];
  /** null = nieznany przycisk */
  input(m: Uint8Array): { cell: number; on: boolean } | null;
}

/** Sprowadza dowolny kolor do diod czerwonej i zielonej (0–3). */
export function toRedGreen(rgb: number): [number, number] {
  const r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 20) return [0, 0];
  const v = max < 100 ? 1 : max < 190 ? 2 : 3;
  const dim = Math.max(1, v - 1);
  if (max - min < max * 0.25) return [v, v];
  let h = max === r ? (g - b) / (max - min) : max === g ? 2 + (b - r) / (max - min) : 4 + (r - g) / (max - min);
  h = (h * 60 + 360) % 360;
  if (h < 18 || h >= 320) return [v, 0];
  if (h < 38) return [v, dim === v ? 1 : dim - (v === 3 ? 1 : 0)];
  if (h < 55) return [v, v];
  if (h < 80) return [dim, v];
  if (h < 190) return [0, v];
  // niebieski i fiolet nie istnieją na tym sprzęcie
  return h < 265 ? [0, dim] : [v, dim];
}
const legacyVel = (c: number) => { const [r, g] = toRedGreen(c); return 16 * g + r + (c & FLASH ? 8 : 12); };

/** Launchpad (2009), S, Mini MK1 i Mini MK2: diody czerwono-zielone. */
export function legacy(name: string): Device {
  return {
    model: name, rgb: false,
    // reset, układ X-Y, automatyczne miganie buforami
    init: [[0xb0, 0, 0], [0xb0, 0, 1], [0xb0, 0, 0x28]],
    exit: [[0xb0, 0, 0]],
    draw(prev, next) {
      const changed: number[] = [];
      for (let i = 0; i < 81; i++) if (i !== 8 && prev[i] !== next[i]) changed.push(i);
      if (!changed.length) return [];
      const out: Msg[] = [];
      if (changed.length > 40) {
        // szybkie odświeżenie całości: 2 diody na komunikat, siatka, prawa kolumna, góra
        const order: number[] = [];
        for (let r = 1; r < 9; r++) for (let c = 0; c < 8; c++) order.push(cell(r, c));
        for (let r = 1; r < 9; r++) order.push(cell(r, 8));
        for (let c = 0; c < 8; c++) order.push(cell(0, c));
        for (let i = 0; i < 80; i += 2) out.push([0x92, legacyVel(next[order[i]]), legacyVel(next[order[i + 1]])]);
        out.push([0xb0, 0, 0x28]); // kończy tryb szybki
      } else for (const i of changed) {
        const r = Math.floor(i / 9), c = i % 9;
        out.push(r === 0 ? [0xb0, 104 + c, legacyVel(next[i])] : [0x90, (r - 1) * 16 + c, legacyVel(next[i])]);
      }
      prev.set(next);
      return out;
    },
    input(m) {
      const [s, n, v] = m;
      // 104 to zarówno górny przycisk (CC), jak i prawy przycisk G (nuta)
      if ((s & 0xf0) === 0xb0) return n >= 104 && n <= 111 ? { cell: cell(0, n - 104), on: v > 0 } : null;
      if ((s & 0xf0) !== 0x90 && (s & 0xf0) !== 0x80) return null;
      const r = n >> 4, c = n & 15;
      return r < 8 && c < 9 ? { cell: cell(r + 1, c), on: (s & 0xf0) === 0x90 && v > 0 } : null;
    },
  };
}

function rgbDevice(model: string, id: number, topCC: number, mk2: boolean): Device {
  const sx = (...b: number[]) => [0xf0, 0, 0x20, 0x29, 2, id, ...b, 0xf7];
  const led = (i: number) => { const r = Math.floor(i / 9), c = i % 9; return r === 0 ? topCC + c : (9 - r) * 10 + c + 1; };
  return {
    model, rgb: true,
    init: mk2 ? [sx(0x22, 0), sx(0x0e, 0)] : [sx(0x0e, 1)],
    exit: mk2 ? [sx(0x0e, 0)] : [sx(0x0e, 0)],
    draw(prev, next, blinkOn) {
      const body: number[] = [];
      for (let i = 0; i < 81; i++) {
        const v = next[i] & FLASH ? (blinkOn ? next[i] & 0xffffff : 0) : next[i];
        if (i === 8 || prev[i] === v) continue;
        prev[i] = v;
        const s = mk2 ? 2 : 1;
        if (!mk2) body.push(3);
        body.push(led(i), ((v >> 16) & 255) >> s, ((v >> 8) & 255) >> s, (v & 255) >> s);
      }
      return body.length ? [sx(mk2 ? 0x0b : 3, ...body)] : [];
    },
    input(m) {
      const [s, n, v] = m;
      const k = s & 0xf0;
      if (k === 0xb0 && n >= topCC && n < topCC + 8) return { cell: cell(0, n - topCC), on: v > 0 };
      if (k !== 0x90 && k !== 0x80 && k !== 0xb0) return null;
      const r = 9 - Math.floor(n / 10), c = (n % 10) - 1;
      return r >= 1 && r <= 8 && c >= 0 && c <= 8 ? { cell: cell(r, c), on: k !== 0x80 && v > 0 } : null;
    },
  };
}

/** Pro (2015): układ „Programmer”, numery przycisków jak w MK3, a barwy 0–63. Dodatkowe przyciski z lewej i z dołu są pomijane. */
function pro(): Device {
  const d = rgbDevice('Launchpad Pro', 0x10, 91, true);
  const sx = (...b: number[]) => [0xf0, 0, 0x20, 0x29, 2, 0x10, ...b, 0xf7];
  return { ...d, init: [sx(0x21, 1), sx(0x2c, 3), sx(0x0e, 0)], exit: [sx(0x0e, 0), sx(0x2c, 0)] };
}

/** Rozpoznaje model po nazwie portu MIDI. */
export function identify(name: string): Device | null {
  const n = name.toLowerCase();
  if (/lpminimk3|launchpad mini mk3/.test(n)) return rgbDevice('Launchpad Mini MK3', 0x0d, 91, false);
  if (/lpx|launchpad x/.test(n)) return rgbDevice('Launchpad X', 0x0c, 91, false);
  if (/lppromk3|launchpad pro mk3/.test(n)) return rgbDevice('Launchpad Pro MK3', 0x0e, 91, false);
  if (/launchpad pro/.test(n)) return pro();
  if (/launchpad mk2/.test(n)) return rgbDevice('Launchpad MK2', 0x18, 104, true);
  if (/launchpad/.test(n)) return legacy(/mini/.test(n) ? 'Launchpad Mini' : /launchpad s\b/.test(n) ? 'Launchpad S' : 'Launchpad');
  return null;
}
/**
 * MK3 i X wystawiają dwa porty i tylko drugi służy do sterowania. Windows nazywa go
 * „MIDIIN2 (LPMiniMK3 MIDI)”, a macOS i Linux „… MIDI In/Out” obok „… DAW In/Out”.
 */
export function rankPort(name: string): number {
  if (/daw|live port/i.test(name)) return 2;
  if (/standalone/i.test(name)) return 0;
  // Pro MK3: pierwszy port steruje, drugi to gniazdo DIN, trzeci to DAW
  if (/lppromk3|pro mk3/i.test(name)) return /^midi(in|out)[23]/i.test(name) || /din/i.test(name) ? 2 : 0;
  return /^midi(in|out)2/i.test(name) ? 0 : 1;
}
