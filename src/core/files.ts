import { unzip, zip, strToU8, strFromU8, type AsyncZippable } from 'fflate';
import { newProject, uid, upgrade, type Level, type Project } from './types';
import { t } from './i18n.svelte';
import { midiProject } from './midi';
import { decodeText, readUnipack, type Imported } from './unipack';

const MAX = 600 * 1024 * 1024;
export async function importSong(name: string, data: Uint8Array, level: Level = 'hard'): Promise<Imported> {
  if (/\.midi?$/i.test(name)) return { project: midiProject(data, name, level), files: new Map(), warnings: [] };
  let total = 0;
  const entries = await new Promise<Record<string, Uint8Array>>((ok, no) =>
    unzip(data, { filter: (f) => { total += f.originalSize; if (total > MAX) throw new Error('The archive is too large'); return true; } }, (e, r) => (e ? no(new Error('This archive cannot be opened')) : ok(r))));
  if (entries['project.json']) return readLpad(entries);
  return readUnipack(fixNames(entries, data), name.replace(/\.\w+$/, ''));
}

/** Nazwy bez znacznika UTF-8 fflate czyta jako Latin-1; w koreańskich paczkach to zwykle CP949. */
function fixNames(entries: Record<string, Uint8Array>, data: Uint8Array): Record<string, Uint8Array> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return entries;
  const out = { ...entries };
  for (let o = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0 && o + 46 <= data.length && v.getUint32(o, true) === 0x02014b50; n--) {
    const len = v.getUint16(o + 28, true), raw = data.subarray(o + 46, o + 46 + len);
    if (!(v.getUint16(o + 8, true) & 0x800) && raw.some((b) => b > 127)) {
      const old = strFromU8(raw, true), name = decodeText(raw);
      if (entries[old]) { delete out[old]; out[name] = entries[old]; }
    }
    o += 46 + len + v.getUint16(o + 30, true) + v.getUint16(o + 32, true);
  }
  return out;
}

function readLpad(entries: Record<string, Uint8Array>): Imported {
  const j = JSON.parse(strFromU8(entries['project.json']));
  if (j.format !== 'launchpad-studio' || typeof j.project !== 'object') throw new Error('Unknown project format');
  if (j.version > 1) throw new Error('The project was saved in a newer version of the program');
  const project: Project = upgrade(newProject({ ...j.project, id: uid(), source: 'own' }));
  const files = new Map<string, Uint8Array>();
  for (const [id, path] of Object.entries(j.files as Record<string, string>)) if (entries[path]) files.set(id, entries[path]);
  return { project, files, warnings: files.size < Object.keys(j.files).length ? [t('Some samples are missing')] : [] };
}

export function exportLpad(project: Project, samples: Map<string, Uint8Array>): Promise<Uint8Array> {
  const z: AsyncZippable = {};
  const files: Record<string, string> = {};
  let i = 0;
  for (const [id, b] of samples) {
    const ext = /\.(\w{2,4})$/.exec(project.samples[id] ?? '')?.[1] ?? 'bin';
    files[id] = `samples/${i++}.${ext}`;
    z[files[id]] = [b, { level: 0 }];
  }
  z['project.json'] = strToU8(JSON.stringify({ format: 'launchpad-studio', version: 1, project, files }));
  return new Promise((ok, no) => zip(z, (e, r) => (e ? no(e) : ok(r))));
}

/** WAV 16-bit stereo. */
export function wav(l: Float32Array[], r: Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const n = l.reduce((s, x) => s + x.length, 0);
  const v = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  let o = 44;
  const q = (x: number) => { v.setInt16(o, Math.max(-1, Math.min(1, x)) * 32767, true); o += 2; };
  l.forEach((part, k) => { for (let i = 0; i < part.length; i++) { q(part[i]); q(r[k][i]); } });
  return new Uint8Array(v.buffer);
}
