// Build the "download the whole game as one file" copy.
//
//   1. vite build --config vite.single.config.ts   → dist-single/ (one JS file, one CSS file)
//   2. inline that JS + CSS into the HTML           → one self-contained horizon-drive-3d.html
//   3. copy it to public/ (served by the dev server, so the Settings button works in preview too)
//      and to docs/ (if that folder exists — the GitHub Pages build).
//
// Run: node scripts/build_single.mjs
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_NAME = 'horizon-drive-3d.html';

const sh = (cmd) => execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
console.log('[single] building single-file bundle …');
sh('npx vite build --config vite.single.config.ts');

const distDir = join(ROOT, 'dist-single');
let html = readFileSync(join(distDir, 'index.html'), 'utf8');

// --- inline stylesheets: <link rel="stylesheet" ... href="./assets/x.css" /> → <style>…</style>
let cssCount = 0;
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
  const m = tag.match(/href="([^"]+)"/);
  if (!m) return tag;
  const file = join(distDir, m[1].replace(/^\.?\//, ''));
  if (!existsSync(file)) return tag;
  cssCount++;
  const css = readFileSync(file, 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>\n${css}\n</style>`;
});

// --- modulepreload hints are pointless in a single file
html = html.replace(/<link\b[^>]*rel="modulepreload"[^>]*>\s*/g, '');

// --- inline scripts: <script type="module" ... src="./assets/x.js"></script> → <script type="module">…</script>
let jsCount = 0;
let jsBytes = 0;
html = html.replace(/<script\b([^>]*?)\bsrc="([^"]+)"([^>]*)><\/script>/g, (tag, pre, src, post) => {
  const file = join(distDir, src.replace(/^\.?\//, ''));
  if (!existsSync(file)) return tag;
  if (!/type="module"/.test(pre + post)) return tag; // only the module entry is inlined
  jsCount++;
  jsBytes += readFileSync(file).length;
  // `</script` inside the bundle would close the tag early — `<\/script` is the same string in JS
  const js = readFileSync(file, 'utf8').replace(/<\/script/gi, '<\\/script');
  const attrs = (pre + ' ' + post).replace(/\s*crossorigin(=["'][^"']*["'])?/g, '').trim();
  return `<script ${attrs}>\n${js}\n</script>`;
});

const leftover = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
if (leftover.length) {
  console.error('[single] FAILED — external references remain:', leftover.join(', '));
  process.exit(1);
}

const banner = `<!-- Horizon Drive 3D — single-file offline copy (self-contained: JS + CSS inlined, no server needed) -->\n`;
html = html.replace('<!doctype html>', '<!doctype html>\n' + banner.trim());

const targets = [join(ROOT, 'public', OUT_NAME)];
if (existsSync(join(ROOT, 'docs'))) targets.push(join(ROOT, 'docs', OUT_NAME));
for (const t of targets) {
  mkdirSync(dirname(t), { recursive: true });
  writeFileSync(t, html);
}

const mb = (html.length / 1048576).toFixed(2);
console.log(`[single] inlined ${cssCount} stylesheet(s) and ${jsCount} script(s) (${(jsBytes / 1048576).toFixed(2)} MB JS) → ${mb} MB single HTML`);
for (const t of targets) console.log('[single] wrote', t.slice(ROOT.length + 1));
if (cssCount < 1 || jsCount < 1) { console.error('[single] FAILED — nothing was inlined'); process.exit(1); }
