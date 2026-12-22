import { cell, newPad, newProject, padCell, padKey, type LedAnim, type PadSound, type Project, type SongEvent } from './types';
import { PALETTE } from './palette';
import { hueColor } from './midi';

export interface Imported { project: Project; files: Map<string, Uint8Array>; warnings: string[] }

const text = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^\uFEFF/, '');
const lines = (b: Uint8Array) => text(b).split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean);
const int = (s: string | undefined) => (s !== undefined && /^-?\d+$/.test(s) ? Number(s) : NaN);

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
  if (!infoPath) throw new Error('W archiwum nie ma pliku „info”, więc to nie jest UniPack');
  const root = infoPath.slice(0, -4);
  const find = (name: string) => paths.find((p) => p.toLowerCase() === (root + name).toLowerCase());
  const warnings: string[] = [];
  const info: Record<string, string> = {};
  for (const l of lines(entries[infoPath])) { const i = l.indexOf('='); if (i > 0) info[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }
  const chains = Math.min(24, Math.max(1, int(info.chain) || 1));
  if (int(info.buttonx) > 8 || int(info.buttony) > 8) warnings.push('Paczka ma siatkę większą niż 8×8, część padów pominięto');
  const project = newProject({ title: info.title || fallback, author: info.producername || '', source: 'unipack', pages: Math.max(8, chains) });
  const files = new Map<string, Uint8Array>();
  const bad = { sound: 0, led: 0, auto: 0, missing: new Set<string>() };

  const soundRoot = (root + 'sounds/').toLowerCase();
  const sounds = new Map<string, string>();
  for (const p of paths) if (p.toLowerCase().startsWith(soundRoot) && !p.endsWith('/')) sounds.set(p.slice(soundRoot.length).toLowerCase(), p);
  const pos = (c: string, x: string, y: string): [number, number, number] | null => {
    const v = [int(c) - 1, int(x) - 1, int(y) - 1] as [number, number, number];
    return v[0] >= 0 && v[0] < chains && v[1] >= 0 && v[1] < 8 && v[2] >= 0 && v[2] < 8 ? v : null;
  };

  const ks = find('keySound');
  if (!ks) throw new Error('W paczce brakuje pliku „keySound”');
  for (const l of lines(entries[ks])) {
    // nazwa pliku może zawierać spacje, więc liczby na końcu odcinamy osobno
    const m = /^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(l);
    const at = m && pos(m[1], m[2], m[3]);
    if (!m || !at) { bad.sound++; continue; }
    let name = m[4], loop = 1, worm: number | undefined;
    if (!sounds.has(name.toLowerCase())) {
      const e = /^(.+?)\s+(-?\d+)(?:\s+(-?\d+))?$/.exec(name);
      if (e) { name = e[1]; loop = Math.max(0, int(e[2])); if (e[3]) worm = int(e[3]) - 1; }
    }
    const path = sounds.get(name.toLowerCase());
    if (!path) { bad.missing.add(name); continue; }
    const id = `${project.id}/${name.toLowerCase()}`;
    files.set(id, entries[path]);
    project.samples[id] = name;
    const key = padKey(...at);
    const pad = (project.pads[key] ??= newPad({ name: name.replace(/\.\w+$/, '').split('/').pop()!, color: hueColor((at[0] * 47 + 30) % 360) }));
    const s: PadSound = { kind: 'sample', id };
    if (loop !== 1) s.loop = loop;
    if (worm !== undefined && worm >= 0) s.wormhole = Math.min(worm, chains - 1);
    pad.sounds.push(s);
  }

  const ledRoot = (root + 'keyLED/').toLowerCase();
  const ledFiles = paths.filter((p) => p.toLowerCase().startsWith(ledRoot) && !p.endsWith('/')).sort();
  for (const p of ledFiles) {
    const [c, x, y, lp] = p.slice(ledRoot.length).split(/\s+/);
    const at = pos(c, x, y);
    if (!at) { bad.led++; continue; }
    const anim: LedAnim = { loop: Number.isNaN(int(lp)) ? 1 : Math.max(0, int(lp)), length: 0, steps: [] };
    let t = 0;
    for (const l of lines(entries[p])) {
      const w = l.split(/\s+/);
      const cmd = w[0].toLowerCase();
      if (cmd === 'delay' || cmd === 'd') { const d = int(w[1]); if (d >= 0) t += d / 1000; else bad.led++; continue; }
      if (!['on', 'o', 'off', 'f'].includes(cmd)) { bad.led++; continue; }
      let where: number | null, rest: string[];
      if (w[1] === 'l') continue; // logo: nie ma go na siatce
      if (w[1] === 'mc' || w[1] === '*') { where = roundCell(int(w[2])); rest = w.slice(3); if (where === null) continue; }
      else {
        const r = int(w[1]) - 1, k = int(w[2]) - 1;
        if (!(r >= 0 && r < 8 && k >= 0 && k < 8)) { bad.led++; continue; }
        where = padCell(r, k); rest = w.slice(3);
      }
      if (cmd === 'off' || cmd === 'f') { anim.steps.push({ t, cell: where, color: null }); continue; }
      let color: string | undefined;
      if (rest[0] === 'auto' || rest[0] === 'a') color = PALETTE[int(rest[1])];
      else if (/^[0-9a-f]{1,6}$/i.test(rest[0] ?? '')) color = '#' + rest[0].padStart(6, '0').toLowerCase();
      if (color) anim.steps.push({ t, cell: where, color: color === '#000000' ? null : color }); else bad.led++;
    }
    anim.length = t;
    // pętla bez czasu trwania zawiesiłaby odtwarzanie
    if (anim.length < 0.01) anim.loop = 1;
    (project.leds[padKey(...at)] ??= []).push(anim);
  }

  const auto = find('autoPlay');
  if (auto) {
    let t = 0, page = 0;
    const song: SongEvent[] = [{ t: 0, type: 'page', page: 0, r: 0, c: 0 }];
    const count = new Map<string, number>();
    for (const l of lines(entries[auto])) {
      const w = l.split(/\s+/);
      const cmd = w[0].toLowerCase();
      if (cmd === 'delay' || cmd === 'd') { const d = int(w[1]); if (d >= 0) t += d / 1000; else bad.auto++; }
      else if (cmd === 'chain' || cmd === 'c') { const n = int(w[1]) - 1; if (n >= 0 && n < chains) { page = n; song.push({ t, type: 'page', page, r: 0, c: 0 }); } else bad.auto++; }
      else if (['on', 'o', 'off', 'f', 'touch', 't'].includes(cmd)) {
        const at = pos(String(page + 1), w[1], w[2]);
        if (!at) { bad.auto++; continue; }
        const e = { page, r: at[1], c: at[2] };
        const press = !['off', 'f'].includes(cmd);
        if (press) song.push({ t, type: 'on', ...e });
        if (cmd !== 'on' && cmd !== 'o') song.push({ t, type: 'off', ...e });
        if (press) {
          const k = padKey(...at), list = project.pads[k]?.sounds ?? [], n = count.get(k) ?? 0;
          count.set(k, n + 1);
          const s = list[n % (list.length || 1)];
          if (s?.kind === 'sample' && s.wormhole !== undefined) page = s.wormhole;
        }
      } else bad.auto++;
    }
    if (song.length > 1) project.song = song;
  }
  if (bad.missing.size) warnings.push(`Brak plików dźwiękowych: ${bad.missing.size}`);
  if (bad.sound + bad.led + bad.auto) warnings.push(`Pominięto nieczytelne linie: ${bad.sound + bad.led + bad.auto}`);
  if (!project.song.length) warnings.push('Paczka nie ma autoodtwarzania, możesz grać ją ręcznie');
  return { project, files, warnings };
}
