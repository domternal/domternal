import { defineConfig } from 'vite';
import { demoChunks } from '../demo-chunks.mjs';
import react from '@vitejs/plugin-react';

export default defineConfig({
  build: {
    rollupOptions: { output: { manualChunks: demoChunks } },
  },
  plugins: [react()],
  resolve: {
    conditions: ['@domternal/source'],
  },
});
