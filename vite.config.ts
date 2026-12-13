import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [tailwindcss(), react()],
    worker: {
      format: 'es',
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 5000,
      rollupOptions: {
        cache: false,
        maxParallelFileOps: 1,
        treeshake: false,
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
      exclude: ['onnxruntime-web', 'ppu-paddle-ocr'],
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
