import { copyFileSync, mkdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { plugin as judge } from '../tools/judge-version.ts';

// Each page of the app is a file of its own, so that anything else is answered with a real 404 (404.html, the same app).
// /r, /pay, /judges/…, /send/… and /ui/… go through the Worker.
const PAGES = ['square', 'rank', 'judges', 'send', 'wallet', 'mine', 'merchant', 'connect', 'check', 'devices', 'admin', 'ui', '404'];
const pages = { name: 'pages', closeBundle() { mkdirSync('dist/sdk', { recursive: true }); copyFileSync('web/src/lib/sdk.js', 'dist/sdk/v1.js'); for (const p of PAGES) copyFileSync('dist/index.html', `dist/${p}.html`); } };

export default defineConfig({
  root: 'web',
  plugins: [svelte(), pages, judge],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  // `npx wrangler dev` serves the API on 8787
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
});
