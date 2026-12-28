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
