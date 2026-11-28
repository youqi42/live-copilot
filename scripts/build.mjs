// Builds the unpacked extension into dist/.
// Page, bridge and worker scripts: esbuild (single-file bundles, no chunk imports, which MV3 content scripts need).
// Side panel: Vite + React.
import { build as esbuild, context } from 'esbuild';
import { build as viteBuild } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, mkdirSync, rmSync, renameSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const watch = process.argv.includes('--watch');
// Two builds behind one LlmProvider interface:
//  local       on-device model + Claude Code on this Mac through the native helper (default)
//  commercial  on-device model + Anthropic API through a key-holding proxy (no native messaging)
const flavorArg = process.argv.find((a) => a.startsWith('--flavor='));
const flavor = flavorArg ? flavorArg.split('=')[1] : process.env.FLAVOR || 'local';
if (!['local', 'commercial'].includes(flavor)) throw new Error(`unknown flavor ${flavor}`);
const define = { __FLAVOR__: JSON.stringify(flavor) };

/** `import x from './file.md?raw'` -> the file's text (Vite does this natively; esbuild needs a hand). */
/** Swaps src/background/providers/selected.ts for the flavor's provider module. */
const flavorPlugin = {
  name: 'flavor',
  setup(b) {
    b.onResolve({ filter: /\/providers\/selected$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace(/selected$/, `${flavor}.ts`)) }));
  },
};
const rawPlugin = {
  name: 'raw',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, (a) => ({ path: resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }));
    b.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }));
  },
};

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const entries = [
  { in: 'src/page/main.ts', out: 'page.js', format: 'iife' },
  { in: 'src/bridge/content.ts', out: 'bridge.js', format: 'iife' },
  { in: 'src/background/service-worker.ts', out: 'service-worker.js', format: 'esm' },
  // Shared offscreen document: on-device chat tagger (and later captions).
  { in: 'src/offscreen/main.ts', out: 'offscreen.js', format: 'esm', sourcemap: false },
];
for (const e of entries) {
  const opts = { entryPoints: [resolve(root, e.in)], outfile: resolve(dist, e.out), bundle: true, format: e.format, target: 'chrome116', sourcemap: e.sourcemap ?? 'inline', logLevel: 'warning', define, plugins: [flavorPlugin, rawPlugin] };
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
    define,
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
cpSync(resolve(root, 'src/offscreen/index.html'), resolve(dist, 'offscreen.html'));

// ONNX Runtime WASM for the on-device model, served from the extension (MV3 allows no remote code).
mkdirSync(resolve(dist, 'ort'), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'])
  cpSync(resolve(root, 'node_modules/onnxruntime-web/dist', f), resolve(dist, 'ort', f));

// Manifest per flavor.
const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.json'), 'utf8'));
manifest.permissions = [...new Set([...manifest.permissions, 'offscreen'])];
// The model files download once from Hugging Face, then come from the browser cache.
manifest.host_permissions = [...new Set([...manifest.host_permissions, 'https://huggingface.co/*', 'https://*.huggingface.co/*', 'https://*.hf.co/*'])];
manifest.content_security_policy = { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" };
if (flavor === 'local') {
  manifest.permissions.push('nativeMessaging');
  // Fixed public key so the extension id stays jjmbnbdacgfpmgphnpkeoloohdkhomke on every machine;
  // the native helper only answers that id. (No private key exists; this build is never packed.)
  manifest.key = readFileSync(resolve(root, 'native-host/extension-key.txt'), 'utf8').trim();
  manifest.name += ' (local)';
} else {
  manifest.permissions = manifest.permissions.filter((p) => p !== 'nativeMessaging');
}
writeFileSync(resolve(dist, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Built ${flavor} extension into dist/` + (watch ? ' (watching)' : ''));
