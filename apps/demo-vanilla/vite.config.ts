import { defineConfig } from 'vite';
import { demoChunks } from '../demo-chunks.mjs';

export default defineConfig({
  build: {
    rollupOptions: { output: { manualChunks: demoChunks } },
  },
  resolve: {
    conditions: ['@domternal/source'],
  },
  server: {
    port: 5175,
  },
  preview: {
    port: 5175,
  },
});
