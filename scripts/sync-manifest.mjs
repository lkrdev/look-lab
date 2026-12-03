#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE_CORE_API_METHODS = [
  'me',
  'session',
  'lookml_model_explore',
  'artifact',
  'update_artifacts',
];

const CHECK_TO_API_METHODS = {
  dev_branch: ['update_session', 'git_branch'],
  lookml_validate: ['validate_project'],
  lookml_data_tests: ['all_lookml_tests', 'run_lookml_test'],
  explore_fields: ['lookml_model_explore'],
  explore_guardrails: ['lookml_model_explore'],
  sql_pattern_check: ['run_inline_query'],
  query_invariant: ['run_inline_query'],
  dashboard_activity: ['search_alerts', 'search_scheduled_plans', 'folder_dashboards'],
  personal_board_pin: ['search_boards', 'board'],
  scratch_dashboard: ['folder_dashboards', 'dashboard'],
  personal_look: ['folder_looks', 'look'],
  ca_agent: ['search_agents', 'search_conversations', 'all_conversation_messages'],
  api3_creds: ['user_credentials_api3'],
  published_data_app: ['folder_dashboards', 'dashboard'],
};

export function collectExternalOrigins(spec) {
  const origins = new Set();
  const addLink = (link) => {
    if (!link || !link.external || !link.href) return;
    try {
      const u = new URL(link.href);
      if (u.protocol === 'https:') {
        origins.add(`${u.protocol}//${u.host}`);
      }
    } catch {
      // ignore invalid URLs (caught by verify-lab.mjs)
    }
  };

  for (const card of spec.looker?.consumerHomeCards ?? []) addLink(card);
  for (const lab of spec.labs ?? []) {
    for (const task of lab.tasks ?? []) {
      for (const block of task.blocks ?? []) {
        if (block.kind === 'links') {
          for (const item of block.items ?? []) addLink(item);
        } else if (block.kind === 'callout' || block.kind === 'challenge') {
          for (const item of block.links ?? []) addLink(item);
        } else if (block.kind === 'steps') {
          for (const st of block.items ?? []) {
            for (const item of st.links ?? []) addLink(item);
          }
        }
      }
    }
  }
  return Array.from(origins).sort();
}

export function deriveCoreApiMethods(spec) {
  const methods = new Set(BASE_CORE_API_METHODS);

  const hasDevLabs = (spec.labs ?? []).some((l) => l.requiresDeveloper || l.track === 'developer');
  if (hasDevLabs) {
    methods.add('git_branch');
  }

  for (const widget of Object.values(spec.liveWidgets ?? {})) {
    methods.add('run_inline_query');
    if (widget.workspace === 'dev' || widget.workspace === 'production') {
      methods.add('update_session');
    }
  }

  for (const lab of spec.labs ?? []) {
    for (const task of lab.tasks ?? []) {
      const cp = task.checkpoint;
      if (!cp) continue;
      if (cp.workspace === 'dev' || cp.workspace === 'production') {
        methods.add('update_session');
      }
      for (const chk of cp.checks ?? []) {
        if (chk.type === 'dashboard_activity') {
          const sources = chk.sources ?? ['alerts', 'schedules'];
          if (sources.includes('alerts')) methods.add('search_alerts');
          if (sources.includes('schedules')) methods.add('search_scheduled_plans');
          if (sources.includes('personal_dashboards')) methods.add('folder_dashboards');
          continue;
        }
        for (const m of CHECK_TO_API_METHODS[chk.type] ?? []) {
          methods.add(m);
        }
      }
    }
  }

  for (const extra of spec.looker?.extraEntitlements ?? []) {
    if (extra) methods.add(String(extra));
  }

  return Array.from(methods).sort();
}

export function renderManifestLkml(spec) {
  const projectId = spec.looker?.projectId || 'looklab_project';
  const appName = spec.looker?.applicationName || 'lab_companion';
  const appLabel = spec.looker?.applicationLabel || spec.branding?.portalTitle || 'LookLab Portal';
  const externalUrls = collectExternalOrigins(spec);
  const coreMethods = deriveCoreApiMethods(spec);

  const extUrlsBlock =
    externalUrls.length > 0
      ? `    new_window_external_urls: [\n${externalUrls.map((u) => `      "${u}"`).join(',\n')}\n    ]\n`
      : '';

  return [
    `project_name: "${projectId}"`,
    '',
    `application: ${appName} {`,
    `  label: "${appLabel.replace(/"/g, '')}"`,
    `  file: "extensions/lab_companion.bundle.js"`,
    '  mount_points: {',
    '    standalone: yes',
    '  }',
    '  entitlements: {',
    '    local_storage: yes',
    '    navigation: yes',
    '    new_window: yes',
    extUrlsBlock.trimEnd(),
    '    use_clipboard: yes',
    '    use_form_submit: yes',
    '    raw_api_request: yes',
    '    core_api_methods: [',
    coreMethods.map((m) => `      "${m}"`).join(',\n'),
    '    ]',
    '  }',
    '}',
    '',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

function parseCli(argv) {
  const out = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--spec' && argv[i + 1]) out.spec = argv[++i];
    else if (a === '--out' && argv[i + 1]) out.out = argv[++i];
    else if (a === '--dry-run') out.dryRun = true;
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCli(process.argv.slice(2));
  if (!args.spec) {
    console.error('Usage: node scripts/sync-manifest.mjs --spec <path/to/lab-spec.json> [--out <manifest.lkml>] [--dry-run]');
    process.exit(1);
  }
  const specPath = path.resolve(args.spec);
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const manifest = renderManifestLkml(spec);

  if (args.dryRun || !args.out) {
    process.stdout.write(manifest);
  } else {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, manifest, 'utf8');
    console.log(
      `Wrote least-privilege ${outPath} (${deriveCoreApiMethods(spec).length} core_api_methods, ${collectExternalOrigins(spec).length} external URL origins).`
    );
  }
}
