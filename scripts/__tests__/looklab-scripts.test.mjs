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
  generateAdminConsoleRunbook,
  renderAdminManifestLkml,
  renderAdminModelLkml,
} from '../provision-admin-console.mjs';
import {
  DEFAULT_CONSUMER_PERMISSIONS,
  DEFAULT_DEVELOPER_PERMISSIONS,
  generateAdminRunbook,
  runDeploy,
  validateProvisionManifest,
} from '../provision-looker.mjs';
import { collectExternalOrigins, deriveCoreApiMethods, renderManifestLkml } from '../sync-manifest.mjs';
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
