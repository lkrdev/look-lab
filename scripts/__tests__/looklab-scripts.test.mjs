import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseLookerCliConfig, validateApiPath } from '../lib/looker-client.mjs';
import { buildAuthorizeUrl, createPkcePair, normalizeHttpsBaseUrl } from '../lib/oauth-pkce.mjs';
import {
  ADMIN_CORE_API_METHODS,
  auditProjectModelIsolation,
  generateAdminConsoleRunbook,
  renderAdminApplicationBlock,
  renderAdminManifestLkml,
  renderAdminModelLkml,
  resolveAdminBundleFile,
  runPlanOrApply as runAdminPlanOrApply,
} from '../provision-admin-console.mjs';
import {
  DEFAULT_CONSUMER_PERMISSIONS,
  DEFAULT_DEVELOPER_PERMISSIONS,
  generateAdminRunbook,
  runDeploy,
  runPlanOrApply,
  validateProvisionManifest,
} from '../provision-looker.mjs';
import {
  collectExternalOrigins,
  deriveCoreApiMethods,
  renderApplicationBlock,
  renderManifestLkml,
  resolveBundleFile,
  upsertApplicationBlock,
} from '../sync-manifest.mjs';
import { validateSpecStatic } from '../verify-lab.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

test('parseLookerCliConfig parses default profile and profiles without external deps', () => {
  const sample = `
default: my-looker
profiles:
  my-looker:
    host: demo.looker.example.com
    port: 443
    access_token: tok123
    refresh_token: ref456
    expiration: 2026-12-31T00:00:00Z
`;
  const parsed = parseLookerCliConfig(sample);
  assert.equal(parsed.defaultProfile, 'my-looker');
  assert.equal(parsed.profiles['my-looker'].host, 'demo.looker.example.com');
  assert.equal(parsed.profiles['my-looker'].access_token, 'tok123');
});

test('validateApiPath rejects traversal, protocol smuggling, and non-leading-slash paths', () => {
  assert.equal(
    validateApiPath('/lookml_models/ecommerce_lab/explores/order_items'),
    '/lookml_models/ecommerce_lab/explores/order_items'
  );
  assert.throws(() => validateApiPath('../etc/passwd'));
  assert.throws(() => validateApiPath('/projects/../users'));
  assert.throws(() => validateApiPath('https://evil.example/users'));
  assert.throws(() => validateApiPath('//evil.example/users'));
});

test('PKCE helpers enforce HTTPS and generate S256 authorize URL', () => {
  assert.equal(normalizeHttpsBaseUrl('demo.looker.example.com'), 'https://demo.looker.example.com');
  assert.throws(() => normalizeHttpsBaseUrl('http://insecure.example.com'));
  const pair = createPkcePair();
  assert.ok(pair.verifier.length >= 43);
  assert.ok(pair.challenge.length >= 40);
  const url = buildAuthorizeUrl({
    baseUrl: 'https://demo.looker.example.com',
    clientId: 'looklab-custom',
    redirectUri: 'http://127.0.0.1:8780/callback',
    challenge: pair.challenge,
    state: pair.state,
  });
  assert.match(url, /^https:\/\/demo\.looker\.example\.com\/auth\?/);
  assert.match(url, /code_challenge_method=S256/);
  assert.match(url, /scope=cors_api/);
});

test('sync-manifest derives least-privilege entitlements for Consumer-only vs Full eCommerce Workshop specs', () => {
  const coeSpec = JSON.parse(fs.readFileSync(path.resolve(repoRoot, 'examples/coe-analyst-onboarding/lab-spec.json'), 'utf8'));
  const coeMethods = deriveCoreApiMethods(coeSpec);
  assert.ok(coeMethods.includes('search_boards'));
  assert.ok(coeMethods.includes('search_alerts'));
  assert.ok(!coeMethods.includes('validate_project'));
  assert.ok(!coeMethods.includes('git_branch'));
  assert.ok(!coeMethods.includes('update_session'));
  assert.ok(!coeMethods.includes('user_credentials_api3'));

  const ecomSpec = JSON.parse(fs.readFileSync(path.resolve(repoRoot, 'examples/ecommerce-workshop/lab-spec.json'), 'utf8'));
  const ecomMethods = deriveCoreApiMethods(ecomSpec);
  const ecomOrigins = collectExternalOrigins(ecomSpec);
  assert.ok(ecomMethods.includes('validate_project'));
  assert.ok(ecomMethods.includes('search_boards'));
  assert.ok(ecomMethods.includes('user_credentials_api3'));
  assert.ok(ecomOrigins.includes('https://github.com'));
  assert.ok(ecomOrigins.includes('https://antigravity.google'));

  const lkml = renderManifestLkml(ecomSpec);
  assert.match(lkml, /project_name: "ecommerce_lab"/);
  assert.match(lkml, /"https:\/\/github\.com"/);
});

