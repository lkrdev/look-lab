import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const coreRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(coreRoot, '../..');
const isPreviewRuntime = process.argv.includes('--preview-runtime');

const adminConfigPath = process.env.ADMIN_CONFIG ? path.resolve(process.env.ADMIN_CONFIG) : null;
const specPath = process.env.LAB_SPEC ? path.resolve(process.env.LAB_SPEC) : null;
const provisionManifestPath = process.env.PROVISION_MANIFEST ? path.resolve(process.env.PROVISION_MANIFEST) : null;

const distOutFile = isPreviewRuntime
  ? path.resolve(repoRoot, 'preview-server/looklab-admin-preview-runtime.bundle.js')
  : process.env.ADMIN_BUNDLE_OUT
    ? path.resolve(process.env.ADMIN_BUNDLE_OUT)
    : path.resolve(coreRoot, 'dist/lab_admin.bundle.js');

fs.mkdirSync(path.dirname(distOutFile), { recursive: true });

function shortLabelFromNumber(numberLabel, idx) {
  const clean = String(numberLabel || '').trim();
  const partMatch = clean.match(/Part\s+([0-9A-Za-z]+)/i);
  if (partMatch) return partMatch[1];
  const modMatch = clean.match(/Module\s+([0-9A-Za-z]+)/i);
  if (modMatch) return `M${modMatch[1]}`;
  const taskMatch = clean.match(/Task\s+([0-9A-Za-z]+)/i);
  if (taskMatch) return `T${taskMatch[1]}`;
  const stretchMatch = clean.match(/Stretch\s+([0-9A-Za-z]+)/i);
  if (stretchMatch) return `S${stretchMatch[1]}`;
  const bonusMatch = clean.match(/Bonus(?:\s+Part)?\s+([0-9A-Za-z]+)/i);
  if (bonusMatch) return `B${bonusMatch[1]}`;
  return clean.length <= 4 ? clean : `T${idx + 1}`;
}

function loadAdminConfigObject() {
  if (adminConfigPath && fs.existsSync(adminConfigPath)) {
    return JSON.parse(fs.readFileSync(adminConfigPath, 'utf8'));
  }
  const fallbackSpec = specPath || path.resolve(repoRoot, 'examples/ecommerce-workshop/lab-spec.json');
  if (!fs.existsSync(fallbackSpec)) {
    throw new Error(`Neither ADMIN_CONFIG nor LAB_SPEC found (${fallbackSpec})`);
  }
  const spec = JSON.parse(fs.readFileSync(fallbackSpec, 'utf8'));
  const prov =
    provisionManifestPath && fs.existsSync(provisionManifestPath)
      ? JSON.parse(fs.readFileSync(provisionManifestPath, 'utf8'))
      : null;

  const targetProjectId = spec.looker.projectId;
  const cohorts = (prov?.cohorts ?? []).map((c) => ({
    groupId: c.groupId ? String(c.groupId) : undefined,
    groupName: c.groupName,
    label: c.name || c.groupName,
    track: c.track === 'developer' ? 'developer' : 'consumer',
  }));

  return {
    schemaVersion: '1.0',
    title: `${spec.branding.portalTitle} — Admin Console`,
    subtitle: `Live Participant Activation, Checkpoint Funnel & Lab Completion Scores (${targetProjectId})`,
    orgName: spec.branding.orgName,
    adminProjectId: `${targetProjectId}_admin`,
    adminApplicationName: 'lab_admin',
    targetProjectId,
    artifactNamespace: spec.branding.artifactNamespace,
    branchPrefix: spec.branding.branchPrefix || 'lab/',
    defaultHideDisabled: true,
    defaultEmailDomain: '',
    cohorts,
    labs: (spec.labs ?? []).map((lab) => ({
      id: lab.id,
      shortTitle: lab.shortTitle,
      badgeText: lab.badgeText,
      track: lab.track,
      tier: lab.tier,
      tasks: (lab.tasks ?? []).map((t, idx) => ({
        id: t.id,
        numberLabel: t.numberLabel,
        shortLabel: shortLabelFromNumber(t.numberLabel, idx),
        title: t.title,
        points: t.tier === 'stretch' ? 0 : Number(t.points ?? 0),
        tier: t.tier === 'stretch' ? 'stretch' : 'core',
      })),
    })),
  };
}

function createVirtualAdminConfigPlugin() {
  return {
    name: 'looklab-virtual-admin-config',
    setup(build) {
      build.onResolve({ filter: /^virtual:admin-config$/ }, () => ({
        path: 'virtual:admin-config',
        namespace: 'looklab-virtual-admin-config',
      }));
      build.onLoad({ filter: /.*/, namespace: 'looklab-virtual-admin-config' }, () => {
        if (isPreviewRuntime) {
          return {
            contents: `export const BAKED_ADMIN_CONFIG = null;\n`,
            loader: 'js',
          };
        }
        const cfg = loadAdminConfigObject();
        return {
          contents: `export const BAKED_ADMIN_CONFIG = ${JSON.stringify(cfg)};\n`,
          loader: 'js',
        };
      });
    },
  };
}

/** @type {esbuild.BuildOptions} */
const buildOptions = {
  entryPoints: [path.resolve(coreRoot, 'src/adminIndex.tsx')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  outfile: distOutFile,
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  plugins: [createVirtualAdminConfigPlugin()],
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
    isPreviewRuntime ? ' [admin preview runtime]' : ' [admin console bundle]'
  }`
);
