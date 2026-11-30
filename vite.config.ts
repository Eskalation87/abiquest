import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { execSync } from 'node:child_process';

const BUILD = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'dev'; } })();

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __BUILD__: JSON.stringify(`${BUILD} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`) },
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: mode === 'single' ? { outDir: 'dist-single', copyPublicDir: false } : {},
  test: { environment: 'node', setupFiles: ['./src/test-setup.ts'], exclude: ['e2e/**', 'node_modules/**', 'dist/**'] },
}));