test('validateSpecStatic passes both example specs and blocks pedagogy/security violations', () => {
  for (const rel of ['examples/ecommerce-workshop/lab-spec.json', 'examples/coe-analyst-onboarding/lab-spec.json']) {
    const spec = JSON.parse(fs.readFileSync(path.resolve(repoRoot, rel), 'utf8'));
    const res = validateSpecStatic(spec);
    assert.deepEqual(res.errors, [], `Expected 0 errors in ${rel}: ${res.errors.join('; ')}`);
  }

  const badSpec = JSON.parse(fs.readFileSync(path.resolve(repoRoot, 'examples/coe-analyst-onboarding/lab-spec.json'), 'utf8'));
  badSpec.labs[0].tasks[0].blocks.push({
    kind: 'links',
    items: [{ label: 'Broken', href: '/boards' }],
  });
  const badRes = validateSpecStatic(badSpec);
  assert.ok(badRes.errors.some((e) => e.includes('broken Looker route')));

  // Verify stale "View branches" and combined multi-file LookML snippets are blocked
  const badIdeSpec = JSON.parse(fs.readFileSync(path.resolve(repoRoot, 'examples/coe-analyst-onboarding/lab-spec.json'), 'utf8'));
  badIdeSpec.labs[0].tasks[0].blocks.push({
    kind: 'steps',
    items: [{ lead: 'Branch', detail: 'Click Git Actions -> View branches -> New Branch' }],
  });
  badIdeSpec.labs[0].tasks[0].blocks.push({
    kind: 'code',
    title: 'Combined',
    language: 'lookml',
    code: '# In views/01_a.view.lkml:\ndimension: a {}\n# In views/02_b.view.lkml:\ndimension: b {}',
  });
  const badIdeRes = validateSpecStatic(badIdeSpec);
  assert.ok(badIdeRes.errors.some((e) => e.includes('View branches')));
  assert.ok(badIdeRes.errors.some((e) => e.includes('combined multi-file LookML snippet')));
});

test('provision-admin-console renders isolated admin manifest, model, and runbook without leaking to learner app', () => {
  const cfg = {
    title: 'Workshop Admin Console',
    adminProjectId: 'acme_lab_admin',
    adminApplicationName: 'lab_admin',
    targetProjectId: 'acme_lab',
    artifactNamespace: 'acme_lab_progress',
  };
  const manifest = renderAdminManifestLkml(cfg);
  assert.match(manifest, /project_name: "acme_lab_admin"/);
  assert.match(manifest, /application: lab_admin/);
  assert.match(manifest, /local_storage: no/);
  for (const m of ADMIN_CORE_API_METHODS) {
    assert.ok(manifest.includes(`"${m}"`), `Expected admin manifest method ${m}`);
  }
  const model = renderAdminModelLkml(cfg, 'my-bq-conn');
  assert.match(model, /connection: "my-bq-conn"/);
  const runbook = generateAdminConsoleRunbook(cfg, 'my-bq-conn');
  assert.match(runbook, /excluded from all learner Model Sets/i);
  assert.match(runbook, /\/extensions\/acme_lab_admin::lab_admin/);
});

