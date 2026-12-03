import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const coreRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(coreRoot, '../..');
const isPreviewRuntime = process.argv.includes('--preview-runtime');

const specPath = process.env.LAB_SPEC
  ? path.resolve(process.env.LAB_SPEC)
  : path.resolve(repoRoot, 'examples/ecommerce-workshop/lab-spec.json');

const customVerifiersPath = process.env.LAB_CUSTOM_VERIFIERS
  ? path.resolve(process.env.LAB_CUSTOM_VERIFIERS)
  : null;

const distOutFile = isPreviewRuntime
  ? path.resolve(repoRoot, 'preview-server/looklab-preview-runtime.bundle.js')
  : process.env.LAB_BUNDLE_OUT
    ? path.resolve(process.env.LAB_BUNDLE_OUT)
    : path.resolve(coreRoot, 'dist/lab_companion.bundle.js');

fs.mkdirSync(path.dirname(distOutFile), { recursive: true });

function createVirtualSpecPlugin() {
  return {
    name: 'looklab-virtual-spec',
    setup(build) {
      build.onResolve({ filter: /^virtual:lab-spec$/ }, () => ({
        path: 'virtual:lab-spec',
        namespace: 'looklab-virtual-spec',
      }));
      build.onLoad({ filter: /.*/, namespace: 'looklab-virtual-spec' }, () => {
        if (isPreviewRuntime) {
          return {
            contents: `export const BAKED_PROGRAM_SPEC = null;\nexport const BAKED_CHECKPOINTS_B64 = "";\n`,
            loader: 'js',
          };
        }
        if (!fs.existsSync(specPath)) {
          throw new Error(`LAB_SPEC not found: ${specPath}`);
        }
        const rawSpec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
        const checkpointsMap = {};
        const strippedSpec = {
          ...rawSpec,
          labs: (rawSpec.labs ?? []).map((lab) => ({
            ...lab,
            tasks: (lab.tasks ?? []).map((task) => {
              if (task.checkpoint) {
                checkpointsMap[task.id] = task.checkpoint;
              }
              return {
                ...task,
                checkpoint: {
                  title: task.checkpoint?.title ?? '',
                  hint: task.checkpoint?.hint ?? '',
                  passSummary: task.checkpoint?.passSummary ?? '',
                  failSummary: task.checkpoint?.failSummary ?? '',
                  workspace: task.checkpoint?.workspace ?? 'preserve',
                  checks: [],
                },
              };
            }),
          })),
        };
        const b64 = Buffer.from(JSON.stringify(checkpointsMap), 'utf8').toString('base64');
        return {
          contents: [
            `export const BAKED_PROGRAM_SPEC = ${JSON.stringify(strippedSpec)};`,
            `export const BAKED_CHECKPOINTS_B64 = ${JSON.stringify(b64)};`,
          ].join('\n'),
          loader: 'js',
        };
      });

      if (customVerifiersPath && fs.existsSync(customVerifiersPath)) {
        build.onResolve({ filter: /\.\.\/customVerifiers$/ }, () => ({
          path: customVerifiersPath,
        }));
      }
    },
  };
}

/** @type {esbuild.BuildOptions} */
const buildOptions = {
  entryPoints: [path.resolve(coreRoot, 'src/index.tsx')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  outfile: distOutFile,
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  plugins: [createVirtualSpecPlugin()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    global: 'window',
  },
  loader: {
    '.css': 'text',
  },
};

const result = await esbuild.build(buildOptions);
if (result.errors.length > 0) {
  process.exit(1);
}
const stats = fs.statSync(distOutFile);
console.log(
  `Built ${path.relative(repoRoot, distOutFile)} (${(stats.size / 1024).toFixed(1)} KiB)${
    isPreviewRuntime ? ' [preview runtime]' : ` [spec: ${path.relative(repoRoot, specPath)}]`
  }`
);
