import { build } from 'esbuild';
await build({
  entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts', 'engine-host': 'electron/engine-host.ts', 'render-host': 'electron/render-host.ts', 'vst-scan': 'electron/vst-scan.ts' },
  outdir: 'dist-electron', outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron', 'audify'],
});