test('provision-looker rejects admin_agents/deploy and generates clean two-cohort runbook', () => {
  const badManifest = {
    projectId: 'p',
    modelName: 'm',
    modelSetName: 'ms',
    cohorts: [{ name: 'Bad', track: 'developer', permissions: ['develop', 'admin_agents', 'deploy'] }],
  };
  const errs = validateProvisionManifest(badManifest);
  assert.equal(errs.length, 2);

  const ecomManifest = JSON.parse(
    fs.readFileSync(path.resolve(repoRoot, 'examples/ecommerce-workshop/provision-manifest.json'), 'utf8')
  );
  assert.deepEqual(validateProvisionManifest(ecomManifest), []);
  const runbook = generateAdminRunbook(ecomManifest);
  assert.match(runbook, /LookLab Workshop Consumers/);
  assert.match(runbook, /LookLab Workshop Developers/);
  assert.match(runbook, /Do \*\*NOT\*\* grant `admin_agents`/);
  assert.match(runbook, /\/extensions\/ecommerce_lab::lab_companion/);
  assert.match(runbook, /`can_override_vis_config`/);

  for (const reqPerm of [
    'can_override_vis_config',
    'create_table_calculations',
    'create_custom_fields',
    'see_sql',
    'save_looks',
    'see_drill_overlay',
    'follow_alerts',
    'clear_cache_refresh',
  ]) {
    assert.ok(DEFAULT_CONSUMER_PERMISSIONS.includes(reqPerm), `Expected Consumer default permission ${reqPerm}`);
    assert.ok(DEFAULT_DEVELOPER_PERMISSIONS.includes(reqPerm), `Expected Developer default permission ${reqPerm}`);
  }
  assert.ok(DEFAULT_DEVELOPER_PERMISSIONS.includes('see_datagroups'));
  assert.ok(!DEFAULT_CONSUMER_PERMISSIONS.includes('develop'));
  assert.ok(!DEFAULT_DEVELOPER_PERMISSIONS.includes('admin_agents'));
  assert.ok(!DEFAULT_DEVELOPER_PERMISSIONS.includes('deploy'));
});

test('build-adapters emits valid native plugin with version, logo, and frontmatter rules', () => {
  execFileSync('sh', [path.resolve(repoRoot, 'tools/build-adapters.sh')], { stdio: 'pipe' });
  const nativeRoot = path.resolve(repoRoot, 'dist/native/looklab');
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeRoot, 'plugin.json'), 'utf8'));
  const repoVersion = fs.readFileSync(path.resolve(repoRoot, 'VERSION'), 'utf8').trim();
  assert.equal(manifest.name, 'looklab');
  assert.equal(manifest.version, repoVersion);
  assert.ok(manifest.logo && fs.existsSync(path.join(nativeRoot, manifest.logo)));
  assert.equal(manifest.suggestedPrompts?.length, 3);

  for (const ruleFile of ['looklab-orchestrator.md', 'lab-authoring-rules.md']) {
    const body = fs.readFileSync(path.join(nativeRoot, 'rules', ruleFile), 'utf8');
    assert.match(body, /^---\ntrigger: (always_on|model_decision)\ndescription: ".+"\n---\n/);
  }
});

