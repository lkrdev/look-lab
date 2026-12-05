#!/usr/bin/env node
/**
 * Optional Look Lab Admin Instructor Console Packager & Provisioner.
 *
 * SECURITY ARCHITECTURE:
 *   Provisions the Admin Console EITHER in its own isolated net-new LookML project (`<project_id>_admin`)
 *   OR inside an EXISTING verified admin-only LookML project (`existingProject: true` / `--existing-project`),
 *   such as an enterprise BI CoE admin-tools project whose models are ALL excluded from non-admin Model Sets.
 *
 *   Because Looker grants Extension Framework access at the Project / Model Set boundary (and `search_artifacts`
 *   is not admin-restricted by Looker API), this tool audits EVERY model belonging to the target admin project
 *   against ALL non-admin Model Sets and hard-blocks deployment if any non-admin Model Set has access.
 *
 *   This tool is STRICTLY OPT-IN — only run when the workshop author explicitly requests an Admin Console.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from './lib/looker-client.mjs';
import { upsertApplicationBlock } from './sync-manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

export const ADMIN_CORE_API_METHODS = [
  'me',
  'all_groups',
  'all_group_users',
  'search_artifacts',
  'all_git_branches',
];

export function resolveAdminBundleFile(adminConfig) {
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  if (adminConfig.bundleFile) {
    return String(adminConfig.bundleFile).replace(/"/g, '');
  }
  return appName === 'lab_admin' ? 'extensions/lab_admin.bundle.js' : `extensions/${appName}.bundle.js`;
}

export function renderAdminApplicationBlock(adminConfig) {
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  const appLabel = String(adminConfig.title || `${adminConfig.targetProjectId} Admin Console`).replace(/"/g, '');
  const bundleFile = resolveAdminBundleFile(adminConfig);

  return [
    `application: ${appName} {`,
    `  label: "${appLabel}"`,
    `  file: "${bundleFile}"`,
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
  ].join('\n');
}

export function renderAdminManifestLkml(adminConfig) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  return `project_name: "${adminProjectId}"\n\n${renderAdminApplicationBlock(adminConfig)}\n`;
}

export function renderAdminModelLkml(adminConfig, connectionName) {
  const safeConn = String(connectionName || '').replace(/"/g, '');
  const label = String(adminConfig.title || `${adminConfig.adminProjectId}`).replace(/"/g, '');
  return [
    `# Admin-only model backing the isolated Look Lab Instructor Console (${adminConfig.adminProjectId}::${adminConfig.adminApplicationName || 'lab_admin'}).`,
    '# SECURITY INVARIANT: NEVER add this model to any learner Model Set.',
    `connection: "${safeConn}"`,
    `label: "${label}"`,
    '',
  ].join('\n');
}

/**
 * Audits EVERY LookML model belonging to `adminProjectId` against every non-admin (`!all_access`) Model Set.
 * Prevents deploying `lab_admin` into a learner-accessible project (or any shared project leaked to non-admins).
 */
export function auditProjectModelIsolation(adminProjectId, lookmlModels, modelSets) {
  const projectModels = Array.from(
    new Set([
      ...(lookmlModels ?? [])
        .filter((m) => m && m.project_name === adminProjectId && m.name)
        .map((m) => String(m.name)),
      // Include default model name when auditing a net-new project not yet created
      ...((lookmlModels ?? []).some((m) => m?.project_name === adminProjectId) ? [] : [adminProjectId]),
    ])
  );

  const nonAdminLeaks = [];
  for (const ms of modelSets ?? []) {
    if (!ms || ms.all_access) continue;
    const msModels = Array.isArray(ms.models) ? ms.models : [];
    const leakedModels = projectModels.filter((pm) => msModels.includes(pm));
    if (leakedModels.length > 0) {
      nonAdminLeaks.push({
        modelSetId: ms.id,
        modelSetName: ms.name,
        models: leakedModels,
      });
    }
  }
  return { projectModels, nonAdminLeaks };
}

