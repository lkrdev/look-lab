#!/usr/bin/env node
/**
 * Optional LookLab Admin Instructor Console Packager & Provisioner.
 *
 * SECURITY ARCHITECTURE:
 *   Always provisions the Admin Console in its own ISOLATED LookML project (`<project_id>_admin`)
 *   with a minimal admin-only LookML model (`<project_id>_admin`) that is NEVER included in any
 *   learner Model Set. This guarantees Looker-server-enforced isolation so non-admins cannot launch
 *   the extension, cannot see its code in the IDE, and `lab_companion` never inherits `search_artifacts`
 *   or user directory entitlements.
 *
 *   This tool is STRICTLY OPT-IN — only run when the workshop author explicitly requests an Admin Console.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from './lib/looker-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

export const ADMIN_CORE_API_METHODS = [
  'me',
  'all_groups',
  'all_group_users',
  'search_artifacts',
  'all_git_branches',
];

export function renderAdminManifestLkml(adminConfig) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  const appLabel = String(adminConfig.title || `${adminConfig.targetProjectId} Admin Console`).replace(/"/g, '');

  return [
    `project_name: "${adminProjectId}"`,
    '',
    `application: ${appName} {`,
    `  label: "${appLabel}"`,
    '  file: "extensions/lab_admin.bundle.js"',
    '  mount_points: {',
    '    standalone: yes',
    '  }',
    '  entitlements: {',
    '    local_storage: no',
    '    navigation: yes',
    '    new_window: yes',
    '    use_clipboard: yes',
    '    use_downloads: yes',
    '    use_form_submit: yes',
    '    raw_api_request: yes',
    '    core_api_methods: [',
    ADMIN_CORE_API_METHODS.map((m) => `      "${m}"`).join(',\n'),
    '    ]',
    '  }',
    '}',
    '',
  ].join('\n');
}

export function renderAdminModelLkml(adminConfig, connectionName) {
  const safeConn = String(connectionName || '').replace(/"/g, '');
  const label = String(adminConfig.title || `${adminConfig.adminProjectId}`).replace(/"/g, '');
  return [
    `# Admin-only model backing the isolated LookLab Instructor Console (${adminConfig.adminProjectId}::${adminConfig.adminApplicationName || 'lab_admin'}).`,
    '# SECURITY INVARIANT: NEVER add this model to any learner Model Set.',
    `connection: "${safeConn}"`,
    `label: "${label}"`,
    '',
  ].join('\n');
}

export function generateAdminConsoleRunbook(adminConfig, connectionName) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  return [
    `# Optional Admin Instructor Console Runbook — ${adminConfig.title}`,
    '',
    'This runbook provisions an **Admin-only** Looker Extension in its own isolated LookML project so workshop instructors can monitor participant account activation, checkpoint drop-off funnels, and completion scores across all cohorts.',
    '',
    '## Security Isolation Guarantees',
    `1. **Isolated LookML Project & Model**: Lives in \`${adminProjectId}\` (model \`${adminProjectId}\`), which is **excluded from all learner Model Sets**. Non-admins cannot see the extension in the Applications menu, receive server-enforced 403/404 on the extension URL, and cannot view its source in the Looker IDE.`,
    `2. **Zero Privilege Bleed**: Learner-facing \`${adminConfig.targetProjectId}::lab_companion\` never receives \`search_artifacts\`, \`all_groups\`, or \`all_group_users\` entitlements.`,
    '3. **Runtime Fail-Closed Admin Gate**: On mount, the extension verifies `GET /user` returns `can.index_details === true && can.view_in_ui === true` before making any cohort or artifact API calls.',
    '',
    '## Automated Provisioning (Looker Admin)',
    '```bash',
    '# 1. Preview plan (read-only)',
    `node scripts/provision-admin-console.mjs plan --config <admin-config.json> --connection ${connectionName || '<CONNECTION_NAME>'}`,
    '',
    '# 2. Build bundle, create isolated bare-Git LookML project, validate, commit & deploy to Production',
    `node scripts/provision-admin-console.mjs apply --config <admin-config.json> --connection ${connectionName || '<CONNECTION_NAME>'}`,
    '```',
    '',
    '## Access URL (Looker Admins Only)',
    `- \`/extensions/${adminProjectId}::${appName}\``,
    '',
  ].join('\n');
}

function buildAdminBundle(configPath, bundleOutPath) {
  execFileSync(
    process.execPath,
    [path.resolve(repoRoot, 'templates/lab-companion-core/scripts/build-admin.mjs')],
    {
      cwd: path.resolve(repoRoot, 'templates/lab-companion-core'),
      env: {
        ...process.env,
        ADMIN_CONFIG: path.resolve(configPath),
        ADMIN_BUNDLE_OUT: path.resolve(bundleOutPath),
      },
      stdio: 'inherit',
    }
  );
}

function runLookerCli(profile, args, inputText) {
  const fullArgs = [...(profile ? ['--profile', profile] : []), ...args];
  return execFileSync('looker-cli', fullArgs, {
    input: inputText,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 10 * 1024 * 1024,
  });
}

function upsertProjectFile(profile, projectId, filePath, content) {
  let existing = null;
  try {
    existing = runLookerCli(profile, ['project', 'file', 'cat', projectId, filePath]);
  } catch {
    existing = null;
  }
  if (existing !== null && existing === content) {
    return false;
  }
  try {
    runLookerCli(profile, ['project', 'file', 'update', projectId, filePath, '-'], content);
  } catch {
    runLookerCli(profile, ['project', 'file', 'create', projectId, filePath, '-'], content);
  }
  return true;
}

async function runPlanOrApply(adminConfig, configPath, options) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  const modelName = adminProjectId;
  const connectionName = options.connection;
  if (!connectionName) {
    throw new Error('--connection <looker_connection_name> is required for plan/apply');
  }

  const client = new LookerClient({ workspaceRoot: repoRoot, profile: options.profile });
  const [projects, modelSets] = await Promise.all([
    client.request('GET', '/projects', { fields: 'id,name,uses_git,git_service_name' }),
    client.request('GET', '/model_sets', { fields: 'id,name,models,all_access' }),
  ]);

  const existingProject = (projects ?? []).find((p) => p.id === adminProjectId);
  const nonAdminLeaks = (modelSets ?? []).filter(
    (ms) => !ms.all_access && Array.isArray(ms.models) && ms.models.includes(modelName)
  );

  console.log(`${existingProject ? '[KEEP]' : '[CREATE]'} Isolated Admin Project "${adminProjectId}" (bare Git)`);
  console.log(`[WRITE] manifest.lkml (application: ${appName}, ${ADMIN_CORE_API_METHODS.length} admin API methods)`);
  console.log(`[WRITE] models/${modelName}.model.lkml (connection: "${connectionName}")`);
  console.log('[BUILD & UPLOAD] extensions/lab_admin.bundle.js');
  console.log(`[DEPLOY] Production branch -> /extensions/${adminProjectId}::${appName}`);
  if (nonAdminLeaks.length > 0) {
    console.warn(
      `WARNING: Non-admin Model Set(s) currently include "${modelName}": ${nonAdminLeaks.map((m) => m.name).join(', ')}. Remove immediately to enforce Admin-only isolation!`
    );
  } else {
    console.log(`[SECURITY OK] Model "${modelName}" is excluded from all non-admin Model Sets.`);
  }

  if (!options.apply) return;

  const outDir = options.outDir ? path.resolve(options.outDir) : path.resolve(path.dirname(configPath), 'admin-dist');
  fs.mkdirSync(outDir, { recursive: true });
  const bundlePath = path.join(outDir, 'lab_admin.bundle.js');
  buildAdminBundle(configPath, bundlePath);

  const manifestLkml = renderAdminManifestLkml(adminConfig);
  const modelLkml = renderAdminModelLkml(adminConfig, connectionName);
  const bundleJs = fs.readFileSync(bundlePath, 'utf8');
  fs.writeFileSync(path.join(outDir, 'manifest.lkml'), manifestLkml, 'utf8');
  fs.writeFileSync(path.join(outDir, `${modelName}.model.lkml`), modelLkml, 'utf8');

  const prevSession = await client.request('GET', '/session');
  const prevWs = prevSession?.workspace_id || 'production';

  try {
    await client.request('PATCH', '/session', undefined, { workspace_id: 'dev' });

    if (!existingProject) {
      await client.request('POST', '/projects', undefined, { name: adminProjectId });
      console.log(`Created LookML project "${adminProjectId}".`);
    }

    const projDetail = await client.request('GET', `/projects/${encodeURIComponent(adminProjectId)}`);
    if (!projDetail.uses_git) {
      await client.request('PATCH', `/projects/${encodeURIComponent(adminProjectId)}`, undefined, {
        git_remote_url: null,
        git_service_name: 'bare',
        allow_warnings: true,
        validation_required: false,
      });
      console.log(`Configured Looker-hosted bare Git repository on "${adminProjectId}".`);
    }

    const profile = options.profile || client.profile || '';
    try {
      runLookerCli(profile, ['project', 'directory', 'create', adminProjectId, 'models']);
    } catch {
      // directory may already exist
    }
    try {
      runLookerCli(profile, ['project', 'directory', 'create', adminProjectId, 'extensions']);
    } catch {
      // directory may already exist
    }

    const changedPaths = [];
    if (upsertProjectFile(profile, adminProjectId, 'manifest.lkml', manifestLkml)) {
      changedPaths.push('manifest.lkml');
    }
    if (upsertProjectFile(profile, adminProjectId, `models/${modelName}.model.lkml`, modelLkml)) {
      changedPaths.push(`models/${modelName}.model.lkml`);
    }
    if (upsertProjectFile(profile, adminProjectId, 'extensions/lab_admin.bundle.js', bundleJs)) {
      changedPaths.push('extensions/lab_admin.bundle.js');
    }
    console.log(
      changedPaths.length > 0
        ? `Updated ${changedPaths.length} file(s): ${changedPaths.join(', ')}.`
        : 'All project files already up to date.'
    );

    const valRes = await client.request('POST', `/projects/${encodeURIComponent(adminProjectId)}/validate`);
    const fatalErrors = (valRes?.errors ?? []).filter((e) => !e.severity || e.severity === 'fatal' || e.severity === 'error');
    if (fatalErrors.length > 0) {
      throw new Error(`LookML validation failed on ${adminProjectId}: ${JSON.stringify(fatalErrors.slice(0, 3))}`);
    }
    console.log(`Validated "${adminProjectId}" with 0 LookML errors.`);

    // Register model configuration if not present
    try {
      await client.request('POST', '/lookml_models', undefined, {
        name: modelName,
        project_name: adminProjectId,
        unlimited_db_connections: false,
        allowed_db_connection_names: [connectionName],
      });
      console.log(`Registered LookML model "${modelName}".`);
    } catch {
      // Model already configured
    }

    if (changedPaths.length > 0) {
      try {
        runLookerCli(profile, [
          'project',
          'commit',
          adminProjectId,
          ...changedPaths,
          '-m',
          'Deploy LookLab Admin Instructor Console',
        ]);
      } catch (commitErr) {
        const msg = String(commitErr?.stderr || commitErr?.message || '');
        if (!/nothing to commit|no changes/i.test(msg)) {
          throw new Error(`Failed to commit ${adminProjectId}: ${msg}`);
        }
      }
    }
    runLookerCli(profile, ['project', 'deploy', adminProjectId]);
    console.log(`Deployed "${adminProjectId}" to Production -> /extensions/${adminProjectId}::${appName}`);
  } finally {
    await client.request('PATCH', '/session', undefined, { workspace_id: prevWs }).catch(() => {});
  }

  // Post-deploy production verification
  const prodFiles = await client.request('GET', `/projects/${encodeURIComponent(adminProjectId)}/files`);
  if (!Array.isArray(prodFiles) || !prodFiles.some((f) => f.path === 'manifest.lkml')) {
    throw new Error(`Post-deploy check failed: manifest.lkml not present in Production for "${adminProjectId}".`);
  }
  console.log(`Verified Production files for "${adminProjectId}": ${prodFiles.map((f) => f.path).join(', ')}`);
}

function parseArgs(argv) {
  const out = { cmd: argv[0] || '' };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.cmd || !args.config) {
    console.error(
      'Usage: node scripts/provision-admin-console.mjs <manifest|build|runbook|plan|apply> --config <admin-config.json> [--connection <conn>] [--profile <looker-cli-profile>] [--out <path>]'
    );
    process.exit(1);
  }
  const configPath = path.resolve(args.config);
  const adminConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  if (args.cmd === 'manifest') {
    const text = renderAdminManifestLkml(adminConfig);
    if (args.out) {
      fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
      fs.writeFileSync(path.resolve(args.out), text, 'utf8');
      console.log(`Wrote ${args.out}`);
    } else {
      process.stdout.write(text);
    }
  } else if (args.cmd === 'build') {
    const outPath = args.out ? path.resolve(args.out) : path.resolve(path.dirname(configPath), 'admin-dist/lab_admin.bundle.js');
    buildAdminBundle(configPath, outPath);
  } else if (args.cmd === 'runbook') {
    const md = generateAdminConsoleRunbook(adminConfig, args.connection);
    if (args.out) {
      fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
      fs.writeFileSync(path.resolve(args.out), md, 'utf8');
      console.log(`Wrote ${args.out}`);
    } else {
      process.stdout.write(md);
    }
  } else if (args.cmd === 'plan' || args.cmd === 'apply') {
    await runPlanOrApply(adminConfig, configPath, {
      apply: args.cmd === 'apply',
      connection: args.connection,
      profile: args.profile,
      outDir: args['out-dir'],
    });
  } else {
    console.error(`Unknown subcommand "${args.cmd}". Expected: manifest | build | runbook | plan | apply`);
    process.exit(1);
  }
}
