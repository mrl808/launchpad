// Wypisuje opis bieżącej wersji z CHANGELOG.md; używa go wydanie w GitHub Actions.
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const part = readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((p) => p.startsWith(`${version} (`));
if (!part) { console.error(`Brak opisu wersji ${version} w CHANGELOG.md`); process.exit(1); }
console.log(part.slice(part.indexOf('\n')).split(/^(?:The entries below|<a )/m)[0].trim());
