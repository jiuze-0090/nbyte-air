import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { labStatsHtml } from './vite/plugins/lab-stats-html';
import { icpHtml } from './vite/plugins/icp-html';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), labStatsHtml(), icpHtml()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
