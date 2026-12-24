import { defineConfig } from 'vite';

// Static GitHub Pages config: relative base so the built dist/ works from any repo sub-path.
// Routing uses hash routes (index.html#/menu, #/garage, #/pass, #/race, #/online).
export default defineConfig({
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    target: 'es2020',
    sourcemap: false,
  },
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
});
