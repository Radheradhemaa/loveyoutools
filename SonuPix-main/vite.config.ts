import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type UserConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig((): UserConfig => {
  return {
    plugins: [
      tailwindcss(),
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.png', 'apple-touch-icon.png', 'logo-header.webp'],
        manifest: {
          id: '/',
          name: 'SonuPix Tools Studio',
          short_name: 'SonuPix',
          description:
            'Fast, private Image, PDF & QR tools studio app — AI background removal, passport photos, print sheets, PDF editor, compressor, OCR, and more.',
          lang: 'en',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          orientation: 'any',
          prefer_related_applications: false,
          background_color: '#f5f3ef',
          theme_color: '#e8501a',
          categories: ['photo', 'graphics', 'productivity', 'utilities'],
          icons: [
            {
              src: '/pwa-icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-icons/icon-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
          shortcuts: [
            {
              name: 'Passport Photo Maker',
              short_name: 'Passport',
              url: '/passport-photo-maker',
              icons: [{ src: '/pwa-icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'AI Photo Enhancer',
              short_name: 'Enhancer',
              url: '/ai-photo-enhancer',
              icons: [{ src: '/pwa-icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'PDF Signature Studio',
              short_name: 'PDF Sign',
              url: '/pdf-signature-studio',
              icons: [{ src: '/pwa-icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'QR Code Generator',
              short_name: 'QR Code',
              url: '/qr-code-generator',
              icons: [{ src: '/pwa-icons/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,webp,svg,woff2}'],
          globIgnores: ['**/models/**', '**/ort/**', '**/mediapipe/**', '**/models_cache/**', '**/blog-images/**'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-styles',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-files',
                expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    worker: {
      format: 'es',
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 5000,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/react-router-dom/') ||
              id.includes('/react-router/') ||
              id.includes('/react-helmet-async/')
            ) {
              return 'react-vendor';
            }
            if (id.includes('/lucide-react/')) {
              return 'lucide-vendor';
            }
            if (
              id.includes('/pdf-lib/') ||
              id.includes('/@pdfsmaller/pdf-decrypt/') ||
              id.includes('/@pdfsmaller/pdf-encrypt/')
            ) {
              return 'pdf-lib-vendor';
            }
            if (id.includes('/pdfjs-dist/')) {
              return 'pdfjs-vendor';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        html2canvas: 'html2canvas-pro',
      },
    },
    optimizeDeps: {
      entries: ['index.html', 'src/entry.tsx'],
      exclude: ['onnxruntime-web'],
    },
    server: {
      allowedHosts: true,
      watch: {
        ignored: ['**/models_cache/**', '**/test-results/**', '**/dist/**'],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    preview: {
      host: true,
      allowedHosts: true,
    },
  };
});
