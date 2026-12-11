import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const src = resolve(import.meta.dirname, 'src');

export default defineConfig({
  root: src,
  publicDir: resolve(import.meta.dirname, 'public'),
  base: './',
  plugins: [react()],
  resolve: {
    // Only the codec slice of core: the full index would bundle the CDN-loading AI worker.
    alias: [{ find: /^@pic-toolkit\/core$/, replacement: resolve(src, 'core.ts') }],
    dedupe: ['react', 'react-dom'],
  },
  worker: { format: 'es' },
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome116',
    modulePreload: false, // the polyfill injects inline code that MV3's CSP blocks
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: {
        background: resolve(src, 'background.ts'),
        offscreen: resolve(src, 'offscreen.html'),
        popup: resolve(src, 'popup.html'),
        convert: resolve(src, 'convert.html'),
        grant: resolve(src, 'grant.html'),
      },
      output: { entryFileNames: (c) => (c.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js') },
    },
  },
});