export function generateAdminConsoleRunbook(adminConfig, connectionName) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  const bundleFile = resolveAdminBundleFile(adminConfig);
  const existingProject = Boolean(adminConfig.existingProject);

  return [
    `# Optional Admin Instructor Console Runbook — ${adminConfig.title}`,
    '',
    existingProject
      ? `This runbook registers the **Admin-only** Looker Extension inside your **existing admin-only LookML project** (\`${adminProjectId}\`) via non-destructive \`manifest.lkml\` block upsert (preserving all existing models, constants, and applications).`
      : 'This runbook provisions an **Admin-only** Looker Extension in its own isolated LookML project so workshop instructors can monitor participant account activation, checkpoint drop-off funnels, and completion scores across all cohorts.',
    '',
    '## Security Isolation Guarantees',
    existingProject
      ? `1. **Verified Admin-Only Project Boundary**: Audits **every LookML model** in \`${adminProjectId}\` to confirm zero models appear in any non-admin Model Set. Registration is hard-blocked if learners have access to any model in \`${adminProjectId}\`.`
      : `1. **Isolated LookML Project & Model**: Lives in \`${adminProjectId}\` (model \`${adminProjectId}\`), which is **excluded from all learner Model Sets**. Non-admins cannot see the extension in the Applications menu, receive server-enforced 403/404 on the extension URL, and cannot view its source in the Looker IDE.`,
    `2. **Zero Privilege Bleed**: Learner-facing \`${adminConfig.targetProjectId}::lab_companion\` never receives \`search_artifacts\`, \`all_groups\`, or \`all_group_users\` entitlements.`,
    '3. **Runtime Fail-Closed Admin Gate**: On mount, the extension verifies `GET /user` returns `can.index_details === true && can.view_in_ui === true` before making any cohort or artifact API calls.',
    '',
    '## Automated Provisioning (Looker Admin)',
    '```bash',
    '# 1. Preview plan & verify zero non-admin Model Set exposure (read-only)',
    existingProject
      ? `node scripts/provision-admin-console.mjs plan --config <admin-config.json> --existing-project`
      : `node scripts/provision-admin-console.mjs plan --config <admin-config.json> --connection ${connectionName || '<CONNECTION_NAME>'}`,
    '',
    existingProject
      ? `# 2. Build ${bundleFile}, merge application: ${appName} into ${adminProjectId}/manifest.lkml, validate, commit & deploy`
      : '# 2. Build bundle, create isolated bare-Git LookML project, validate, commit & deploy to Production',
    existingProject
      ? `node scripts/provision-admin-console.mjs apply --config <admin-config.json> --existing-project`
      : `node scripts/provision-admin-console.mjs apply --config <admin-config.json> --connection ${connectionName || '<CONNECTION_NAME>'}`,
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

export async function runPlanOrApply(adminConfig, configPath, options, clientOverride = null) {
  const adminProjectId = adminConfig.adminProjectId || `${adminConfig.targetProjectId}_admin`;
  const appName = adminConfig.adminApplicationName || 'lab_admin';
  const bundleFile = resolveAdminBundleFile(adminConfig);
  const existingProjectMode = Boolean(options.existingProject || adminConfig.existingProject);
  const modelName = adminProjectId;
  const connectionName = options.connection;

  if (!existingProjectMode && !connectionName) {
    throw new Error('--connection <looker_connection_name> is required for net-new admin projects (or pass --existing-project)');
  }

  const client = clientOverride || new LookerClient({ workspaceRoot: repoRoot, profile: options.profile });
  const [projects, lookmlModels, modelSets] = await Promise.all([
    client.request('GET', '/projects', { fields: 'id,name,uses_git,git_service_name' }),
    client.request('GET', '/lookml_models', { fields: 'name,project_name' }).catch(() => []),
    client.request('GET', '/model_sets', { fields: 'id,name,models,all_access' }),
  ]);

  const existingProject = (projects ?? []).find((p) => p.id === adminProjectId);
  if (existingProjectMode && !existingProject) {
    throw new Error(
      `Existing admin project "${adminProjectId}" was not found in Looker (--existing-project will not create a new project).`
    );
  }

  const { projectModels, nonAdminLeaks } = auditProjectModelIsolation(adminProjectId, lookmlModels, modelSets);

  if (existingProjectMode) {
    console.log(`[EXISTING PROJECT] "${adminProjectId}" (models audited: ${projectModels.join(', ') || 'none'})`);
    console.log(`[MERGE] manifest.lkml (upsert application: ${appName} only; preserving existing manifest blocks)`);
    console.log(`[BUILD & UPLOAD] ${bundleFile}`);
    console.log(`[DEPLOY] Production branch -> /extensions/${adminProjectId}::${appName}`);
  } else {
    console.log(`${existingProject ? '[KEEP]' : '[CREATE]'} Isolated Admin Project "${adminProjectId}" (bare Git)`);
    console.log(`[WRITE] manifest.lkml (application: ${appName}, ${ADMIN_CORE_API_METHODS.length} admin API methods)`);
    console.log(`[WRITE] models/${modelName}.model.lkml (connection: "${connectionName}")`);
    console.log(`[BUILD & UPLOAD] ${bundleFile}`);
    console.log(`[DEPLOY] Production branch -> /extensions/${adminProjectId}::${appName}`);
  }

  if (nonAdminLeaks.length > 0) {
    const leakDesc = nonAdminLeaks.map((l) => `${l.modelSetName} [${l.models.join(', ')}]`).join('; ');
    const blockMsg =
      `SECURITY BLOCK: Target admin project "${adminProjectId}" exposes model(s) to non-admin Model Set(s): ${leakDesc}. ` +
      'Looker grants Extension access at the project/model-set level, so Admin Console MUST ONLY be registered in a project excluded from all non-admin Model Sets.';
    if (options.apply) {
      throw new Error(blockMsg);
    }
    console.warn(blockMsg);
  } else {
    console.log(
      `[SECURITY OK] Zero models in "${adminProjectId}" (${projectModels.join(', ') || 'none'}) appear in any non-admin Model Set.`
    );
  }

  if (!options.apply) {
    return { existingProjectMode, adminProjectId, appName, bundleFile, projectModels, nonAdminLeaks };
  }

  const outDir = options.outDir ? path.resolve(options.outDir) : path.resolve(path.dirname(configPath), 'admin-dist');
  fs.mkdirSync(outDir, { recursive: true });
  const bundlePath = path.join(outDir, path.basename(bundleFile));
  buildAdminBundle(configPath, bundlePath);
  const bundleJs = fs.readFileSync(bundlePath, 'utf8');

  const prevSession = await client.request('GET', '/session');
  const prevWs = prevSession?.workspace_id || 'production';

  try {
    await client.request('PATCH', '/session', undefined, { workspace_id: 'dev' });

    if (!existingProjectMode) {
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
    }

    const profile = options.profile || client.profile || '';
    const bundleDir = path.posix.dirname(bundleFile);
    if (!existingProjectMode) {
      try {
        runLookerCli(profile, ['project', 'directory', 'create', adminProjectId, 'models']);
      } catch {
        // directory may already exist
      }
    }
    if (bundleDir && bundleDir !== '.') {
      try {
        runLookerCli(profile, ['project', 'directory', 'create', adminProjectId, bundleDir]);
      } catch {
        // directory may already exist
      }
    }

    let finalManifestLkml;
    if (existingProjectMode) {
      let existingManifest = '';
      try {
        existingManifest = runLookerCli(profile, ['project', 'file', 'cat', adminProjectId, 'manifest.lkml']);
      } catch {
        existingManifest = '';
      }
      finalManifestLkml = existingManifest.trim()
        ? upsertApplicationBlock(existingManifest, appName, renderAdminApplicationBlock(adminConfig))
        : renderAdminManifestLkml(adminConfig);
    } else {
      finalManifestLkml = renderAdminManifestLkml(adminConfig);
    }
    fs.writeFileSync(path.join(outDir, 'manifest.lkml'), finalManifestLkml, 'utf8');

    const changedPaths = [];
    if (upsertProjectFile(profile, adminProjectId, 'manifest.lkml', finalManifestLkml)) {
      changedPaths.push('manifest.lkml');
    }
    if (!existingProjectMode) {
      const modelLkml = renderAdminModelLkml(adminConfig, connectionName);
      fs.writeFileSync(path.join(outDir, `${modelName}.model.lkml`), modelLkml, 'utf8');
      if (upsertProjectFile(profile, adminProjectId, `models/${modelName}.model.lkml`, modelLkml)) {
        changedPaths.push(`models/${modelName}.model.lkml`);
      }
    }
    if (upsertProjectFile(profile, adminProjectId, bundleFile, bundleJs)) {
      changedPaths.push(bundleFile);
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

    if (!existingProjectMode) {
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
    }

    if (changedPaths.length > 0) {
      try {
        runLookerCli(profile, [
          'project',
          'commit',
          adminProjectId,
          ...changedPaths,
          '-m',
          `Deploy Look Lab Admin Instructor Console (${appName})`,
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
  return { existingProjectMode, adminProjectId, appName, bundleFile, projectModels, nonAdminLeaks };
}

function parseArgs(argv) {
  const out = { cmd: argv[0] || '', existingProject: false, snippet: false };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--existing-project') {
      out.existingProject = true;
    } else if (a === '--snippet') {
      out.snippet = true;
    } else if (a.startsWith('--') && argv[i + 1] && !argv[i + 1].startsWith('--')) {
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
      'Usage: node scripts/provision-admin-console.mjs <manifest|build|runbook|plan|apply> --config <admin-config.json> [--connection <conn>] [--existing-project] [--snippet] [--profile <looker-cli-profile>] [--out <path>]'
    );
    process.exit(1);
  }
  const configPath = path.resolve(args.config);
  const adminConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (args.existingProject) adminConfig.existingProject = true;

  if (args.cmd === 'manifest') {
    const text = args.snippet ? `${renderAdminApplicationBlock(adminConfig)}\n` : renderAdminManifestLkml(adminConfig);
    if (args.out) {
      fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
      fs.writeFileSync(path.resolve(args.out), text, 'utf8');
      console.log(`Wrote ${args.out}`);
    } else {
      process.stdout.write(text);
    }
  } else if (args.cmd === 'build') {
    const bundleFile = resolveAdminBundleFile(adminConfig);
    const outPath = args.out
      ? path.resolve(args.out)
      : path.resolve(path.dirname(configPath), 'admin-dist', path.basename(bundleFile));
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
      existingProject: args.existingProject,
      connection: args.connection,
      profile: args.profile,
      outDir: args['out-dir'],
    });
  } else {
    console.error(`Unknown subcommand "${args.cmd}". Expected: manifest | build | runbook | plan | apply`);
    process.exit(1);
  }
}
