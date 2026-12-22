import { KIT, renderDrum, type Drum } from './drums';
import type { Instrument, Trigger } from './protocol';
import ZONES from './zones.json';

/** Nagranie jednej nuty. `c`: o ile centów jest za wysokie, `a`-`b`: pętla w próbkach przy 48 kHz. Tabelę robi `tools/sounds.py`. */
export interface Zone { n: number; c?: number; a?: number; b?: number }
const TABLE = ZONES as Partial<Record<Instrument, Zone[]>>;

/** Nagranie najbliższe nucie albo nic, gdy instrument jest syntezatorem. */
export function zoneFor(inst: Instrument, note: number): { id: string; zone: Zone } | null {
  const list = Object.hasOwn(TABLE, inst) ? TABLE[inst]! : [];
  if (!list.length) return null;
  const zone = list.reduce((a, b) => (Math.abs(b.n - note) < Math.abs(a.n - note) ? b : a));
  return { id: `inst:${inst}:${zone.n}`, zone };
}
export const zoneIds = (inst: Instrument): string[] => (Object.hasOwn(TABLE, inst) ? TABLE[inst]! : []).map((z) => `inst:${inst}:${z.n}`);

/** Perkusja nagrana: `kit:ac-kick`. Dopóki się nie wczyta, gra ją zestaw elektroniczny `kit:kick`. */
export const ACOUSTIC = 'kit:ac-';
export const kitIds = (): string[] => KIT.map((d) => ACOUSTIC + d);
export const spare = (id: string): string => (id.startsWith(ACOUSTIC) ? 'kit:' + id.slice(ACOUSTIC.length) : id);

export const fileOf = (id: string): string => (id.startsWith(ACOUSTIC) ? `samples/kit/${id.slice(ACOUSTIC.length)}.ogg` : `samples/${id.replaceAll(':', '/')}.ogg`);
export const electronic = (id: string) => ({ l: renderDrum(id.slice(4) as Drum, 48000), r: null, rate: 48000 });

/** Nagranie, którego potrzebuje ten dźwięk. */
export function bufferOf(m: Trigger): string | undefined { return m.src.kind === 'sample' ? m.src.id : zoneFor(m.src.inst, m.src.note)?.id; }
