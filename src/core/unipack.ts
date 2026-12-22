import { cell, newPad, newProject, padCell, padKey, type LedAnim, type PadSound, type Project, type SongEvent } from './types';
import { PALETTE } from './palette';
import { hueColor } from './midi';
import { t as tr } from './i18n.svelte';

export interface Imported { project: Project; files: Map<string, Uint8Array>; warnings: string[] }

/** UTF-8 lub UTF-16 z BOM, a starsze koreańskie paczki są w CP949. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('euc-kr').decode(b); }
}
const lines = (b: Uint8Array) => decodeText(b).split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean);
const int = (s: string | undefined) => (s !== undefined && /^[+-]?\d+$/.test(s) && Math.abs(Number(s)) < 2 ** 31 ? Number(s) : NaN);
const nfc = (s: string) => s.normalize('NFC');

/** Okrągłe przyciski „mc 1–32”: góra, prawa, dół, lewa. Mamy górę i prawą stronę. */
function roundCell(n: number): number | null {
  if (n >= 1 && n <= 8) return cell(0, n - 1);
  if (n >= 9 && n <= 16) return cell(n - 8, 8);
  return null;
}

/** Czyta UniPack (UniPad): info, sounds/, keySound, keyLED/, autoPlay. */
export function readUnipack(entries: Record<string, Uint8Array>, fallback: string): Imported {
  const paths = Object.keys(entries);
  const infoPath = paths.filter((p) => /(^|\/)info$/i.test(p)).sort((a, b) => a.length - b.length)[0];
  if (!infoPath) throw new Error('The archive has no “info” file, so it is not a UniPack');
  const root = infoPath.slice(0, -4);
  const find = (name: string) => paths.find((p) => p.toLowerCase() === (root + name).toLowerCase());
  const warnings: string[] = [];
  const info: Record<string, string> = {};
  for (const l of lines(entries[infoPath])) { const i = l.indexOf('='); if (i > 0) info[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
  const chains = Math.min(24, Math.max(1, int(info.chain) || 1));
  if (int(info.buttonx) > 8 || int(info.buttony) > 8) warnings.push(tr('The pack\'s grid is larger than 8×8, some pads were skipped'));
  const rows = Math.min(8, int(info.buttonx) || 8), cols = Math.min(8, int(info.buttony) || 8);
  const project = newProject({ title: info.title || fallback, author: info.producername || '', source: 'unipack', pages: Math.max(8, chains) });
  const files = new Map<string, Uint8Array>();
  const bad = { sound: 0, led: 0, auto: 0, missing: new Set<string>() };

  const soundRoot = (root + 'sounds/').toLowerCase();
  // nazwa dokładna, potem ta sama w innym zapisie Unicode, na końcu bez rozróżniania wielkości liter
  const exact = new Map<string, string>(), canon = new Map<string, string>(), folded = new Map<string, string>();
  for (const p of paths.filter((p) => p.toLowerCase().startsWith(soundRoot) && !p.endsWith('/')).sort()) {
    const n = p.slice(soundRoot.length);
    exact.set(n, p);
    if (!canon.has(nfc(n))) canon.set(nfc(n), p);
    if (!folded.has(nfc(n).toLowerCase())) folded.set(nfc(n).toLowerCase(), p);
  }
  const findSound = (name: string) => {
    const n = name.replace(/\\/g, '/').split('/').filter((x) => x && x !== '.').join('/');
    return exact.get(n) ?? canon.get(nfc(n)) ?? folded.get(nfc(n).toLowerCase());
  };
  const pos = (c: string, x: string, y: string): [number, number, number] | null => {
    const v = [int(c) - 1, int(x) - 1, int(y) - 1] as [number, number, number];
    return v[0] >= 0 && v[0] < chains && v[1] >= 0 && v[1] < rows && v[2] >= 0 && v[2] < cols ? v : null;
  };

  const ks = find('keySound');
  if (!ks) throw new Error('The pack has no “keySound” file');
  for (const l of lines(entries[ks])) {
    // nazwa pliku może zawierać spacje, więc liczby na końcu odcinamy osobno
    const m = /^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(l);
    const at = m && pos(m[1], m[2], m[3]);
    if (!m || !at) { bad.sound++; continue; }
    let name = m[4], loop = 1, worm = 0;
    if (!findSound(name)) {
      const e = /^(.+?)\s+([+-]?\d+)(?:\s+([+-]?\d+)(?:\s.*)?)?$/.exec(name);
      if (e) { name = e[1]; loop = int(e[2]); if (e[3]) worm = int(e[3]); }
    }
    if (Number.isNaN(loop + worm)) { bad.sound++; continue; }
    const path = findSound(name);
    if (!path) { bad.missing.add(name); continue; }
    const id = `${project.id}/${path.slice(soundRoot.length)}`;
    files.set(id, entries[path]);
    project.samples[id] = name;
    const key = padKey(...at);
    const pad = (project.pads[key] ??= newPad({ name: name.replace(/\.\w+$/, '').split('/').pop()!, color: hueColor((at[0] * 47 + 30) % 360) }));
    const s: PadSound = { kind: 'sample', id };
    // 0 = bez końca, n = tyle razy, a wartości ujemne UniPad gra raz
    if (loop >= 0 && loop !== 1) s.loop = loop;
    // 0 = bez zmiany strony, a numer spoza paczki oznacza najbliższą stronę
    if (worm !== 0) s.wormhole = Math.max(0, Math.min(worm - 1, chains - 1));
    pad.sounds.push(s);
  }

  const ledRoot = (root + 'keyLED/').toLowerCase();
  const ledFiles = paths.filter((p) => p.toLowerCase().startsWith(ledRoot) && !p.endsWith('/'))
    .map((p) => ({ p, k: nfc(p.slice(ledRoot.length)).toLowerCase() })).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
  for (const { p, k } of ledFiles) {
    const [c, x, y, lp] = k.trim().split(/\s+/);
    const at = pos(c, x, y);
    if (!at || int(lp) < 0) { bad.led++; continue; }
    const anim: LedAnim = { loop: Number.isNaN(int(lp)) ? 1 : int(lp), length: 0, steps: [] };
    // ujemne opóźnienie skraca następne, ale nie cofa zdarzeń
    let t = 0, sum = 0;
    for (const l of lines(entries[p])) {
      const w = l.split(/\s+/);
      const cmd = w[0].toLowerCase();
      if (cmd === 'delay' || cmd === 'd') { const d = int(w[1]); if (Number.isNaN(d)) bad.led++; else { sum += d; t = Math.max(t, sum / 1000); } continue; }
      if (cmd === 'chain' || cmd === 'c') { const n = int(w[1]); if (Number.isNaN(n)) bad.led++; else anim.steps.push({ t, cell: -1, color: null, page: Math.max(0, Math.min(n - 1, chains - 1)) }); continue; }
      if (!['on', 'o', 'off', 'f'].includes(cmd)) { bad.led++; continue; }
      let where: number | null, rest: string[];
      if (w[1] === 'l') continue; // logo: nie ma go na siatce
      if (w[1] === 'mc' || w[1] === '*' || int(w[1]) === 0) { where = roundCell(int(w[2])); rest = w.slice(3); if (where === null) continue; }
      else {
        const r = int(w[1]) - 1, k = int(w[2]) - 1;
        if (!(r >= 0 && r < 8 && k >= 0 && k < 8)) { bad.led++; continue; }
        where = padCell(r, k); rest = w.slice(3);
      }
      if (cmd === 'off' || cmd === 'f') { anim.steps.push({ t, cell: where, color: null }); continue; }
      let color: string | undefined;
      if (rest[0] === 'auto' || rest[0] === 'a') color = PALETTE[int(rest[1])];
      else if (/^[0-9a-f]{1,6}$/i.test(rest[0] ?? '')) color = '#' + rest[0].padStart(6, '0').toLowerCase();
      if (color) anim.steps.push({ t, cell: where, color }); else bad.led++;
    }
    anim.length = t;
    (project.leds[padKey(...at)] ??= []).push(anim);
  }

  const auto = find('autoPlay');
  if (auto) {
    // czas w ms: `sum` to suma opóźnień, a `t` nigdy się nie cofa
    let sum = 0, t = 0, page = 0;
    const song: SongEvent[] = [{ t: 0, type: 'page', page: 0, r: 0, c: 0 }];
    const count = new Map<string, number>();
    const held = new Map<number, number>();
    /** Dźwięk ze zmianą strony przełącza ją 100 ms po naciśnięciu. */
    let switches: { due: number; page: number }[] = [];
    const turn = (n: number) => { page = n; count.clear(); song.push({ t: t / 1000, type: 'page', page, r: 0, c: 0 }); };
    for (const l of lines(entries[auto])) {
      const w = l.split(/\s+/);
      const cmd = w[0].toLowerCase();
      if (cmd === 'delay' || cmd === 'd') {
        const d = int(w[1]);
        if (Number.isNaN(d)) { bad.auto++; continue; }
        const end = sum + d;
        while (d > 0 && switches.length && switches[0].due <= end) { const s = switches.shift()!; t = Math.max(t, s.due); turn(s.page); }
        sum = end; t = Math.max(t, sum);
      } else if (cmd === 'chain' || cmd === 'c') { const n = int(w[1]) - 1; if (n >= 0 && n < chains) { switches = []; turn(n); } else bad.auto++; }
      else if (['on', 'o', 'off', 'f', 'touch', 't'].includes(cmd)) {
        const at = pos(String(page + 1), w[1], w[2]);
        if (!at) { bad.auto++; continue; }
        const e = { t: t / 1000, r: at[1], c: at[2] }, spot = at[1] * 8 + at[2];
        const press = !['off', 'f'].includes(cmd);
        if (press) { song.push({ ...e, type: 'on', page }); held.set(spot, page); }
        // puszczenie dotyczy strony, na której pad naciśnięto
        if (cmd !== 'on' && cmd !== 'o') { song.push({ ...e, type: 'off', page: held.get(spot) ?? page }); held.delete(spot); }
        if (press) {
          const k = padKey(...at), list = project.pads[k]?.sounds ?? [], n = count.get(k) ?? 0;
          count.set(k, n + 1);
          const s = list[n % (list.length || 1)];
          if (s?.kind === 'sample' && s.wormhole !== undefined) switches.push({ due: t + 100, page: s.wormhole });
        }
      } else bad.auto++;
    }
    // zaległa zmiana strony i cisza na końcu należą do utworu
    if (switches.length) turn(switches.at(-1)!.page);
    else if (song.length > 1 && t / 1000 > song.at(-1)!.t) turn(page);
    if (song.length > 1) project.song = song;
  }
  if (bad.missing.size) warnings.push(tr('Missing sound files: {0}', bad.missing.size));
  if (bad.sound + bad.led + bad.auto) warnings.push(tr('Unreadable lines skipped: {0}', bad.sound + bad.led + bad.auto));
  if (!project.song.length) warnings.push(tr('The pack has no auto play, you can play it by hand'));
  return { project, files, warnings };
}
