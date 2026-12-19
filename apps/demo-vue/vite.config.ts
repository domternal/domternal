import { defineConfig } from 'vite';
import { demoChunks } from '../demo-chunks.mjs';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  build: {
    rollupOptions: { output: { manualChunks: demoChunks } },
  },
  plugins: [vue()],
  resolve: {
    conditions: ['@domternal/source'],
  },
});
