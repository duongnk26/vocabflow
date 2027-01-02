import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      manifest: false,
      includeAssets: ['favicon.svg', 'icon.svg', 'manifest.webmanifest'],
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        globIgnores: ['**/*-data-*.js'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024
      },
      devOptions: {
        enabled: false
      }
    })
  ],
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
          if (
            id.includes('src/data/ielts4to6.json') ||
            id.includes('src/data/ieltsAudioManifest.json')
          ) {
            return 'ielts4to6-data';
          }
          if (id.includes('src/data/ielts6to65.json')) {
            return 'ielts6to65-data';
          }
          if (
            id.includes('src/data/readingPassages.json') ||
            id.includes('src/data/readingSentences.json')
          ) {
            return 'reading-data';
          }
          if (
            id.includes('src/data/listeningDistractors.json') ||
            id.includes('src/data/listeningAudioManifest.json')
          ) {
            return 'listening-data';
          }
          if (id.includes('src/data/writingErrorHunt.json')) {
            return 'writing-error-hunt-data';
          }
          const bookMatch = id.match(/src\/data\/books\/([^/]+)\.json$/);
          if (bookMatch) {
            return `books-${bookMatch[1]}-data`;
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
