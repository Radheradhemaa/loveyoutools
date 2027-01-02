import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(process.cwd(), 'public/workers');
fs.mkdirSync(outDir, { recursive: true });

const MEDIAPIPE_WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';

const wasmUrlPlugin = {
  name: 'wasm-url-cdn',
  setup(build) {
    build.onResolve({ filter: /\.wasm\?url$/ }, (args) => {
      const fileName = path.basename(args.path.replace(/\?url$/, ''));
      return { path: fileName, namespace: 'wasm-url-cdn' };
    });
    build.onLoad({ filter: /.*/, namespace: 'wasm-url-cdn' }, (args) => ({
      contents: `export default ${JSON.stringify(`${MEDIAPIPE_WASM_CDN}/${args.path}`)};`,
      loader: 'js',
    }));
    build.onLoad({ filter: /vision_wasm_nosimd_internal\.js$/ }, (args) => {
      const code = fs.readFileSync(args.path, 'utf8');
      return {
        contents: `${code}\nexport default ModuleFactory;\n`,
        loader: 'js',
      };
    });
  },
};

const commonOptions = {
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  logLevel: 'warning',
  target: ['es2020'],
  external: ['node:module', 'node:fs', 'node:crypto', 'node:path', 'node:url', 'node:perf_hooks'],
  plugins: [wasmUrlPlugin],
  define: {
    'process.env.NODE_ENV': '"production"',
  },
};

const workers = [
  { in: 'src/lib/bgRemovalWorker.ts', out: 'bgRemovalWorker.js' },
  { in: 'src/lib/bgRemovalModnetWorker.ts', out: 'bgRemovalModnetWorker.js' },
  { in: 'src/lib/bgRemovalMpWorker.ts', out: 'bgRemovalMpWorker.js' },
];

for (const w of workers) {
  await esbuild.build({
    ...commonOptions,
    entryPoints: [w.in],
    outfile: path.join(outDir, w.out),
  });
}

console.log(`Built ${workers.length} background-removal workers into public/workers/`);

// Ensure ONNX Runtime Web WASM + MJS runtime files exist in public/ort/ so Vite copies them
// into dist/ort/ for static hosts like Vercel (server.ts only serves node_modules in AI Studio).
const ortSrcDir = path.resolve(process.cwd(), 'node_modules/onnxruntime-web/dist');
const ortDstDir = path.resolve(process.cwd(), 'public/ort');
const ortFiles = [
  'ort-wasm-simd-threaded.asyncify.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs',
];

fs.mkdirSync(ortDstDir, { recursive: true });
for (const fileName of ortFiles) {
  const src = path.join(ortSrcDir, fileName);
  const dst = path.join(ortDstDir, fileName);
  if (!fs.existsSync(src)) {
    console.warn(`Warning: missing ${src}`);
    continue;
  }
  const srcSize = fs.statSync(src).size;
  const dstSize = fs.existsSync(dst) ? fs.statSync(dst).size : -1;
  if (dstSize !== srcSize) {
    fs.copyFileSync(src, dst);
    console.log(`Copied ${fileName} (${(srcSize / (1024 * 1024)).toFixed(1)} MB) -> public/ort/`);
  }
}
