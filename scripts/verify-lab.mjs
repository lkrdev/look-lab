#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from './lib/looker-client.mjs';
import { collectExternalOrigins, deriveCoreApiMethods } from './sync-manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const BROKEN_ROUTE_PATTERNS = [/^\/boards$/, /^\/conversations\/agents/, /\/admin\/self_service_explores/];
const UNSAFE_CODE_PATTERNS = [
  /dangerouslySetInnerHTML/,
  /\.innerHTML\s*=/,
  /\.outerHTML\s*=/,
  /document\.write\(/,
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
  /\b(alert|confirm|prompt)\s*\(/,
  /localStorage\.setItem\(['"][^'"]*token/i,
];
const VALID_CHECK_TYPES = new Set([
  'dev_mode',
  'knowledge_check',
  'dev_branch',
  'lookml_validate',
  'lookml_data_tests',
  'explore_fields',
  'explore_guardrails',
  'sql_pattern_check',
  'query_invariant',
  'dashboard_activity',
  'personal_board_pin',
  'scratch_dashboard',
  'personal_look',
  'ca_agent',
  'api3_creds',
  'published_data_app',
  'custom',
]);
const KNOWN_TEMPLATE_TOKENS = new Set([
  'userName',
  'userAlias',
  'personalFolderId',
  'projectId',
  'modelName',
  'exploreName',
  'branchPrefix',
]);

function checkInlineMarkup(str, loc, errors) {
  if (typeof str !== 'string') return;
  if (str.includes('```')) {
    errors.push(`${loc}: fenced triple-backtick code blocks are forbidden inside prose/steps; use a dedicated code block`);
  }
  const tickCount = (str.match(/`/g) ?? []).length;
  if (tickCount % 2 !== 0) {
    errors.push(`${loc}: unbalanced inline backtick in text`);
  }
  if (/view\s+branches/i.test(str)) {
    errors.push(
      `${loc}: stale Looker IDE path "View branches" — use "Create Developer Copy" and the Git branch dropdown -> "New Branch"`
    );
  }
}

function checkSingleLocationLookmlSnippet(code, loc, errors) {
  if (typeof code !== 'string') return;
  const lkmlFiles = new Set((code.match(/[a-zA-Z0-9_/-]+\.(?:view|model|explore)\.lkml/g) ?? []).map((f) => f.toLowerCase()));
  if (lkmlFiles.size >= 2) {
    errors.push(
      `${loc}: combined multi-file LookML snippet (${Array.from(lkmlFiles).join(', ')}) — split into 1 Copy Card per paste location`
    );
  }
  const numberedCommentSections = code.match(/^\s*#\s*[1-9]\.\s+/gm) ?? [];
  if (numberedCommentSections.length >= 2) {
    errors.push(
      `${loc}: combined multi-section LookML snippet (${numberedCommentSections.length} numbered comment sections) — split into separate Copy Cards`
    );
  }
  if (/^\s*#\s*Add\b.*above\b/im.test(code) && /^\s*#\s*Inside\b/im.test(code)) {
    errors.push(
      `${loc}: combined multi-location LookML snippet (above + inside block) — split into separate Copy Cards`
    );
  }
}

function checkTemplates(str, loc, errors, allowBlanks = false) {
  if (typeof str !== 'string') return;
  for (const m of str.matchAll(/\{\{([^}]+)\}\}/g)) {
    const token = m[1].trim();
    if (allowBlanks && /^blank:[a-zA-Z0-9_-]+$/.test(token)) continue;
    if (!KNOWN_TEMPLATE_TOKENS.has(token)) {
      errors.push(`${loc}: unknown template token "{{${token}}}"`);
    }
  }
}

export function validateSpecStatic(spec, options = {}) {
  const errors = [];
  const warnings = [];

  if (!spec || typeof spec !== 'object') {
    return { errors: ['Spec is not a JSON object'], warnings };
  }
  if (spec.schemaVersion !== '1.0') {
    errors.push(`schemaVersion must be "1.0" (got "${spec.schemaVersion}")`);
  }
  if (!spec.branding?.portalTitle || !spec.branding?.artifactNamespace) {
    errors.push('branding.portalTitle and branding.artifactNamespace are required');
  }
  if (!spec.looker?.projectId || !spec.looker?.modelName || !spec.looker?.exploreName) {
    errors.push('looker.projectId, looker.modelName, and looker.exploreName are required');
  }
  if (!Array.isArray(spec.labs) || spec.labs.length === 0) {
    errors.push('labs[] must contain at least 1 lab');
    return { errors, warnings };
  }

  const rawJson = JSON.stringify(spec);
  if (/qwiklabs/i.test(rawJson)) {
    errors.push('Brand hygiene violation: omit "qwiklabs" wording from lab specs');
  }

  const seenLabIds = new Set();
  const seenTaskIds = new Set();
  const allQuizIds = new Set();
  const pendingRefresherChecks = [];
  const pendingQuizChecks = [];

  for (const lab of spec.labs) {
    if (!lab.id) errors.push('Lab missing id');
    if (seenLabIds.has(lab.id)) errors.push(`Duplicate lab id "${lab.id}"`);
    seenLabIds.add(lab.id);

    if (lab.track === 'developer' && lab.tier === 'core' && lab.requiresDeveloper !== true) {
      errors.push(`Core developer lab "${lab.id}" must set requiresDeveloper: true so non-developers cannot see LookML labs`);
    }

    const coreTasks = (lab.tasks ?? []).filter((t) => t.tier !== 'stretch');
    const stretchTasks = (lab.tasks ?? []).filter((t) => t.tier === 'stretch');
    const totalPts = coreTasks.reduce((sum, t) => sum + Number(t.points ?? 0), 0);
    if (totalPts !== 100) {
      errors.push(`Lab "${lab.id}" core task points must sum to 100 (got ${totalPts})`);
    }
    for (const st of stretchTasks) {
      if (Number(st.points ?? 0) !== 0) {
        errors.push(`Stretch task "${st.id}" in lab "${lab.id}" must set points: 0 so it does not block 100/100 core completion`);
      }
    }

    checkTemplates(lab.title, `lab:${lab.id}.title`, errors);
    checkTemplates(lab.subtitle, `lab:${lab.id}.subtitle`, errors);

    const checkLink = (link, loc) => {
      if (!link?.href) {
        errors.push(`${loc}: link missing href`);
        return;
      }
      checkTemplates(link.href, loc, errors);
      for (const pat of BROKEN_ROUTE_PATTERNS) {
        if (pat.test(link.href)) {
          errors.push(`${loc}: broken Looker route "${link.href}"`);
        }
      }
      if (link.external) {
        try {
          const u = new URL(link.href);
          if (u.protocol !== 'https:') {
            errors.push(`${loc}: external link must use HTTPS ("${link.href}")`);
          }
        } catch {
          errors.push(`${loc}: invalid external URL "${link.href}"`);
        }
      }
    };

    for (const task of lab.tasks ?? []) {
      const tLoc = `lab:${lab.id}/task:${task.id}`;
      if (!task.id) errors.push(`lab:${lab.id}: task missing id`);
      if (seenTaskIds.has(task.id)) errors.push(`Duplicate task id "${task.id}"`);
      seenTaskIds.add(task.id);

      if (task.refresherTaskId) {
        pendingRefresherChecks.push({ tLoc, refresherTaskId: task.refresherTaskId });
      }

      checkTemplates(task.title, `${tLoc}.title`, errors);
      checkTemplates(task.objective, `${tLoc}.objective`, errors);

      if (!task.checkpoint || !Array.isArray(task.checkpoint.checks) || task.checkpoint.checks.length === 0) {
        errors.push(`${tLoc}: checkpoint.checks must contain at least 1 verifier primitive`);
      } else {
        checkTemplates(task.checkpoint.title, `${tLoc}.checkpoint.title`, errors);
        checkTemplates(task.checkpoint.hint, `${tLoc}.checkpoint.hint`, errors);
        for (const chk of task.checkpoint.checks) {
          if (!VALID_CHECK_TYPES.has(chk.type)) {
            errors.push(`${tLoc}: unknown check primitive type "${chk.type}"`);
          }
          if (chk.type === 'knowledge_check') {
            if (!chk.quizId) {
              errors.push(`${tLoc}: knowledge_check requires quizId`);
            } else {
              pendingQuizChecks.push({ tLoc, quizId: chk.quizId });
            }
          }
          if (chk.showMeHref && /^https?:\/\//i.test(chk.showMeHref) && !chk.showMeHref.startsWith('https://')) {
            errors.push(`${tLoc}: showMeHref must use HTTPS ("${chk.showMeHref}")`);
          }
        }
      }

      for (const [bIdx, block] of (task.blocks ?? []).entries()) {
        const bLoc = `${tLoc}/block[${bIdx}](${block.kind})`;
        if (block.kind === 'prose') {
          for (const p of block.paragraphs ?? []) {
            checkTemplates(p, bLoc, errors);
            checkInlineMarkup(p, bLoc, errors);
          }
        } else if (block.kind === 'steps') {
          for (const [sIdx, item] of (block.items ?? []).entries()) {
            const sLoc = `${bLoc}/step[${sIdx}]`;
            if (/^\d+\.\s/.test(item.lead) || /^Step\s+\d/i.test(item.lead)) {
              errors.push(`${sLoc}: duplicate step numbering in lead "${item.lead}"`);
            }
            checkTemplates(item.detail, sLoc, errors);
            checkInlineMarkup(item.detail, sLoc, errors);
            for (const sub of item.substeps ?? []) {
              checkTemplates(sub, sLoc, errors);
              checkInlineMarkup(sub, sLoc, errors);
            }
            for (const fld of item.fields ?? []) {
              checkTemplates(fld.label, sLoc, errors);
              checkInlineMarkup(fld.label, sLoc, errors);
              checkTemplates(fld.value, sLoc, errors);
              checkInlineMarkup(fld.value, sLoc, errors);
            }
            if (item.expectedOutcome) {
              checkTemplates(item.expectedOutcome, sLoc, errors);
              checkInlineMarkup(item.expectedOutcome, sLoc, errors);
            }
            for (const l of item.links ?? []) checkLink(l, sLoc);
          }
        } else if (block.kind === 'code') {
          checkTemplates(block.code, bLoc, errors);
          if (String(block.language || '').toLowerCase() === 'lookml') {
            checkSingleLocationLookmlSnippet(block.code, bLoc, errors);
          }
        } else if (block.kind === 'fill_code') {
          if (!block.template || typeof block.template !== 'string') {
            errors.push(`${bLoc}: fill_code requires non-empty template`);
          } else {
            checkTemplates(block.template, bLoc, errors, true);
            if (String(block.language || '').toLowerCase() === 'lookml') {
              checkSingleLocationLookmlSnippet(block.template, bLoc, errors);
            }
          }
          const blanks = Array.isArray(block.blanks) ? block.blanks : [];
          if (blanks.length === 0) {
            errors.push(`${bLoc}: fill_code requires non-empty blanks[]`);
          }
          const declaredIds = new Set();
          for (const b of blanks) {
            if (!b?.id) errors.push(`${bLoc}: fill_code blank missing id`);
            else declaredIds.add(b.id);
          }
          const usedIds = new Set(
            Array.from(String(block.template ?? '').matchAll(/\{\{blank:([a-zA-Z0-9_-]+)\}\}/g)).map((m) => m[1])
          );
          for (const uid of usedIds) {
            if (!declaredIds.has(uid)) {
              errors.push(`${bLoc}: template references undeclared blank "{{blank:${uid}}}"`);
            }
          }
          for (const did of declaredIds) {
            if (!usedIds.has(did)) {
              errors.push(`${bLoc}: declared blank "${did}" is not used in template`);
            }
          }
        } else if (block.kind === 'quiz') {
          if (!block.quizId) {
            errors.push(`${bLoc}: quiz requires quizId`);
          } else {
            allQuizIds.add(block.quizId);
          }
          const questions = Array.isArray(block.questions) ? block.questions : [];
          if (questions.length === 0) {
            errors.push(`${bLoc}: quiz requires at least 1 question`);
          }
          for (const [qIdx, q] of questions.entries()) {
            const qLoc = `${bLoc}/question[${qIdx}]`;
            checkTemplates(q?.prompt, qLoc, errors);
            checkInlineMarkup(q?.prompt, qLoc, errors);
            checkTemplates(q?.explanation, qLoc, errors);
            checkInlineMarkup(q?.explanation, qLoc, errors);
            if (!Array.isArray(q?.options) || q.options.length < 2) {
              errors.push(`${qLoc}: quiz question requires at least 2 options`);
            } else if (
              typeof q.correctIndex !== 'number' ||
              q.correctIndex < 0 ||
              q.correctIndex >= q.options.length
            ) {
              errors.push(`${qLoc}: invalid correctIndex (${q.correctIndex})`);
            }
            if (!q?.explanation) {
              errors.push(`${qLoc}: quiz question requires explanation`);
            }
            if (q?.sourceUrl) {
              checkLink({ label: q.sourceTitle || 'Source', href: q.sourceUrl, external: true }, qLoc);
            }
          }
        } else if (block.kind === 'video_cards') {
          for (const [vIdx, item] of (block.items ?? []).entries()) {
            const vLoc = `${bLoc}/video[${vIdx}]`;
            checkLink({ label: item?.title || 'Video', href: item?.url, external: true }, vLoc);
          }
        } else if (block.kind === 'glossary') {
          for (const [gIdx, item] of (block.items ?? []).entries()) {
            const gLoc = `${bLoc}/term[${gIdx}]`;
            if (!item?.term || !item?.definition) {
              errors.push(`${gLoc}: glossary item requires term and definition`);
            }
            checkTemplates(item?.definition, gLoc, errors);
            checkInlineMarkup(item?.definition, gLoc, errors);
          }
        } else if (block.kind === 'official_source') {
          for (const l of block.links ?? []) checkLink({ ...l, external: l?.external ?? true }, bLoc);
        } else if (block.kind === 'callout') {
          checkTemplates(block.body, bLoc, errors);
          checkInlineMarkup(block.body, bLoc, errors);
          for (const b of block.bullets ?? []) {
            checkTemplates(b, bLoc, errors);
            checkInlineMarkup(b, bLoc, errors);
          }
          for (const l of block.links ?? []) checkLink(l, bLoc);
        } else if (block.kind === 'links') {
          if (lab.track === 'developer' || lab.tier === 'challenge') {
            errors.push(`${bLoc}: top-level link farms are disallowed on developer/challenge tracks; attach links inline on steps/callouts/challenges`);
          }
          for (const l of block.items ?? []) checkLink(l, bLoc);
        } else if (block.kind === 'challenge') {
          if (lab.track === 'consumer' && block.variant !== 'hands_on') {
            errors.push(`${bLoc}: consumer track challenge cards must set variant: "hands_on"`);
          }
          const combined = `${block.scenario} ${(block.criteria ?? []).map((c) => c.requirement).join(' ')} ${block.tip ?? ''}`;
          checkInlineMarkup(combined, bLoc, errors);
          if (/\b(measure|dimension|aggregate_table):\s*[a-z0-9_]+\s*\{/i.test(combined)) {
            errors.push(`${bLoc}: literal LookML solution block leaked into student challenge card`);
          }
          for (const l of block.links ?? []) checkLink(l, bLoc);
        }
      }
    }
  }

  for (const r of pendingRefresherChecks) {
    if (!seenTaskIds.has(r.refresherTaskId)) {
      errors.push(`${r.tLoc}: unknown refresherTaskId "${r.refresherTaskId}"`);
    }
  }
  for (const qc of pendingQuizChecks) {
    if (!allQuizIds.has(qc.quizId)) {
      errors.push(`${qc.tLoc}: knowledge_check references unknown quizId "${qc.quizId}"`);
    }
  }

  // Optional manifest.lkml parity check
  if (options.manifestPath && fs.existsSync(options.manifestPath)) {
    const manifestSrc = fs.readFileSync(options.manifestPath, 'utf8');
    const requiredOrigins = collectExternalOrigins(spec);
    for (const origin of requiredOrigins) {
      if (!manifestSrc.includes(origin)) {
        errors.push(`manifest.lkml missing external URL entitlement "${origin}" (run scripts/sync-manifest.mjs)`);
      }
    }
    const requiredMethods = deriveCoreApiMethods(spec);
    for (const method of requiredMethods) {
      if (!manifestSrc.includes(`"${method}"`)) {
        errors.push(`manifest.lkml missing core_api_methods entry "${method}" (run scripts/sync-manifest.mjs)`);
      }
    }
  }

  // Optional customVerifiers.ts security scan
  if (options.customVerifiersPath && fs.existsSync(options.customVerifiersPath)) {
    const src = fs.readFileSync(options.customVerifiersPath, 'utf8');
    for (const pat of UNSAFE_CODE_PATTERNS) {
      if (pat.test(src)) {
        errors.push(`Security violation in customVerifiers.ts matching ${pat}`);
      }
    }
  }

  return { errors, warnings };
}

function parseCli(argv) {
  const out = { spec: '', noBrowser: false, skipLive: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-browser') out.noBrowser = true;
    else if (a === '--skip-live') out.skipLive = true;
    else if (a === '--json') out.json = true;
    else if (a === '--manifest' && argv[i + 1]) out.manifest = argv[++i];
    else if (!a.startsWith('-') && !out.spec) out.spec = a;
  }
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseCli(process.argv.slice(2));
  if (!args.spec) {
    console.error('Usage: node scripts/verify-lab.mjs <path/to/lab-spec.json> [--skip-live] [--no-browser] [--json]');
    process.exit(1);
  }

  const specPath = path.resolve(args.spec);
  const specDir = path.dirname(specPath);
  const manifestPath = args.manifest ? path.resolve(args.manifest) : path.resolve(specDir, 'manifest.lkml');
  const customVerifiersPath = path.resolve(specDir, 'customVerifiers.ts');

  const report = {
    specPath,
    stages: {
      stage1_schema_and_compile: { passed: false, errors: [] },
      stage2_pedagogy_route_security: { passed: false, errors: [], warnings: [] },
      stage3_live_looker_api: { passed: true, skipped: false, errors: [], details: [] },
      stage4_local_preview: { passed: true, skipped: false, errors: [], details: [] },
    },
  };

  let spec;
  try {
    spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  } catch (err) {
    report.stages.stage1_schema_and_compile.errors.push(`Invalid JSON: ${err.message}`);
    console.log(args.json ? JSON.stringify(report, null, 2) : report.stages.stage1_schema_and_compile.errors.join('\n'));
    process.exit(1);
  }

  // Stage 2 static checks
  const staticRes = validateSpecStatic(spec, { manifestPath, customVerifiersPath });
  report.stages.stage2_pedagogy_route_security.errors = staticRes.errors;
  report.stages.stage2_pedagogy_route_security.warnings = staticRes.warnings;
  report.stages.stage2_pedagogy_route_security.passed = staticRes.errors.length === 0;

  // Stage 1: compile IIFE bundle to temp path and check size + security
  const tmpOut = path.join(os.tmpdir(), `looklab-verify-${Date.now()}.bundle.js`);
  try {
    execFileSync(
      process.execPath,
      [path.resolve(repoRoot, 'templates/lab-companion-core/scripts/build.mjs')],
      {
        cwd: path.resolve(repoRoot, 'templates/lab-companion-core'),
        env: {
          ...process.env,
          LAB_SPEC: specPath,
          LAB_BUNDLE_OUT: tmpOut,
          ...(fs.existsSync(customVerifiersPath) ? { LAB_CUSTOM_VERIFIERS: customVerifiersPath } : {}),
        },
        stdio: 'pipe',
      }
    );
    const sizeKiB = fs.statSync(tmpOut).size / 1024;
    if (sizeKiB > 750) {
      report.stages.stage1_schema_and_compile.errors.push(`Compiled bundle too large: ${sizeKiB.toFixed(1)} KiB (limit 750 KiB)`);
    } else {
      report.stages.stage1_schema_and_compile.bundleSizeKiB = Number(sizeKiB.toFixed(1));
      report.stages.stage1_schema_and_compile.passed = true;
    }
  } catch (err) {
    report.stages.stage1_schema_and_compile.errors.push(
      `Bundle compilation failed: ${err.stderr?.toString() || err.message}`
    );
  } finally {
    try {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    } catch {
      // ignore
    }
  }

  // Stage 3: Live Looker API Grounding & Starter Dashboard Audit
  if (args.skipLive) {
    report.stages.stage3_live_looker_api.skipped = true;
  } else {
    const client = new LookerClient({ workspaceRoot: repoRoot });
    const status = await client.getStatus();
    if (!status.authenticated) {
      report.stages.stage3_live_looker_api.skipped = true;
      report.stages.stage3_live_looker_api.details.push(`Skipped live check (not authenticated: ${status.error})`);
    } else {
      try {
        const exp = await client.request(
          'GET',
          `/lookml_models/${spec.looker.modelName}/explores/${spec.looker.exploreName}`,
          { fields: 'name,label' }
        );
        report.stages.stage3_live_looker_api.details.push(`Verified Explore ${spec.looker.modelName}/${exp.name}`);
      } catch (err) {
        report.stages.stage3_live_looker_api.passed = false;
        report.stages.stage3_live_looker_api.errors.push(`Explore lookup failed: ${err.message}`);
      }

      if (spec.looker.sharedDashboardId) {
        try {
          const dash = await client.request('GET', `/dashboards/${spec.looker.sharedDashboardId}`);
          const elements = Array.isArray(dash?.dashboard_elements) ? dash.dashboard_elements : [];
          let checkedTiles = 0;
          for (const elem of elements) {
            const q = elem?.result_maker?.query || elem?.query;
            if (!q?.model || !q?.view || !Array.isArray(q?.fields) || q.fields.length === 0) continue;
            checkedTiles += 1;
            try {
              const resRows = await client.request('POST', '/queries/run/json', undefined, {
                model: q.model,
                view: q.view,
                fields: q.fields,
                pivots: q.pivots || undefined,
                filters: q.filters || undefined,
                sorts: q.sorts || undefined,
                dynamic_fields: q.dynamic_fields || undefined,
                limit: '5',
              });
              if (resRows && !Array.isArray(resRows) && resRows.errors) {
                throw new Error(JSON.stringify(resRows.errors).slice(0, 180));
              }
            } catch (tileErr) {
              report.stages.stage3_live_looker_api.passed = false;
              report.stages.stage3_live_looker_api.errors.push(
                `Starter dashboard #${spec.looker.sharedDashboardId} tile "${elem.title || elem.id}" failed: ${tileErr.message}`
              );
            }
          }
          report.stages.stage3_live_looker_api.details.push(
            `Audited ${checkedTiles} query tile(s) on starter dashboard #${spec.looker.sharedDashboardId}`
          );
        } catch (err) {
          report.stages.stage3_live_looker_api.passed = false;
          report.stages.stage3_live_looker_api.errors.push(`Starter dashboard audit failed: ${err.message}`);
        }
      }
    }
  }

  // Stage 4: Local Preview Server HTTP/Header Smoke Check
  if (args.noBrowser) {
    report.stages.stage4_local_preview.skipped = true;
  } else {
    const port = Number(process.env.PORT || 8780);
    let startedByUs = false;
    try {
      const preHealth = await fetch(`http://127.0.0.1:${port}/api/health`).catch(() => null);
      if (!preHealth || !preHealth.ok) {
        execFileSync(process.execPath, [path.resolve(repoRoot, 'preview-server/start-preview.mjs')], {
          cwd: repoRoot,
          stdio: 'pipe',
        });
        startedByUs = true;
      }
      const relSpec = path.relative(repoRoot, specPath).replace(/\\/g, '/');
      const [rootRes, specRes, bundleRes] = await Promise.all([
        fetch(`http://127.0.0.1:${port}/`),
        fetch(`http://127.0.0.1:${port}/api/spec?path=${encodeURIComponent(relSpec)}`),
        fetch(`http://127.0.0.1:${port}/looklab-preview-runtime.bundle.js`),
      ]);
      if (!rootRes.ok || !specRes.ok || !bundleRes.ok) {
        report.stages.stage4_local_preview.passed = false;
        report.stages.stage4_local_preview.errors.push(
          `Preview endpoints returned non-200: /=${rootRes.status}, /api/spec=${specRes.status}, bundle=${bundleRes.status}`
        );
      } else {
        if (rootRes.headers.get('x-content-type-options') !== 'nosniff') {
          report.stages.stage4_local_preview.passed = false;
          report.stages.stage4_local_preview.errors.push('Preview server missing X-Content-Type-Options: nosniff');
        }
        report.stages.stage4_local_preview.details.push(
          `Preview server verified at http://127.0.0.1:${port}/?lab=${encodeURIComponent(relSpec)}`
        );
      }
    } catch (err) {
      report.stages.stage4_local_preview.passed = false;
      report.stages.stage4_local_preview.errors.push(`Local preview check failed: ${err.message}`);
    } finally {
      if (startedByUs) {
        execFileSync(process.execPath, [path.resolve(repoRoot, 'preview-server/stop-preview.mjs')], {
          cwd: repoRoot,
          stdio: 'pipe',
        });
      }
    }
  }

  const allPassed = Object.values(report.stages).every((s) => s.passed);
  if (args.json) {
    console.log(JSON.stringify({ passed: allPassed, ...report }, null, 2));
  } else {
    console.log(`\nLookLab 4-Stage Verification: ${path.relative(repoRoot, specPath)}`);
    for (const [name, s] of Object.entries(report.stages)) {
      const icon = s.skipped ? 'SKIP' : s.passed ? 'PASS' : 'FAIL';
      console.log(`  [${icon}] ${name}${s.bundleSizeKiB ? ` (${s.bundleSizeKiB} KiB)` : ''}`);
      for (const d of s.details ?? []) console.log(`         - ${d}`);
      for (const e of s.errors ?? []) console.log(`         ! ${e}`);
    }
    console.log(allPassed ? '\nResult: ALL STAGES PASSED' : '\nResult: FAILED — fix errors above and re-run.');
  }
  process.exit(allPassed ? 0 : 1);
}
