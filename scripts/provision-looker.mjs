#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from './lib/looker-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const FORBIDDEN_LEARNER_PERMS = ['admin_agents', 'deploy'];

export const DEFAULT_CONSUMER_PERMISSIONS = [
  'access_data',
  'see_lookml_dashboards',
  'see_looks',
  'see_user_dashboards',
  'explore',
  'create_table_calculations',
  'create_custom_fields',
  'can_override_vis_config',
  'see_sql',
  'see_drill_overlay',
  'clear_cache_refresh',
  'save_content',
  'save_looks',
  'save_dashboards',
  'save_agents',
  'gemini_in_looker',
  'chat_with_agent',
  'chat_with_explore',
  'download_with_limit',
  'schedule_look_emails',
  'create_alerts',
  'follow_alerts',
];

export const DEFAULT_DEVELOPER_PERMISSIONS = [
  ...DEFAULT_CONSUMER_PERMISSIONS,
  'develop',
  'see_lookml',
  'use_sql_runner',
  'see_pdts',
  'see_datagroups',
];

export function validateProvisionManifest(manifest) {
  const errors = [];
  if (!manifest?.projectId || !manifest?.modelName) {
    errors.push('provision-manifest.json requires projectId and modelName');
  }
  for (const cohort of manifest?.cohorts ?? []) {
    const perms = cohort.permissions ?? (cohort.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
    for (const bad of FORBIDDEN_LEARNER_PERMS) {
      if (perms.includes(bad)) {
        errors.push(
          `Security guardrail violation on cohort "${cohort.name}": learner permission set MUST NOT include "${bad}".`
        );
      }
    }
  }
  return errors;
}

export function generateAdminRunbook(manifest) {
  const appName = manifest.applicationName || 'lab_companion';
  const landingPath = `/extensions/${manifest.projectId}::${appName}`;
  const cohorts = manifest.cohorts ?? [];

  const cohortSections = cohorts
    .map((c, idx) => {
      const perms =
        c.permissions ?? (c.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
      return [
        `### Cohort ${idx + 1}: ${c.name} (${c.track === 'developer' ? 'Data Modelers / Developers' : 'Data Consumers & Explorers'})`,
        '',
        `- **Group Name**: \`${c.groupName}\``,
        `- **Permission Set Name**: \`${c.permissionSetName}\``,
        `- **Role Name**: \`${c.roleName}\` (binds Permission Set + Model Set \`${manifest.modelSetName}\`)`,
        `- **Permissions**: ${perms.map((p) => `\`${p}\``).join(', ')}`,
        '- **CRITICAL Exclusions**: Do **NOT** grant `admin_agents` (exposes all instance-wide agents) or `deploy` (allows overwriting production `master`).',
        `- **User Attribute (\`landing_page\`)**: Assign Group \`${c.groupName}\` -> \`${landingPath}\``,
      ].join('\n');
    })
    .join('\n\n');

  return [
    `# Looker Admin Handoff & Provisioning Runbook — ${manifest.title || manifest.projectId}`,
    '',
    'Use this runbook to provision the LookLab Extension Portal, two-cohort RBAC isolation, and production deployment on your Looker instance.',
    '',
    '## 1. Automated Provisioning Option (Looker Admin CLI)',
    '',
    'If you have Looker Admin permissions and `looker-cli` authenticated (`looker-cli session login --oauth`):',
    '',
    '```bash',
    '# 1. Preview changes (read-only plan)',
    `node scripts/provision-looker.mjs plan --manifest ${manifest._sourcePath || 'provision-manifest.json'}`,
    '',
    '# 2. Apply Groups, Model Set, Permission Sets, Roles & landing_page',
    `node scripts/provision-looker.mjs apply --manifest ${manifest._sourcePath || 'provision-manifest.json'}`,
    '',
    '# 3. Deploy production branch (preserves active instructor dev branches)',
    `node scripts/provision-looker.mjs deploy --manifest ${manifest._sourcePath || 'provision-manifest.json'}`,
    '```',
    '',
    '## 2. Manual Looker Admin UI Checklist (Zero-CLI Option)',
    '',
    '### Step A — Deploy LookML Project & Extension Bundle',
    `1. Commit \`manifest.lkml\` and \`extensions/lab_companion.bundle.js\` to the \`${manifest.productionBranch || 'master'}\` branch of project **${manifest.projectId}** (never push a \`solution\` branch or \`ANSWER_KEY.md\`).`,
    `2. Ensure Extension Framework is enabled under **Admin -> Platform -> Applications**.`,
    `3. Deploy **${manifest.projectId}** to Production (extensions in \`manifest.lkml\` are only visible to learners once deployed to Production).`,
    `4. Verify portal loads at \`${landingPath}\`.`,
    '',
    '### Step B — Create Scoped Model Set',
    `- **Admin -> Users -> Roles -> New Model Set**: Name \`${manifest.modelSetName}\`, select ONLY model \`${manifest.modelName}\`.`,
    '',
    cohortSections,
    '',
    manifest.dataAppsBonusEnabled
      ? [
          '## 3. Optional Bonus Lab: Self-Service API3 Key Lifecycle',
          '',
          'If participants run the Governed Data Apps bonus lab on a restricted instance:',
          '```bash',
          '# Pre-workshop: allow learner group to self-create API3 keys at /account -> Authentication -> API Keys -> Manage',
          'node scripts/provision-looker.mjs api-keys enable --group-id <GROUP_ID>',
          '',
          '# Post-workshop: disable & auto-revoke all learner API3 keys',
          'node scripts/provision-looker.mjs api-keys disable --group-id <GROUP_ID>',
          '```',
          '',
        ].join('\n')
      : '',
  ].join('\n');
}

async function runPlanOrApply(manifest, apply) {
  const errors = validateProvisionManifest(manifest);
  if (errors.length > 0) {
    for (const e of errors) console.error(`ERROR: ${e}`);
    process.exit(1);
  }
  const client = new LookerClient({ workspaceRoot: repoRoot });
  const [groups, modelSets, permSets, roles, userAttrs] = await Promise.all([
    client.request('GET', '/groups'),
    client.request('GET', '/model_sets'),
    client.request('GET', '/permission_sets'),
    client.request('GET', '/roles'),
    client.request('GET', '/user_attributes'),
  ]);

  const landingAttr = (userAttrs ?? []).find((a) => a.name === 'landing_page');
  const landingPath = `/extensions/${manifest.projectId}::${manifest.applicationName || 'lab_companion'}`;

  let modelSet = (modelSets ?? []).find((m) => m.name === manifest.modelSetName);
  console.log(`${modelSet ? '[KEEP]' : '[CREATE]'} Model Set "${manifest.modelSetName}" -> models: [${manifest.modelName}]`);
  if (apply && !modelSet) {
    modelSet = await client.request('POST', '/model_sets', undefined, {
      name: manifest.modelSetName,
      models: [manifest.modelName],
    });
  }

  for (const c of manifest.cohorts ?? []) {
    const perms = c.permissions ?? (c.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
    let grp = (groups ?? []).find((g) => g.name === c.groupName);
    console.log(`${grp ? '[KEEP]' : '[CREATE]'} Group "${c.groupName}"`);
    if (apply && !grp) {
      grp = await client.request('POST', '/groups', undefined, { name: c.groupName });
    }

    let pset = (permSets ?? []).find((p) => p.name === c.permissionSetName);
    const existingPerms = Array.isArray(pset?.permissions) ? pset.permissions : [];
    const missingPerms = pset ? perms.filter((p) => !existingPerms.includes(p)) : [];
    if (!pset) {
      console.log(`[CREATE] Permission Set "${c.permissionSetName}" (${perms.length} perms; admin_agents & deploy excluded)`);
      if (apply) {
        pset = await client.request('POST', '/permission_sets', undefined, {
          name: c.permissionSetName,
          permissions: perms,
        });
      }
    } else if (missingPerms.length > 0) {
      console.log(
        `[UPDATE] Permission Set "${c.permissionSetName}" (+${missingPerms.length} missing perm(s): ${missingPerms.join(', ')})`
      );
      if (apply) {
        const mergedPerms = Array.from(new Set([...existingPerms, ...missingPerms])).filter(
          (p) => !FORBIDDEN_LEARNER_PERMS.includes(p)
        );
        pset = await client.request('PATCH', `/permission_sets/${pset.id}`, undefined, {
          name: pset.name,
          permissions: mergedPerms,
        });
      }
    } else {
      console.log(`[KEEP] Permission Set "${c.permissionSetName}" (${existingPerms.length} perms; admin_agents & deploy excluded)`);
    }

    let role = (roles ?? []).find((r) => r.name === c.roleName);
    console.log(`${role ? '[KEEP]' : '[CREATE]'} Role "${c.roleName}"`);
    if (apply && !role && pset?.id && modelSet?.id) {
      role = await client.request('POST', '/roles', undefined, {
        name: c.roleName,
        permission_set_id: pset.id,
        model_set_id: modelSet.id,
      });
    }
    if (apply && role?.id && grp?.id) {
      const existingGroups = await client.request('GET', `/roles/${role.id}/groups`).catch(() => []);
      const ids = Array.from(new Set([...(existingGroups ?? []).map((g) => g.id), grp.id]));
      await client.request('PUT', `/roles/${role.id}/groups`, undefined, ids);
    }

    console.log(`[SET] User Attribute landing_page (id=${landingAttr?.id ?? '?'}) for Group "${c.groupName}" -> ${landingPath}`);
    if (apply && landingAttr?.id && grp?.id) {
      await client.request('POST', `/groups/${grp.id}/attribute_values/${landingAttr.id}`, undefined, {
        value: landingPath,
      });
    }
  }
}

export async function runDeploy(manifest, client = new LookerClient({ workspaceRoot: repoRoot })) {
  const branch = manifest.productionBranch || 'master';
  const prevSession = await client.request('GET', '/session');
  const prevWorkspace = prevSession?.workspace_id || 'production';

  if (prevWorkspace !== 'dev') {
    await client.request('PATCH', '/session', undefined, { workspace_id: 'dev' });
  }
  try {
    await client.request('PATCH', `/projects/${manifest.projectId}`, undefined, {
      git_production_branch_name: branch,
      git_release_mgmt_enabled: true,
      allow_warnings: true,
      validation_required: true,
    });
    await client.request('POST', `/projects/${manifest.projectId}/deploy_ref_to_production`, { branch });
    console.log(`Deployed ${manifest.projectId} branch "${branch}" to production.`);
  } finally {
    if (prevWorkspace !== 'dev') {
      try {
        await client.request('PATCH', '/session', undefined, { workspace_id: prevWorkspace });
      } catch (restoreErr) {
        console.warn(`Warning: failed to restore session workspace to "${prevWorkspace}": ${restoreErr.message}`);
      }
    }
  }
}

async function runApiKeys(action, groupId) {
  if (!groupId) {
    console.error('--group-id <id> is required for api-keys');
    process.exit(1);
  }
  const client = new LookerClient({ workspaceRoot: repoRoot });
  const users = await client.request('GET', `/groups/${groupId}/users`);
  const list = Array.isArray(users) ? users : [];

  if (action === 'status') {
    for (const u of list) {
      console.log(`user_id=${u.id} email=${u.email || '(none)'} disabled=${u.is_disabled} can_manage_api3_creds=${u.can_manage_api3_creds} personal_folder=${u.personal_folder_id}`);
    }
    return;
  }

  for (const u of list) {
    if (!u.id) continue;
    if (action === 'enable') {
      await client.request('PATCH', `/users/${u.id}`, undefined, { can_manage_api3_creds: true });
      console.log(`[ENABLED API3] user_id=${u.id}`);
    } else if (action === 'disable') {
      await client.request('PATCH', `/users/${u.id}`, undefined, { can_manage_api3_creds: false });
      console.log(`[REVOKED API3] user_id=${u.id}`);
    } else if (action === 'disable-accounts') {
      await client.request('PATCH', `/users/${u.id}`, undefined, { is_disabled: true, can_manage_api3_creds: false });
      console.log(`[DISABLED ACCOUNT] user_id=${u.id}`);
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    if (argv[i].startsWith('--') && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      flags[argv[i].slice(2)] = argv[++i];
    } else if (!argv[i].startsWith('-') && !flags._sub) {
      flags._sub = argv[i];
    }
  }

  if (cmd === 'runbook') {
    if (!flags.manifest) {
      console.error('Usage: node scripts/provision-looker.mjs runbook --manifest <provision-manifest.json> [--out <ADMIN_HANDOFF_RUNBOOK.md>]');
      process.exit(1);
    }
    const manifest = JSON.parse(fs.readFileSync(path.resolve(flags.manifest), 'utf8'));
    const errors = validateProvisionManifest(manifest);
    if (errors.length > 0) {
      for (const e of errors) console.error(`ERROR: ${e}`);
      process.exit(1);
    }
    manifest._sourcePath = flags.manifest;
    const md = generateAdminRunbook(manifest);
    if (flags.out) {
      fs.mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
      fs.writeFileSync(path.resolve(flags.out), md, 'utf8');
      console.log(`Wrote ${flags.out}`);
    } else {
      process.stdout.write(md);
    }
  } else if (cmd === 'plan' || cmd === 'apply') {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(flags.manifest), 'utf8'));
    await runPlanOrApply(manifest, cmd === 'apply');
  } else if (cmd === 'deploy') {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(flags.manifest), 'utf8'));
    await runDeploy(manifest);
  } else if (cmd === 'api-keys') {
    await runApiKeys(flags._sub || 'status', flags['group-id']);
  } else {
    console.error('Usage: node scripts/provision-looker.mjs <plan|apply|deploy|runbook|api-keys> ...');
    process.exit(1);
  }
}
