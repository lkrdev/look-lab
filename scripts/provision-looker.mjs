#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from './lib/looker-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const FORBIDDEN_LEARNER_PERMS = ['admin_agents', 'deploy'];
const VALID_PROVISIONING_MODES = new Set([
  'greenfield_cohorts',
  'additive_existing_groups',
  'model_only',
]);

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

export function resolveProvisioningMode(manifest) {
  return manifest?.provisioningMode || 'greenfield_cohorts';
}

export function resolveManifestModels(manifest) {
  if (Array.isArray(manifest?.modelNames) && manifest.modelNames.length > 0) {
    return Array.from(new Set(manifest.modelNames.map((m) => String(m).trim()).filter(Boolean)));
  }
  if (manifest?.modelName) {
    return [String(manifest.modelName).trim()];
  }
  return [];
}

export function resolveManifestBundleFile(manifest) {
  const appName = manifest?.applicationName || 'lab_companion';
  if (manifest?.bundleFile) return String(manifest.bundleFile);
  return appName === 'lab_companion'
    ? 'extensions/lab_companion.bundle.js'
    : `extensions/${appName}.bundle.js`;
}

export function validateProvisionManifest(manifest) {
  const errors = [];
  const models = resolveManifestModels(manifest);
  if (!manifest?.projectId || models.length === 0) {
    errors.push('provision-manifest.json requires projectId and modelName (or non-empty modelNames[])');
  }
  const mode = resolveProvisioningMode(manifest);
  if (!VALID_PROVISIONING_MODES.has(mode)) {
    errors.push(
      `Invalid provisioningMode "${mode}". Expected one of: ${Array.from(VALID_PROVISIONING_MODES).join(', ')}`
    );
  }
  if (mode === 'additive_existing_groups') {
    const hasExistingMs = Array.isArray(manifest?.existingModelSets) && manifest.existingModelSets.length > 0;
    const hasCohorts = Array.isArray(manifest?.cohorts) && manifest.cohorts.length > 0;
    if (!hasExistingMs && !hasCohorts) {
      errors.push(
        'provisioningMode "additive_existing_groups" requires existingModelSets[] and/or cohorts[] referencing existing Looker groups'
      );
    }
  }
  for (const cohort of manifest?.cohorts ?? []) {
    const perms =
      cohort.permissions ?? (cohort.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
    for (const bad of FORBIDDEN_LEARNER_PERMS) {
      if (perms.includes(bad)) {
        errors.push(
          `Security guardrail violation on cohort "${cohort.name || cohort.existingGroupName || cohort.groupName}": learner permission set MUST NOT include "${bad}".`
        );
      }
    }
  }
  return errors;
}

function shouldSetLandingPage(manifest, cohort, mode) {
  if (typeof cohort?.setLandingPage === 'boolean') return cohort.setLandingPage;
  if (typeof manifest?.setLandingPage === 'boolean') return manifest.setLandingPage;
  return mode === 'greenfield_cohorts';
}

export function generateAdminRunbook(manifest) {
  const mode = resolveProvisioningMode(manifest);
  const models = resolveManifestModels(manifest);
  const appName = manifest.applicationName || 'lab_companion';
  const bundleFile = resolveManifestBundleFile(manifest);
  const landingPath = `/extensions/${manifest.projectId}::${appName}`;
  const cohorts = manifest.cohorts ?? [];
  const existingModelSets = manifest.existingModelSets ?? [];
  const existingProject = Boolean(manifest.existingProject);

  const deployStepLines = existingProject
    ? [
        '### Step A — Register Extension in Existing LookML Project (Non-Destructive Merge)',
        `1. Upsert **only** the \`application: ${appName}\` block into the existing \`manifest.lkml\` on project **${manifest.projectId}** (preserving all existing constants, dependencies, and applications):`,
        '   ```bash',
        `   node scripts/sync-manifest.mjs --spec <lab-spec.json> --merge --out <path/to/${manifest.projectId}/manifest.lkml>`,
        '   # Or print only the application block to paste manually:',
        '   node scripts/sync-manifest.mjs --spec <lab-spec.json> --snippet',
        '   ```',
        `2. Commit the merged \`manifest.lkml\` and \`${bundleFile}\` to the \`${manifest.productionBranch || 'main'}\` branch of **${manifest.projectId}** (never push a \`solution\` branch or \`ANSWER_KEY.md\`).`,
        '3. Ensure Extension Framework is enabled under **Admin -> Platform -> Applications**.',
        `4. Deploy **${manifest.projectId}** to Production (preserving existing project Git settings) and verify the portal loads at \`${landingPath}\`.`,
      ]
    : [
        '### Step A — Deploy LookML Project & Extension Bundle',
        `1. Commit \`manifest.lkml\` and \`${bundleFile}\` to the \`${manifest.productionBranch || 'master'}\` branch of project **${manifest.projectId}** (never push a \`solution\` branch or \`ANSWER_KEY.md\`).`,
        '2. Ensure Extension Framework is enabled under **Admin -> Platform -> Applications**.',
        `3. Deploy **${manifest.projectId}** to Production (extensions in \`manifest.lkml\` are only visible to learners once deployed to Production).`,
        `4. Verify portal loads at \`${landingPath}\`.`,
      ];

  let rbacSection = '';
  if (mode === 'model_only') {
    rbacSection = [
      '### Step B — Additive Model & Extension Access (Existing Customer RBAC / IaC)',
      '',
      'This lab uses **`provisioningMode: "model_only"`**: do **NOT** create duplicate user groups or overwrite existing production `landing_page` attributes.',
      '',
      `- **Model(s) to Grant Access To**: ${models.map((m) => `\`${m}\``).join(', ')}`,
      `- **Extension Portal URL**: \`${landingPath}\` (automatically visible to any user whose Role includes a Model Set containing ${models.map((m) => `\`${m}\``).join(' / ')})`,
      '- **Minimum Consumer Track Permissions**: ' + DEFAULT_CONSUMER_PERMISSIONS.map((p) => `\`${p}\``).join(', '),
      '- **Additional Developer Track Permissions**: `develop`, `see_lookml`, `use_sql_runner`, `see_pdts`, `see_datagroups`',
      '- **CRITICAL Exclusions**: Do **NOT** grant `admin_agents` (exposes all instance-wide agents) or `deploy` (allows overwriting production `master`/`main`).',
      '- **Landing Page**: Share the direct portal URL above rather than overriding existing users\' default Looker `landing_page`.',
    ].join('\n');
  } else if (mode === 'additive_existing_groups') {
    const msLines =
      existingModelSets.length > 0
        ? [
            '### Step B1 — Additive Model Set Expansion (Preserve Existing Models)',
            ...existingModelSets.map((ms) => {
              const label = typeof ms === 'string' ? ms : ms.name || `Model Set #${ms.id}`;
              return `- Append model(s) ${models.map((m) => `\`${m}\``).join(', ')} to existing Model Set **${label}** (never remove existing production models).`;
            }),
            '',
          ]
        : [];
    const cohortLines = cohorts.map((c, idx) => {
      const targetGroup = c.existingGroupName || c.groupName || `Group #${c.groupId}`;
      const perms =
        c.permissions ?? (c.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
      const setLp = shouldSetLandingPage(manifest, c, mode);
      return [
        `### Additive Cohort ${idx + 1}: ${c.name || targetGroup} (${c.track === 'developer' ? 'Data Modelers / Developers' : 'Data Consumers & Explorers'})`,
        '',
        `- **Existing Group**: \`${targetGroup}\`${c.groupId ? ` (ID: \`${c.groupId}\`)` : ''}`,
        c.roleName
          ? `- **Additive Lab Role**: \`${c.roleName}\` (binds Permission Set \`${c.permissionSetName}\` + Model Set \`${manifest.modelSetName}\`; attached alongside existing production roles)`
          : '- **Mode**: Audit existing group roles for required lab permissions without mutating existing corporate Permission Sets',
        `- **Expected Minimum Permissions**: ${perms.map((p) => `\`${p}\``).join(', ')}`,
        '- **CRITICAL Exclusions**: Do **NOT** grant `admin_agents` or `deploy` on learner roles.',
        setLp
          ? `- **User Attribute (\`landing_page\`)**: Explicitly opted in -> \`${landingPath}\``
          : `- **User Attribute (\`landing_page\`)**: **Preserved (not modified)** — share \`${landingPath}\` directly so existing production workflows stay intact.`,
      ].join('\n');
    });
    rbacSection = [...msLines, ...cohortLines].join('\n\n');
  } else {
    const cohortSections = cohorts
      .map((c, idx) => {
        const perms =
          c.permissions ?? (c.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
        const setLp = shouldSetLandingPage(manifest, c, mode);
        return [
          `### Cohort ${idx + 1}: ${c.name} (${c.track === 'developer' ? 'Data Modelers / Developers' : 'Data Consumers & Explorers'})`,
          '',
          `- **Group Name**: \`${c.groupName}\``,
          `- **Permission Set Name**: \`${c.permissionSetName}\``,
          `- **Role Name**: \`${c.roleName}\` (binds Permission Set + Model Set \`${manifest.modelSetName}\`)`,
          `- **Permissions**: ${perms.map((p) => `\`${p}\``).join(', ')}`,
          '- **CRITICAL Exclusions**: Do **NOT** grant `admin_agents` (exposes all instance-wide agents) or `deploy` (allows overwriting production `master`).',
          setLp
            ? `- **User Attribute (\`landing_page\`)**: Assign Group \`${c.groupName}\` -> \`${landingPath}\``
            : `- **User Attribute (\`landing_page\`)**: **Not modified** — share \`${landingPath}\` directly.`,
        ].join('\n');
      })
      .join('\n\n');

    rbacSection = [
      '### Step B — Create Scoped Model Set',
      `- **Admin -> Users -> Roles -> New Model Set**: Name \`${manifest.modelSetName}\`, select ONLY model(s): ${models.map((m) => `\`${m}\``).join(', ')}.`,
      '',
      cohortSections,
    ].join('\n');
  }

  return [
    `# Looker Admin Handoff & Provisioning Runbook — ${manifest.title || manifest.projectId}`,
    '',
    `Provisioning Mode: \`${mode}\` · Project Topology: \`${existingProject ? 'existing_project' : 'dedicated_project'}\``,
    '',
    'Use this runbook to provision the Look Lab Extension Portal, RBAC access, and production deployment on your Looker instance.',
    '',
    '## 1. Automated Provisioning Option (Looker Admin CLI)',
    '',
    'If you have Looker Admin permissions and `looker-cli` authenticated (`looker-cli session login --oauth`):',
    '',
    '```bash',
    '# 1. Preview changes (read-only plan)',
    `node scripts/provision-looker.mjs plan --manifest ${manifest._sourcePath || 'provision-manifest.json'}`,
    '',
    mode === 'model_only'
      ? '# 2. (model_only mode makes no Group/Role API mutations — apply model access via your IdP/Terraform/Admin UI)'
      : '# 2. Apply planned RBAC updates (additive or cohort-scoped)',
    ...(mode === 'model_only'
      ? []
      : [`node scripts/provision-looker.mjs apply --manifest ${manifest._sourcePath || 'provision-manifest.json'}`]),
    '',
    '# 3. Deploy production branch (preserves active instructor dev branches)',
    `node scripts/provision-looker.mjs deploy --manifest ${manifest._sourcePath || 'provision-manifest.json'}`,
    '```',
    '',
    '## 2. Manual Looker Admin UI Checklist (Zero-CLI Option)',
    '',
    ...deployStepLines,
    '',
    rbacSection,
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

