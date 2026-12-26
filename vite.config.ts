import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('src/data/oxford3000.json') ||
            id.includes('src/data/oxford3000Enrichment.json')
          ) {
            return 'oxford3000-data';
          }
          if (id.includes('src/data/ielts4to6.json')) {
            return 'ielts4to6-data';
          }
        }
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: true
  }
});
