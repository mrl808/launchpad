import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
export default defineConfig({ base: './', plugins: [svelte({ onwarn: (w, next) => { if (w.code !== 'class_directive_deprecated') next(w); } })], worker: { format: 'es' } });
