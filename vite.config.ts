import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, type UserConfig } from 'vite';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig((): UserConfig => {
  return {
    plugins: [tailwindcss(), react()],
    worker: {
      format: 'es',
    },
    build: {
      sourcemap: false,
      reportCompressedSize: false,
      minify: 'esbuild',
      chunkSizeWarningLimit: 5000,
      rollupOptions: {
        maxParallelFileOps: 1,
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom', 'react-helmet-async'],
            'lucide-vendor': ['lucide-react'],
            'pdf-lib-vendor': ['pdf-lib', '@pdfsmaller/pdf-decrypt', '@pdfsmaller/pdf-encrypt'],
            'pdfjs-vendor': ['pdfjs-dist'],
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
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    preview: {
      host: true,
      allowedHosts: true,
    },
  };
});