function collectGroupEffectivePermissions(groupId, roles, roleGroupMap) {
  const perms = new Set();
  for (const role of roles ?? []) {
    const memberGroupIds = roleGroupMap.get(String(role.id)) ?? [];
    if (memberGroupIds.includes(String(groupId))) {
      for (const p of role.permission_set?.permissions ?? []) {
        perms.add(p);
      }
    }
  }
  return perms;
}

export async function runPlanOrApply(manifest, apply, client = new LookerClient({ workspaceRoot: repoRoot })) {
  const errors = validateProvisionManifest(manifest);
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  const mode = resolveProvisioningMode(manifest);
  const models = resolveManifestModels(manifest);
  const landingPath = `/extensions/${manifest.projectId}::${manifest.applicationName || 'lab_companion'}`;

  if (mode === 'model_only') {
    console.log(`[MODE: model_only] No Group, Permission Set, Role, or landing_page mutations will be performed.`);
    console.log(`[ACCESS DELTA] Grant learners access to model(s): [${models.join(', ')}]`);
    console.log(`[PORTAL URL] ${landingPath}`);
    console.log(`[SECURITY] Never grant admin_agents or deploy on learner roles.`);
    return { mode, models, landingPath, mutated: false };
  }

  const [groups, modelSets, permSets, roles, userAttrs] = await Promise.all([
    client.request('GET', '/groups'),
    client.request('GET', '/model_sets'),
    client.request('GET', '/permission_sets'),
    client.request('GET', '/roles'),
    client.request('GET', '/user_attributes'),
  ]);

  const landingAttr = (userAttrs ?? []).find((a) => a.name === 'landing_page');

  if (mode === 'additive_existing_groups') {
    const actions = [];

    // 1. Additive Model Set expansion (append lab models without removing any existing models)
    for (const msTarget of manifest.existingModelSets ?? []) {
      const targetName = typeof msTarget === 'string' ? msTarget : msTarget?.name;
      const targetId = typeof msTarget === 'object' && msTarget?.id ? String(msTarget.id) : null;
      const found = (modelSets ?? []).find(
        (m) => (targetId && String(m.id) === targetId) || (targetName && m.name === targetName)
      );
      if (!found) {
        throw new Error(`Existing Model Set not found: "${targetName || targetId}"`);
      }
      const existingModels = Array.isArray(found.models) ? found.models : [];
      const toAdd = models.filter((m) => !existingModels.includes(m));
      if (toAdd.length === 0) {
        console.log(`[KEEP] Existing Model Set "${found.name}" already includes [${models.join(', ')}]`);
        actions.push({ action: 'keep_model_set', name: found.name });
      } else {
        const mergedModels = Array.from(new Set([...existingModels, ...toAdd]));
        console.log(
          `[PATCH] Existing Model Set "${found.name}" (+add model(s): ${toAdd.join(', ')}; preserving ${existingModels.length} existing model(s))`
        );
        actions.push({ action: 'patch_model_set', id: found.id, name: found.name, added: toAdd });
        if (apply) {
          await client.request('PATCH', `/model_sets/${found.id}`, undefined, {
            name: found.name,
            models: mergedModels,
          });
        }
      }
    }

    // 2. Optional scoped Model Set when attaching an additive lab Role to existing Groups
    const cohortsWithRoles = (manifest.cohorts ?? []).filter((c) => Boolean(c.roleName));
    let scopedModelSet = null;
    if (cohortsWithRoles.length > 0 && manifest.modelSetName) {
      scopedModelSet = (modelSets ?? []).find((m) => m.name === manifest.modelSetName);
      const existingMsModels = Array.isArray(scopedModelSet?.models) ? scopedModelSet.models : [];
      const missingMsModels = scopedModelSet ? models.filter((m) => !existingMsModels.includes(m)) : [];
      if (!scopedModelSet) {
        console.log(`[CREATE] Scoped Model Set "${manifest.modelSetName}" -> models: [${models.join(', ')}]`);
        if (apply) {
          scopedModelSet = await client.request('POST', '/model_sets', undefined, {
            name: manifest.modelSetName,
            models,
          });
        }
      } else if (missingMsModels.length > 0) {
        console.log(`[PATCH] Scoped Model Set "${manifest.modelSetName}" (+add: ${missingMsModels.join(', ')})`);
        if (apply) {
          scopedModelSet = await client.request('PATCH', `/model_sets/${scopedModelSet.id}`, undefined, {
            name: scopedModelSet.name,
            models: Array.from(new Set([...existingMsModels, ...missingMsModels])),
          });
        }
      } else {
        console.log(`[KEEP] Scoped Model Set "${manifest.modelSetName}" -> models: [${existingMsModels.join(', ')}]`);
      }
    }

    // Build role->group map for read-only permission gap audit on existing groups
    const roleGroupMap = new Map();
    if ((manifest.cohorts ?? []).length > 0) {
      await Promise.all(
        (roles ?? []).map(async (r) => {
          const rgs = await client.request('GET', `/roles/${r.id}/groups`).catch(() => []);
          roleGroupMap.set(
            String(r.id),
            (rgs ?? []).map((g) => String(g.id))
          );
        })
      );
    }

    for (const c of manifest.cohorts ?? []) {
      const lookupName = c.existingGroupName || c.groupName;
      const lookupId = c.groupId ? String(c.groupId) : null;
      const grp = (groups ?? []).find(
        (g) => (lookupId && String(g.id) === lookupId) || (lookupName && g.name === lookupName)
      );
      if (!grp) {
        throw new Error(
          `Existing Group not found for additive cohort "${c.name || lookupName || lookupId}" (expected existing group; will not auto-create in additive_existing_groups mode)`
        );
      }
      const requiredPerms =
        c.permissions ?? (c.track === 'developer' ? DEFAULT_DEVELOPER_PERMISSIONS : DEFAULT_CONSUMER_PERMISSIONS);
      const currentPerms = collectGroupEffectivePermissions(grp.id, roles, roleGroupMap);
      const missingPerms = requiredPerms.filter((p) => !currentPerms.has(p));

      if (missingPerms.length === 0) {
        console.log(`[AUDIT OK] Existing Group "${grp.name}" (id=${grp.id}) already satisfies all ${requiredPerms.length} lab permissions.`);
      } else {
        console.log(
          `[AUDIT GAP] Existing Group "${grp.name}" (id=${grp.id}) is missing ${missingPerms.length} recommended lab perm(s): ${missingPerms.join(', ')}`
        );
      }
      actions.push({ action: 'audit_group', groupId: grp.id, groupName: grp.name, missingPerms });

      if (c.roleName) {
        const psetName = c.permissionSetName || `${c.roleName} Permissions`;
        let pset = (permSets ?? []).find((p) => p.name === psetName);
        if (!pset) {
          console.log(`[CREATE] Additive Permission Set "${psetName}" (${requiredPerms.length} perms; admin_agents & deploy excluded)`);
          if (apply) {
            pset = await client.request('POST', '/permission_sets', undefined, {
              name: psetName,
              permissions: requiredPerms,
            });
          }
        } else {
          console.log(`[KEEP] Additive Permission Set "${psetName}"`);
        }

        let role = (roles ?? []).find((r) => r.name === c.roleName);
        console.log(`${role ? '[KEEP]' : '[CREATE]'} Additive Lab Role "${c.roleName}" -> attach to existing Group "${grp.name}"`);
        if (apply && !role && pset?.id && scopedModelSet?.id) {
          role = await client.request('POST', '/roles', undefined, {
            name: c.roleName,
            permission_set_id: pset.id,
            model_set_id: scopedModelSet.id,
          });
        }
        if (apply && role?.id) {
          const existingRoleGroups = await client.request('GET', `/roles/${role.id}/groups`).catch(() => []);
          const ids = Array.from(new Set([...(existingRoleGroups ?? []).map((g) => g.id), grp.id]));
          await client.request('PUT', `/roles/${role.id}/groups`, undefined, ids);
        }
        actions.push({ action: 'attach_additive_role', groupId: grp.id, roleName: c.roleName });
      }

      if (shouldSetLandingPage(manifest, c, mode)) {
        console.log(`[SET] User Attribute landing_page (id=${landingAttr?.id ?? '?'}) for Group "${grp.name}" -> ${landingPath}`);
        if (apply && landingAttr?.id) {
          await client.request('POST', `/groups/${grp.id}/attribute_values/${landingAttr.id}`, undefined, {
            value: landingPath,
          });
        }
      } else {
        console.log(`[PRESERVE] Keeping existing landing_page for Group "${grp.name}" (share ${landingPath} directly)`);
      }
    }

    return { mode, models, landingPath, actions };
  }

  // Default: greenfield_cohorts
  let modelSet = (modelSets ?? []).find((m) => m.name === manifest.modelSetName);
  const existingMsModels = Array.isArray(modelSet?.models) ? modelSet.models : [];
  const missingMsModels = modelSet ? models.filter((m) => !existingMsModels.includes(m)) : [];
  if (!modelSet) {
    console.log(`[CREATE] Model Set "${manifest.modelSetName}" -> models: [${models.join(', ')}]`);
    if (apply) {
      modelSet = await client.request('POST', '/model_sets', undefined, {
        name: manifest.modelSetName,
        models,
      });
    }
  } else if (missingMsModels.length > 0) {
    console.log(`[PATCH] Model Set "${manifest.modelSetName}" (+add model(s): ${missingMsModels.join(', ')})`);
    if (apply) {
      modelSet = await client.request('PATCH', `/model_sets/${modelSet.id}`, undefined, {
        name: modelSet.name,
        models: Array.from(new Set([...existingMsModels, ...missingMsModels])),
      });
    }
  } else {
    console.log(`[KEEP] Model Set "${manifest.modelSetName}" -> models: [${models.join(', ')}]`);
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

    if (shouldSetLandingPage(manifest, c, mode)) {
      console.log(`[SET] User Attribute landing_page (id=${landingAttr?.id ?? '?'}) for Group "${c.groupName}" -> ${landingPath}`);
      if (apply && landingAttr?.id && grp?.id) {
        await client.request('POST', `/groups/${grp.id}/attribute_values/${landingAttr.id}`, undefined, {
          value: landingPath,
        });
      }
    } else {
      console.log(`[PRESERVE] Keeping existing landing_page for Group "${c.groupName}"`);
    }
  }

  return { mode, models, landingPath };
}

