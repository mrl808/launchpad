// Uruchamiane przez `npm version`: zamienia nagłówek „Unreleased” w CHANGELOG.md na numer i datę nowej wersji.
import { readFileSync, writeFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const text = readFileSync('CHANGELOG.md', 'utf8');
const [, body] = text.match(/^## Unreleased\r?\n([\s\S]*?)(?=^## |^<a |(?![\s\S]))/m) ?? [];
if (!body?.trim()) { console.error('Najpierw opisz zmiany w CHANGELOG.md pod nagłówkiem „## Unreleased”.'); process.exit(1); }
writeFileSync('CHANGELOG.md', text.replace(/^## Unreleased(?=\r?\n)/m, `## ${version} (${new Date().toISOString().slice(0, 10)})`));
