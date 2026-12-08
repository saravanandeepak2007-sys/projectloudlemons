import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// base './' = works from any GitHub Pages sub-folder (username.github.io/repo-name/). Hash routing = refresh never 404s.
export default defineConfig({ base: './', plugins: [react(), tailwindcss()], build: { outDir: '../site', emptyOutDir: true, sourcemap: false } });