export async function runDeploy(manifest, client = new LookerClient({ workspaceRoot: repoRoot })) {
  const branch = manifest.productionBranch || 'master';
  const existingProject = Boolean(manifest.existingProject);
  const prevSession = await client.request('GET', '/session');
  const prevWorkspace = prevSession?.workspace_id || 'production';

  if (prevWorkspace !== 'dev') {
    await client.request('PATCH', '/session', undefined, { workspace_id: 'dev' });
  }
  try {
    if (existingProject) {
      const proj = await client.request('GET', `/projects/${manifest.projectId}`).catch(() => null);
      if (proj && proj.git_release_mgmt_enabled === false) {
        await client.request('PATCH', `/projects/${manifest.projectId}`, undefined, {
          git_release_mgmt_enabled: true,
        });
      }
      console.log(`Preserving existing project Git settings on "${manifest.projectId}".`);
    } else {
      await client.request('PATCH', `/projects/${manifest.projectId}`, undefined, {
        git_production_branch_name: branch,
        git_release_mgmt_enabled: true,
        allow_warnings: true,
        validation_required: true,
      });
    }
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
    } else if (argv[i].startsWith('--')) {
      flags[argv[i].slice(2)] = true;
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
    try {
      await runPlanOrApply(manifest, cmd === 'apply');
    } catch (err) {
      console.error(`ERROR: ${err.message}`);
      process.exit(1);
    }
  } else if (cmd === 'deploy') {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(flags.manifest), 'utf8'));
    if (flags['existing-project']) manifest.existingProject = true;
    await runDeploy(manifest);
  } else if (cmd === 'api-keys') {
    await runApiKeys(flags._sub || 'status', flags['group-id']);
  } else {
    console.error('Usage: node scripts/provision-looker.mjs <plan|apply|deploy|runbook|api-keys> ...');
    process.exit(1);
  }
}
