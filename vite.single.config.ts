import { defineConfig } from 'vite';

// Single-file build (used by scripts/build_single.mjs): the whole game — JS including the lazily
// imported PeerJS multiplayer bundle, and all CSS — ends up in ONE HTML file, which is then inlined
// into public/horizon-drive-3d.html ("Download full game" in Settings) and docs/.
export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: 'dist-single',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});
