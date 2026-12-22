import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [
    svelte({ onwarn: (w, next) => { if (w.code !== 'class_directive_deprecated') next(w); } }),
    { name: 'splash', transformIndexHtml: (html) => html.replace('%VERSION%', version).replace('%ICON%', readFileSync('public/icon.svg', 'utf8')) },
  ],
  worker: { format: 'es' },
});
