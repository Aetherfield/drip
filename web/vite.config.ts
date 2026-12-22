import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  root: 'web',
  plugins: [svelte()],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  // `npx wrangler dev` serves the API on 8787
  server: { proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
});
