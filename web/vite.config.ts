import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve('web'),
  base: './',
  build: {
    outDir: resolve('public/app'),
    emptyOutDir: true,
  },
});
