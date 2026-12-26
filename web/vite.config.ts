import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { plugin as judge } from '../tools/judge-version.ts';

// Each page of the app is a file of its own, so that anything else is answered with a real 404 (404.html, the same app).
// /r, /pay and /ui/… go through the Worker.
const PAGES = ['square', 'send', 'contest', 'game', 'wallet', 'mine', 'merchant', 'connect', 'check', 'devices', 'admin', 'ui', '404'];
const pages = { name: 'pages', closeBundle() { for (const p of PAGES) copyFileSync('dist/index.html', `dist/${p}.html`); } };

export default defineConfig({
  root: 'web',
  plugins: [svelte(), pages, judge],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  // `npx wrangler dev` serves the API on 8787
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
});