test('runDeploy snapshots and restores prior workspace_id on both success and failure', async () => {
  const calls = [];
  const okClient = {
    async request(method, apiPath, query, body) {
      calls.push({ method, apiPath, query, body });
      if (method === 'GET' && apiPath === '/session') return { workspace_id: 'production' };
      return {};
    },
  };
  await runDeploy({ projectId: 'sample_lab', productionBranch: 'main' }, okClient);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.apiPath}${c.body?.workspace_id ? `:${c.body.workspace_id}` : ''}`),
    [
      'GET /session',
      'PATCH /session:dev',
      'PATCH /projects/sample_lab',
      'POST /projects/sample_lab/deploy_ref_to_production',
      'PATCH /session:production',
    ]
  );

  const failCalls = [];
  const failClient = {
    async request(method, apiPath, query, body) {
      failCalls.push({ method, apiPath, query, body });
      if (method === 'GET' && apiPath === '/session') return { workspace_id: 'production' };
      if (apiPath.endsWith('/deploy_ref_to_production')) throw new Error('git remote unreachable');
      return {};
    },
  };
  await assert.rejects(
    () => runDeploy({ projectId: 'sample_lab', productionBranch: 'main' }, failClient),
    /git remote unreachable/
  );
  assert.equal(failCalls.at(-1)?.method, 'PATCH');
  assert.equal(failCalls.at(-1)?.apiPath, '/session');
  assert.equal(failCalls.at(-1)?.body?.workspace_id, 'production');
});

test('upsertApplicationBlock safely merges into existing manifest.lkml without clobbering sibling blocks', () => {
  const existing = [
    'project_name: "acme_analytics"',
    '',
    'constant: region_code {',
    '  value: "us-east"',
    '}',
    '',
    '# Comment mentioning application: claims_lab { should be ignored }',
    'application: existing_portal {',
    '  label: "Existing Portal {v1}"',
    '  file: "extensions/existing.js"',
    '}',
    '',
  ].join('\n');

  const spec = {
    branding: { portalTitle: 'Claims Enablement Lab' },
    looker: {
      projectId: 'acme_analytics',
      modelName: 'claims',
      exploreName: 'claims',
      applicationName: 'claims_lab',
      existingProject: true,
    },
    labs: [],
  };

  assert.equal(resolveBundleFile(spec), 'extensions/claims_lab.bundle.js');
  const appBlock = renderApplicationBlock(spec);
  assert.match(appBlock, /file: "extensions\/claims_lab\.bundle\.js"/);

  // 1. Insert new application block while preserving constant, comment, and existing_portal
  const inserted = upsertApplicationBlock(existing, 'claims_lab', appBlock);
  assert.match(inserted, /constant: region_code/);
  assert.match(inserted, /application: existing_portal/);
  assert.match(inserted, /application: claims_lab \{/);
  assert.match(inserted, /# Comment mentioning application: claims_lab \{ should be ignored \}/);

  // 2. Update existing application block in-place (idempotent, no duplicates)
  spec.branding.portalTitle = 'Claims Enablement Lab v2';
  const updated = upsertApplicationBlock(inserted, 'claims_lab', renderApplicationBlock(spec));
  assert.equal((updated.match(/^\s*application: claims_lab \{/gm) ?? []).length, 1);
  assert.match(updated, /label: "Claims Enablement Lab v2"/);
  assert.match(updated, /application: existing_portal/);
  assert.match(updated, /constant: region_code/);
});

test('provision-looker supports additive_existing_groups, model_only, and existingProject deploy safely', async () => {
  // 1. additive_existing_groups: appends model to existing Model Set, audits group, preserves landing_page
  const calls = [];
  const mockClient = {
    async request(method, apiPath, query, body) {
      calls.push({ method, apiPath, query, body });
      if (apiPath === '/groups') return [{ id: '42', name: 'Corp Analysts' }];
      if (apiPath === '/model_sets') return [{ id: '9', name: 'Corp Core Models', models: ['finance_prod'] }];
      if (apiPath === '/permission_sets') return [];
      if (apiPath === '/roles') {
        return [
          {
            id: '7',
            name: 'Corp Analyst',
            permission_set: { permissions: ['access_data', 'explore', 'see_looks'] },
          },
        ];
      }
      if (apiPath === '/roles/7/groups') return [{ id: '42' }];
      if (apiPath === '/user_attributes') return [{ id: '13', name: 'landing_page' }];
      return {};
    },
  };

  const additiveManifest = {
    title: 'Claims Additive Lab',
    projectId: 'acme_analytics',
    modelName: 'claims_lab',
    applicationName: 'claims_lab',
    existingProject: true,
    provisioningMode: 'additive_existing_groups',
    existingModelSets: ['Corp Core Models'],
    cohorts: [{ name: 'Existing Analysts', track: 'consumer', existingGroupName: 'Corp Analysts' }],
  };
  assert.deepEqual(validateProvisionManifest(additiveManifest), []);

  const res = await runPlanOrApply(additiveManifest, true, mockClient);
  assert.equal(res.mode, 'additive_existing_groups');
  const patchMs = calls.find((c) => c.method === 'PATCH' && c.apiPath === '/model_sets/9');
  assert.ok(patchMs, 'Expected additive PATCH /model_sets/9');
  assert.deepEqual(patchMs.body.models, ['finance_prod', 'claims_lab']);
  assert.ok(
    !calls.some((c) => c.apiPath.includes('attribute_values')),
    'Must NOT overwrite landing_page on existing group by default'
  );
  assert.ok(
    !calls.some((c) => c.method === 'POST' && c.apiPath === '/groups'),
    'Must NOT auto-create duplicate groups in additive_existing_groups mode'
  );

  const additiveRunbook = generateAdminRunbook(additiveManifest);
  assert.match(additiveRunbook, /sync-manifest\.mjs --spec <lab-spec\.json> --merge/);
  assert.match(additiveRunbook, /Preserved \(not modified\)/);
  assert.match(additiveRunbook, /extensions\/claims_lab\.bundle\.js/);

  // 2. model_only mode: zero API mutations
  const modelOnlyCalls = [];
  const modelOnlyRes = await runPlanOrApply(
    {
      projectId: 'acme_analytics',
      modelNames: ['claims_lab', 'claims_prod'],
      provisioningMode: 'model_only',
    },
    true,
    {
      async request(method, apiPath) {
        modelOnlyCalls.push({ method, apiPath });
        return {};
      },
    }
  );
  assert.equal(modelOnlyRes.mutated, false);
  assert.equal(modelOnlyCalls.length, 0);

  // 3. runDeploy with existingProject: true preserves existing Git settings
  const deployCalls = [];
  await runDeploy(
    { projectId: 'acme_analytics', productionBranch: 'main', existingProject: true },
    {
      async request(method, apiPath, query, body) {
        deployCalls.push({ method, apiPath, body });
        if (method === 'GET' && apiPath === '/session') return { workspace_id: 'production' };
        if (method === 'GET' && apiPath === '/projects/acme_analytics') {
          return { id: 'acme_analytics', git_release_mgmt_enabled: true };
        }
        return {};
      },
    }
  );
  assert.ok(
    !deployCalls.some((c) => c.method === 'PATCH' && c.apiPath === '/projects/acme_analytics'),
    'Should not overwrite existing project Git settings when git_release_mgmt_enabled is already true'
  );
  assert.ok(deployCalls.some((c) => c.method === 'POST' && c.apiPath === '/projects/acme_analytics/deploy_ref_to_production'));
});

test('provision-admin-console audits ALL project models and blocks non-admin exposure on existing projects', async () => {
  const models = [
    { name: 'coe_admin_tools', project_name: 'coe_admin_project' },
    { name: 'claims_prod', project_name: 'acme_analytics' },
  ];
  const modelSets = [
    { id: '1', name: 'All', models: ['coe_admin_tools', 'claims_prod'], all_access: true },
    { id: '2', name: 'Learner Models', models: ['claims_prod'], all_access: false },
  ];

  // Safe existing admin-only project passes isolation audit
  const safeAudit = auditProjectModelIsolation('coe_admin_project', models, modelSets);
  assert.deepEqual(safeAudit.projectModels, ['coe_admin_tools']);
  assert.deepEqual(safeAudit.nonAdminLeaks, []);

  // Unsafe attempt to register admin console in learner-accessible project is caught & blocked on apply
  const unsafeAudit = auditProjectModelIsolation('acme_analytics', models, modelSets);
  assert.equal(unsafeAudit.nonAdminLeaks.length, 1);
  assert.equal(unsafeAudit.nonAdminLeaks[0].modelSetName, 'Learner Models');

  const cfg = {
    title: 'Claims Lab Admin',
    adminProjectId: 'acme_analytics',
    adminApplicationName: 'claims_lab_admin',
    targetProjectId: 'acme_analytics',
    existingProject: true,
  };
  assert.equal(resolveAdminBundleFile(cfg), 'extensions/claims_lab_admin.bundle.js');
  assert.match(renderAdminApplicationBlock(cfg), /file: "extensions\/claims_lab_admin\.bundle\.js"/);

  const mockClient = {
    async request(method, apiPath) {
      if (apiPath === '/projects') return [{ id: 'acme_analytics' }, { id: 'coe_admin_project' }];
      if (apiPath === '/lookml_models') return models;
      if (apiPath === '/model_sets') return modelSets;
      return {};
    },
  };
  await assert.rejects(
    () => runAdminPlanOrApply(cfg, '/tmp/fake.json', { apply: true, existingProject: true }, mockClient),
    /SECURITY BLOCK/
  );

  // Plan on safe existing admin-only project succeeds with 0 leaks
  const safeCfg = { ...cfg, adminProjectId: 'coe_admin_project' };
  const planRes = await runAdminPlanOrApply(safeCfg, '/tmp/fake.json', { apply: false, existingProject: true }, mockClient);
  assert.equal(planRes.existingProjectMode, true);
  assert.deepEqual(planRes.nonAdminLeaks, []);
  const runbook = generateAdminConsoleRunbook(safeCfg);
  assert.match(runbook, /existing admin-only LookML project/i);
  assert.match(runbook, /--existing-project/);
});

test('sync-manifest and verify-lab handle fill_code blanks, quizzes, videos, glossary, and new check types', () => {
  const phaseAbSpec = {
    schemaVersion: '1.0',
    branding: {
      portalTitle: 'Phase AB Test',
      portalSubtitle: 'Sub',
      orgName: 'Org',
      consumerHeroEyebrow: 'C',
      developerHeroEyebrow: 'D',
      consumerHeroIntro: 'CI',
      developerHeroIntro: 'DI',
      branchPrefix: 'lab/',
      artifactNamespace: 'phase_ab_ns',
      defaultLayoutMode: 'stepped',
    },
    looker: {
      projectId: 'proj_ab',
      modelName: 'model_ab',
      exploreName: 'exp_ab',
    },
    orientation: {
      includeDeveloperModeGuide: true,
      consumerSummaryRows: [],
      developerSummaryRows: [],
    },
    labs: [
      {
        id: 'dev_lab',
        track: 'developer',
        tier: 'core',
        requiresDeveloper: true,
        badgeText: 'Dev',
        shortTitle: 'Dev',
        title: 'Dev',
        subtitle: 'Sub',
        durationLabel: '30m',
        personaLabel: 'Dev',
        tasks: [
          {
            id: 't_read',
            labId: 'dev_lab',
            numberLabel: 'Step 1',
            title: 'Intro Reading',
            durationLabel: '5m',
            points: 40,
            stepKind: 'reading',
            objective: 'Learn LookML basics.',
            blocks: [
              {
                kind: 'video_cards',
                items: [{ title: 'Intro', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }],
              },
              {
                kind: 'glossary',
                items: [{ term: 'Explore', definition: 'A starting point for queries.' }],
              },
              {
                kind: 'official_source',
                links: [{ label: 'LookML Docs', href: 'https://cloud.google.com/looker/docs/what-is-lookml', external: true }],
              },
              {
                kind: 'quiz',
                quizId: 'q_intro',
                title: 'One question to pass',
                questions: [
                  {
                    id: 'q1',
                    prompt: 'What does a view file describe?',
                    options: ['A table or derived table', 'A git remote'],
                    correctIndex: 0,
                    explanation: 'A view declares fields for a table or derived table.',
                    sourceUrl: 'https://docs.looker.com/data-modeling/learning-lookml/what-is-lookml',
                  },
                ],
              },
            ],
            checkpoint: {
              title: 'Check Reading',
              hint: 'Answer quiz',
              passSummary: 'OK',
              failSummary: 'Retry',
              checks: [{ type: 'knowledge_check', quizId: 'q_intro', minScorePct: 100 }],
            },
          },
          {
            id: 't_code',
            labId: 'dev_lab',
            numberLabel: 'Step 2',
            title: 'Fill LookML',
            durationLabel: '10m',
            points: 60,
            refresherTaskId: 't_read',
            objective: 'Complete measure.',
            blocks: [
              {
                kind: 'fill_code',
                title: 'Measure blank',
                language: 'lookml',
                template: 'measure: total_rev {\n  type: {{blank:type}}\n}',
                blanks: [{ id: 'type', placeholder: 'sum' }],
              },
            ],
            checkpoint: {
              title: 'Dev Mode + Branch',
              hint: 'Check',
              passSummary: 'OK',
              failSummary: 'Fail',
              workspace: 'dev',
              checks: [
                { type: 'dev_mode', showMeWhere: 'Main menu -> Development mode ON' },
                { type: 'dev_branch' },
              ],
            },
          },
        ],
      },
    ],
  };

  assert.deepEqual(validateSpecStatic(phaseAbSpec).errors, []);

  const origins = collectExternalOrigins(phaseAbSpec);
  assert.ok(origins.includes('https://www.youtube.com'));
  assert.ok(origins.includes('https://cloud.google.com'));
  assert.ok(origins.includes('https://docs.looker.com'));

  const methods = deriveCoreApiMethods(phaseAbSpec);
  assert.ok(methods.includes('session'));

  // Catch mismatched blank ID and unknown refresherTaskId
  const broken = structuredClone(phaseAbSpec);
  broken.labs[0].tasks[1].refresherTaskId = 'nonexistent_task';
  broken.labs[0].tasks[1].blocks[0].template = 'measure: x { type: {{blank:missing}} }';
  const brokenRes = validateSpecStatic(broken);
  assert.ok(brokenRes.errors.some((e) => e.includes('undeclared blank')));
  assert.ok(brokenRes.errors.some((e) => e.includes('not used in template')));
  assert.ok(brokenRes.errors.some((e) => e.includes('unknown refresherTaskId')));
});
