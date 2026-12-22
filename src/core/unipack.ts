import { zip, strToU8, type AsyncZippable } from 'fflate';
import { cell, newPad, newProject, padCell, padKey, parseKey, type LedAnim, type Pad, type PadSound, type Project, type SongEvent } from './types';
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

export interface UnipackAudio {
  /** plik źródłowy, jeśli pad gra go bez żadnych zmian */
  original(s: PadSound): Promise<{ bytes: Uint8Array; ext: string } | null>;
  /** dźwięk pada policzony silnikiem; `hold` to czas trzymania w sekundach */
  render(pad: Pad, s: PadSound, hold: number): Promise<Uint8Array>;
  /** podkład i ułożone wzory jako jeden plik albo null */
  backing(): Promise<Uint8Array | null>;
}
const plain = (p: Pad) => p.volume === 1 && !p.pan && !p.pitch && p.start === 0 && p.end === 1 && !p.reverse && !p.attack;

/** Zapis paczki dla UniPada: info, keySound, sounds/, keyLED/ i autoPlay. */
export async function exportUnipack(p: Project, title: string, audio: UnipackAudio, progress: (x: number) => void = () => {}): Promise<{ zip: Uint8Array; warnings: string[] }> {
  const z: AsyncZippable = {}, warnings: string[] = [];
  const keys = Object.keys(p.pads).filter((k) => p.pads[k].sounds.length).sort((a, b) => { const x = parseKey(a), y = parseKey(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  const start = p.song.find((e) => e.type === 'on')?.page ?? 0;
  const chains = Math.min(24, 1 + Math.max(0, start, ...keys.map((k) => parseKey(k)[0]), ...Object.keys(p.leds).map((k) => parseKey(k)[0])));
  if (chains > 8) warnings.push(tr('UniPad shows buttons for 8 pages only'));
  // przeciętny czas trzymania pada w utworze mówi, jak długa ma być nuta syntezatora
  const held = new Map<string, number[]>(), open = new Map<string, number>();
  for (const e of p.song) { const k = padKey(e.page, e.r, e.c); if (e.type === 'on') open.set(k, e.t); else if (e.type === 'off' && open.has(k)) { held.set(k, [...(held.get(k) ?? []), e.t - open.get(k)!]); open.delete(k); } }
  const typical = (k: string) => { const l = (held.get(k) ?? []).sort((a, b) => a - b); return Math.min(8, Math.max(0.15, l[l.length >> 1] ?? 0.6)); };

  const sound: string[] = [], names = new Map<string, string>();
  let done = 0;
  for (const k of keys) {
    const pad = p.pads[k], [pg, r, c] = parseKey(k);
    if (pg >= chains) continue;
    for (const s of pad.sounds) {
      const src = plain(pad) ? await audio.original(s) : null, hold = pad.mode === 'hold' || s.kind === 'synth' ? typical(k) : 0;
      // jednakowe dźwięki trafiają do paczki raz
      const same = JSON.stringify([s.kind === 'sample' ? [s.id, s.bpm] : s, !src && [pad.volume, pad.pan, pad.pitch, pad.start, pad.end, pad.reverse, pad.attack, pad.release, hold.toFixed(1)]]);
      let name = names.get(same);
      if (!name) {
        name = `${String(names.size + 1).padStart(3, '0')}.${src?.ext ?? 'wav'}`;
        z[`sounds/${name}`] = [src?.bytes ?? (await audio.render(pad, s, hold)), { level: src ? 0 : 6 }];
        names.set(same, name);
      }
      const loop = pad.mode === 'loop' ? 0 : s.kind === 'sample' ? s.loop ?? 1 : 1;
      const worm = s.kind === 'sample' && s.wormhole !== undefined ? ` ${s.wormhole + 1}` : '';
      sound.push(`${pg + 1} ${r + 1} ${c + 1} ${name} ${loop}${worm}`);
    }
    progress(++done / (keys.length + 1));
  }
  const auto: string[] = [];
  let ms = 0, page = -1;
  const turn = (n: number) => { auto.push(`chain ${n + 1}`); page = n; };
  const back = await audio.backing();
  if (back) {
    // podkład naciska sam autoodtwarzacz, na wolnym padzie pierwszej strony
    let spot = -1;
    for (let i = 63; i >= 0 && spot < 0; i--) if (!p.pads[padKey(start, i >> 3, i & 7)]?.sounds.length) spot = i;
    if (spot < 0) warnings.push(tr('No free pad for the backing, so it was left out'));
    else {
      z['sounds/backing.wav'] = [back, { level: 6 }];
      sound.push(`${start + 1} ${(spot >> 3) + 1} ${(spot & 7) + 1} backing.wav 1`);
      turn(start); auto.push(`touch ${(spot >> 3) + 1} ${(spot & 7) + 1}`);
    }
  }
  for (const e of p.song) {
    const t = Math.round(e.t * 1000);
    if (e.page >= chains) continue;
    if (e.type === 'off' && e.page !== page) continue; // w UniPadzie puszczenie zawsze dotyczy strony, którą widać
    if (t > ms) { auto.push(`delay ${t - ms}`); ms = t; }
    if (e.type === 'page') turn(e.page);
    else { if (e.page !== page) turn(e.page); auto.push(`${e.type} ${e.r + 1} ${e.c + 1}`); }
  }
  for (const [k, list] of Object.entries(p.leds)) {
    const [pg, r, c] = parseKey(k);
    if (pg >= chains) continue;
    list.forEach((a, i) => {
      const out: string[] = [];
      let at = 0;
      const wait = (t: number) => { const m = Math.round(t * 1000); if (m > at) { out.push(`delay ${m - at}`); at = m; } };
      for (const s of a.steps) {
        wait(s.t);
        if (s.page !== undefined) { out.push(`chain ${s.page + 1}`); continue; }
        const row = Math.floor(s.cell / 9), col = s.cell % 9;
        if (s.cell === 8 || s.cell < 0) continue;
        const where = row === 0 ? `mc ${col + 1}` : col === 8 ? `mc ${row + 8}` : `${row} ${col + 1}`;
        if (s.color === null) out.push(`off ${where}`);
        else { const v = PALETTE.indexOf(s.color.toLowerCase()); out.push(v > 0 ? `on ${where} auto ${v}` : `on ${where} ${s.color.slice(1)}`); }
      }
      wait(a.length);
      z[`keyLED/${pg + 1} ${r + 1} ${c + 1} ${a.loop}${list.length > 1 ? ' ' + String.fromCharCode(97 + i) : ''}`] = strToU8(out.join('\r\n'));
    });
  }
  const line = (s: string) => s.replace(/[\r\n]+/g, ' ');
  z.info = strToU8([`title=${line(title)}`, `producerName=${line(p.author)}`, 'buttonX=8', 'buttonY=8', `chain=${chains}`, 'squareButton=true', 'landscape=true'].join('\r\n'));
  z.keySound = strToU8(sound.join('\r\n'));
  if (p.song.some((e) => e.type === 'on') || back) z.autoPlay = strToU8(auto.join('\r\n'));
  progress(1);
  return { zip: await new Promise((ok, no) => zip(z, (e, r) => (e ? no(e) : ok(r)))), warnings };
}
