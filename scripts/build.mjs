// Builds the unpacked extension into dist/.
// Page, bridge and worker scripts: esbuild (single-file bundles, no chunk imports, which MV3 content scripts need).
// Side panel: Vite + React.
import { build as esbuild, context } from 'esbuild';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, mkdirSync, rmSync, renameSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const entries = [
  { in: 'src/page/main.ts', out: 'page.js', format: 'iife' },
  { in: 'src/bridge/content.ts', out: 'bridge.js', format: 'iife' },
  { in: 'src/background/service-worker.ts', out: 'service-worker.js', format: 'esm' },
];
for (const e of entries) {
  const opts = { entryPoints: [resolve(root, e.in)], outfile: resolve(dist, e.out), bundle: true, format: e.format, target: 'chrome116', sourcemap: 'inline', logLevel: 'warning' };
  if (watch) (await context(opts)).watch();
  else await esbuild(opts);
}

// Two React pages: the side panel (controls) and the dashboard window (host / producer screens).
for (const page of ['sidepanel', 'dashboard']) {
  const out = resolve(dist, `${page}-build`);
  await viteBuild({
    root: resolve(root, `src/${page}`),
    base: './',
    plugins: [react()],
    logLevel: 'warn',
    build: { outDir: out, emptyOutDir: true, target: 'chrome116', assetsDir: `assets-${page}`, watch: watch ? {} : null },
  });
  // Flatten: dist/<page>.html + dist/assets-<page>/*
  if (existsSync(out)) {
    cpSync(out, dist, { recursive: true });
    renameSync(resolve(dist, 'index.html'), resolve(dist, `${page}.html`));
    rmSync(out, { recursive: true, force: true });
  }
}
cpSync(resolve(root, 'public'), dist, { recursive: true });
console.log('Built extension into dist/' + (watch ? ' (watching)' : ''));
