/** Czyta jeden plik wtyczki. Osobny proces na każdy plik: zepsuta wtyczka zabiera ze sobą tylko jego. */
import { native } from './vst';
const lib = native();
let list: object[] | null = null;
try { if (lib) list = lib.scan(process.argv[2]); } catch { /* nie jest to wtyczka dla tego systemu */ }
process.parentPort.postMessage({ list, missing: !lib });
