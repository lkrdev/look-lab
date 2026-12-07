import { CUSTOM_VERIFIERS, type CustomVerifierRegistry } from '../customVerifiers';
import type {
  CheckSpec,
  FieldRequirementSpec,
  LabProgramSpec,
  LearnerContext,
  PersistedProgress,
  QueryAssertionSpec,
  SubcheckResult,
  TaskCheckpointSpec,
  VerificationResult,
} from '../schema/labSpec';
import { withWorkspace, type LookerBridge } from './lookerApi';
import { deriveCheckpointPreviewCriteria, getProgramSpec, getTaskCheckpoint } from './specLoader';

interface ExploreFieldMeta {
  name?: string;
  type?: string;
  description?: string;
  synonyms?: string[];
  tags?: string[];
  value_format_name?: string;
}

interface ExploreMetaResponse {
  conditionally_filter?: Array<{ name?: string; field?: string; value?: string }>;
  always_filter?: Array<{ name?: string; field?: string; value?: string }>;
  fields?: {
    dimensions?: ExploreFieldMeta[];
    measures?: ExploreFieldMeta[];
  };
}

interface ValidationErrorItem {
  file_path?: string;
  line_number?: number;
  message?: string;
  severity?: string;
}

interface ValidationResponse {
  errors?: ValidationErrorItem[];
}

interface RawBoardItem {
  id?: string | number;
  dashboard_id?: string | number | null;
  lookml_dashboard_id?: string | null;
  url?: string | null;
  custom_url?: string | null;
  use_custom_url?: boolean;
  title?: string | null;
}

interface RawBoardSection {
  id?: string | number;
  title?: string;
  board_items?: RawBoardItem[];
}

interface RawBoardSummary {
  id?: string | number;
  title?: string;
  user_id?: string | number;
  deleted_at?: string | null;
  board_sections?: RawBoardSection[];
}

interface RawDashboardDetail {
  id?: string | number;
  title?: string;
  lookml_link_id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  dashboard_filters?: Array<{ id?: string | number; name?: string; dimension?: string }>;
  dashboard_elements?: Array<{
    id?: string | number;
    type?: string;
    title?: string;
    note_text?: string | null;
    body_text?: string | null;
    extension_id?: string;
    query?: { vis_config?: { type?: string } };
    result_maker?: { vis_config?: { type?: string }; query?: { vis_config?: { type?: string } } };
  }>;
}

interface RawLookDetail {
  id?: string | number;
  title?: string;
  created_at?: string | null;
  updated_at?: string | null;
  query?: {
    model?: string;
    view?: string;
    fields?: string[];
    pivots?: string[];
    filters?: Record<string, string>;
    dynamic_fields?: unknown;
  };
}

interface RawAgentItem {
  id?: string;
  name?: string;
  deleted?: boolean;
  created_at?: string | null;
  updated_at?: string | null;
  created_by_user_id?: string | number;
  context?: { instructions?: string };
  sources?: Array<{ model?: string; explore?: string }>;
  golden_queries?: Array<{
    explore?: string;
    model?: string;
    fields?: string[];
    is_active?: boolean;
    questions?: string[];
  }>;
}

export function isCreatedAfter(timestamp: string | null | undefined, openedAt?: string): boolean {
  if (!openedAt || !timestamp) return true;
  const tsMs = Date.parse(timestamp);
  const openMs = Date.parse(openedAt);
  if (Number.isNaN(tsMs) || Number.isNaN(openMs)) return true;
  return tsMs >= openMs - 5000;
}

function buildResult(subchecks: SubcheckResult[], passSummary: string, failSummary: string): VerificationResult {
  const passed = subchecks.length > 0 && subchecks.every((s) => s.passed);
  return {
    passed,
    summary: passed ? passSummary : failSummary,
    subchecks,
    checkedAt: new Date().toISOString(),
  };
}

function hasDynamicFields(rawDynamic: unknown): boolean {
  if (!rawDynamic) return false;
  if (Array.isArray(rawDynamic)) return rawDynamic.length > 0;
  if (typeof rawDynamic === 'string') {
    const trimmed = rawDynamic.trim();
    if (!trimmed || trimmed === '[]') return false;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return trimmed.length > 2;
    }
  }
  return false;
}

function boardItemHasCustomFilters(item: RawBoardItem): boolean {
  const customUrl = String(item.custom_url ?? '').trim();
  const url = String(item.url ?? '').trim();
  const candidate = item.use_custom_url && customUrl ? customUrl : customUrl || url;
  if (!candidate.includes('?')) return false;
  const queryPart = candidate.split('?')[1] ?? '';
  return queryPart.includes('=') && queryPart.length >= 3;
}

function evaluateFieldRequirements(
  exp: ExploreMetaResponse,
  reqs: FieldRequirementSpec[]
): SubcheckResult[] {
  const dims = new Map<string, ExploreFieldMeta>();
  const meas = new Map<string, ExploreFieldMeta>();
  for (const d of exp?.fields?.dimensions ?? []) {
    if (d?.name) dims.set(d.name, d);
  }
  for (const m of exp?.fields?.measures ?? []) {
    if (m?.name) meas.set(m.name, m);
  }

  return reqs.map((req) => {
    const map = req.category === 'dimensions' ? dims : meas;
    const found = map.get(req.name);
    if (!found) {
      return {
        id: `field_${req.name}`,
        label: `Field ${req.name} defined in ${req.category === 'dimensions' ? 'Dimensions' : 'Measures'}`,
        passed: false,
        detail: `Could not find ${req.name} in your Dev Mode Explore. Save your LookML file and ensure Development Mode is ON.`,
      };
    }
    if (req.expectedType && found.type && found.type !== req.expectedType) {
      return {
        id: `field_${req.name}`,
        label: `Field ${req.name} type & metadata`,
        passed: false,
        detail: `Expected LookML type "${req.expectedType}" on ${req.name}, but found "${found.type}".`,
      };
    }
    const desc = String(found.description ?? '').trim();
    const minDesc = req.minDescriptionLength ?? 8;
    if (req.requireDescription && desc.length < minDesc) {
      return {
        id: `field_${req.name}`,
        label: `Field ${req.name} semantic description`,
        passed: false,
        detail: `Add a meaningful description (>= ${minDesc} chars) on ${req.name} so users and Conversational Analytics understand its business meaning.`,
      };
    }
    const syns = Array.isArray(found.synonyms) ? found.synonyms.filter(Boolean) : [];
    const minSyns = req.minSynonyms ?? 0;
    if (minSyns > 0 && syns.length < minSyns) {
      return {
        id: `field_${req.name}`,
        label: `Field ${req.name} vocabulary synonyms`,
        passed: false,
        detail: `Expected at least ${minSyns} synonyms on ${req.name} (found ${syns.length}).`,
      };
    }
    if (req.requiredTags && req.requiredTags.length > 0) {
      const tags = new Set((found.tags ?? []).map((t) => String(t).toLowerCase()));
      const missingTags = req.requiredTags.filter((t) => !tags.has(t.toLowerCase()));
      if (missingTags.length > 0) {
        return {
          id: `field_${req.name}`,
          label: `Field ${req.name} tags`,
          passed: false,
          detail: `Missing required tag(s) on ${req.name}: ${missingTags.join(', ')}.`,
        };
      }
    }
    return {
      id: `field_${req.name}`,
      label: `${req.name} (${found.type || req.category}${syns.length ? `, ${syns.length} synonyms` : ''})`,
      passed: true,
      detail: desc ? `"${desc}"` : 'Verified in Dev Explore.',
    };
  });
}

export function evaluateQueryAssertion(
  rows: Array<Record<string, unknown>>,
  assertion: QueryAssertionSpec
): { passed: boolean; failure?: string } {
  if (assertion.op === 'row_count_gte') {
    return rows.length >= assertion.value
      ? { passed: true }
      : { passed: false, failure: `Expected >= ${assertion.value} rows, got ${rows.length}` };
  }

  if (assertion.op === 'bucket_bounds') {
    const bucketMap = new Map<string, { count: number; value: number | null }>();
    for (const r of rows) {
      const label = String(r[assertion.labelField] ?? '');
      const count = Number(r[assertion.countField] ?? 0);
      const rawVal = r[assertion.valueField];
      const val = rawVal === null || rawVal === undefined ? null : Number(rawVal);
      bucketMap.set(label, { count, value: val });
    }
    const failures: string[] = [];
    for (const b of assertion.buckets) {
      const entry = bucketMap.get(b.label);
      if (!entry || entry.count <= 0) {
        failures.push(`Missing or empty bucket "${b.label}"`);
        continue;
      }
      if (b.mode === 'null' && entry.value !== null) {
        failures.push(`"${b.label}" expected NULL value (got ${entry.value})`);
      } else if (b.mode === 'lt' && (entry.value === null || !(entry.value < (b.max ?? 0)))) {
        failures.push(`"${b.label}" value (${entry.value}) must be < ${b.max}`);
      } else if (
        b.mode === 'range' &&
        (entry.value === null || entry.value < (b.min ?? 0) || entry.value > (b.max ?? 0))
      ) {
        failures.push(`"${b.label}" value (${entry.value}) must be between ${b.min} and ${b.max}`);
      } else if (b.mode === 'gt' && (entry.value === null || !(entry.value > (b.min ?? 0)))) {
        failures.push(`"${b.label}" value (${entry.value}) must be > ${b.min}`);
      }
    }
    return failures.length === 0 ? { passed: true } : { passed: false, failure: failures.join('; ') };
  }

  const rowIdx = assertion.rowIndex ?? 0;
  const row = rows[rowIdx] ?? {};

  switch (assertion.op) {
    case 'is_null': {
      const v = row[assertion.field];
      return v === null || v === undefined
        ? { passed: true }
        : { passed: false, failure: `Expected ${assertion.field} to be NULL, got ${String(v)}` };
    }
    case 'not_null': {
      const v = row[assertion.field];
      return v !== null && v !== undefined
        ? { passed: true }
        : { passed: false, failure: `Expected ${assertion.field} to be non-NULL` };
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte':
    case 'eq':
    case 'neq': {
      const n = Number(row[assertion.field]);
      if (Number.isNaN(n)) return { passed: false, failure: `${assertion.field} is not numeric` };
      const ok =
        assertion.op === 'gt'
          ? n > assertion.value
          : assertion.op === 'gte'
            ? n >= assertion.value
            : assertion.op === 'lt'
              ? n < assertion.value
              : assertion.op === 'lte'
                ? n <= assertion.value
                : assertion.op === 'eq'
                  ? n === assertion.value
                  : n !== assertion.value;
      return ok
        ? { passed: true }
        : { passed: false, failure: `${assertion.field} (${n}) failed ${assertion.op} ${assertion.value}` };
    }
    case 'approx_eq': {
      const n = Number(row[assertion.field] ?? 0);
      const tol = assertion.tolerance ?? 0.01;
      const ok = !Number.isNaN(n) && Math.abs(n - assertion.value) <= tol;
      return ok
        ? { passed: true }
        : { passed: false, failure: `${assertion.field} (${n}) expected ~${assertion.value} (+/- ${tol})` };
    }
    case 'between': {
      const n = Number(row[assertion.field]);
      const inc = assertion.inclusive !== false;
      const ok = !Number.isNaN(n) && (inc ? n >= assertion.min && n <= assertion.max : n > assertion.min && n < assertion.max);
      return ok
        ? { passed: true }
        : { passed: false, failure: `${assertion.field} (${n}) expected between ${assertion.min} and ${assertion.max}` };
    }
    case 'field_lt_field': {
      const l = Number(row[assertion.leftField]);
      const r = Number(row[assertion.rightField]);
      const ok = !Number.isNaN(l) && !Number.isNaN(r) && l < r;
      return ok
        ? { passed: true }
        : { passed: false, failure: `Expected ${assertion.leftField} (${l}) < ${assertion.rightField} (${r})` };
    }
    case 'field_lt_diff': {
      const v = Number(row[assertion.field]);
      const diff = Number(row[assertion.minuendField]) - Number(row[assertion.subtrahendField]);
      const ok = !Number.isNaN(v) && !Number.isNaN(diff) && v < diff;
      return ok
        ? { passed: true }
        : {
            passed: false,
            failure: `Expected ${assertion.field} (${v}) < ${assertion.minuendField} - ${assertion.subtrahendField} (${diff})`,
          };
    }
    case 'sum_equals_field': {
      const sum = assertion.leftFields.reduce((acc, f) => acc + Number(row[f] ?? 0), 0);
      const target = Number(row[assertion.targetField] ?? 0);
      const tol = assertion.tolerance ?? 0.001;
      const ok = target > 0 && Math.abs(sum - target) <= tol;
      return ok
        ? { passed: true }
        : {
            passed: false,
            failure: `Reconciliation mismatch: sum(${assertion.leftFields.join(' + ')}) = ${sum} vs ${assertion.targetField} = ${target}`,
          };
    }
    case 'ratio_equals': {
      const num = Number(row[assertion.numeratorField] ?? 0);
      const den = Number(row[assertion.denominatorField] ?? 0);
      const actual = Number(row[assertion.targetField] ?? 0);
      const expected = den > 0 ? num / den : 0;
      const tol = assertion.tolerance ?? 0.0005;
      const withinBounds =
        (assertion.min === undefined || actual > assertion.min) &&
        (assertion.max === undefined || actual < assertion.max);
      const ok = den > 0 && Math.abs(actual - expected) <= tol && withinBounds;
      return ok
        ? { passed: true }
        : {
            passed: false,
            failure: `${assertion.targetField} (${actual}) expected ${expected.toFixed(4)} (${num}/${den})`,
          };
    }
  }
}

async function runSingleCheck(
  check: CheckSpec,
  ctx: {
    spec: LabProgramSpec;
    bridge: Pick<LookerBridge, 'rawRequest'>;
    learner: LearnerContext;
    customVerifiers: CustomVerifierRegistry;
    exploreCache: Map<string, ExploreMetaResponse>;
    validationPassed: boolean;
    allPreviousPassed: boolean;
    progress?: PersistedProgress;
    openedAt?: string;
    initialWorkspaceId?: string;
  }
): Promise<{ subchecks: SubcheckResult[]; stop?: boolean; validationPassed?: boolean }> {
  const { spec, bridge, learner, customVerifiers, exploreCache } = ctx;

  const getExplore = async (modelName: string, exploreName: string): Promise<ExploreMetaResponse> => {
    const key = `${modelName}::${exploreName}`;
    const cached = exploreCache.get(key);
    if (cached) return cached;
    const exp = await bridge.rawRequest<ExploreMetaResponse>(
      'GET',
      `/lookml_models/${modelName}/explores/${exploreName}`
    );
    exploreCache.set(key, exp);
    return exp;
  };

  const attachHints = (subchecks: SubcheckResult[]): SubcheckResult[] => {
    if (!check.showMeWhere && !check.showMeHref) return subchecks;
    return subchecks.map((sc) => ({
      ...sc,
      ...(check.showMeWhere && !sc.showMeWhere ? { showMeWhere: check.showMeWhere } : {}),
      ...(check.showMeHref && !sc.showMeHref ? { showMeHref: check.showMeHref } : {}),
    }));
  };

  const withHints = (res: { subchecks: SubcheckResult[]; stop?: boolean; validationPassed?: boolean }) => ({
    ...res,
    subchecks: attachHints(res.subchecks),
  });

  switch (check.type) {
    case 'dev_mode': {
      let ws = ctx.initialWorkspaceId;
      if (!ws) {
        try {
          const sess = await bridge.rawRequest<{ workspace_id?: string }>('GET', '/session');
          ws = String(sess?.workspace_id ?? '').trim();
        } catch {
          ws = learner.workspaceId;
        }
      }
      const inDev = ws === 'dev';
      return withHints({
        subchecks: [
          {
            id: check.id ?? 'dev_mode',
            label: check.label ?? 'Development Mode is ON',
            passed: inDev,
            detail: inDev
              ? 'Looker session is active in Development Mode.'
              : check.failDetail ?? 'Toggle Main menu (☰) -> Development mode ON in Looker, then re-check.',
          },
        ],
        stop: !inDev && Boolean(check.stopOnFail),
      });
    }

    case 'knowledge_check': {
      const minPct = check.minScorePct ?? 80;
      const rec = ctx.progress?.quizResults?.[check.quizId];
      const passed = Boolean(rec && rec.scorePct >= minPct);
      return withHints({
        subchecks: [
          {
            id: check.id ?? `knowledge_${check.quizId}`,
            label: check.label ?? `Comprehension check passed (>= ${minPct}%)`,
            passed,
            detail: rec
              ? passed
                ? `Scored ${rec.correctCount}/${rec.totalCount} (${rec.scorePct}%).`
                : `Latest score: ${rec.correctCount}/${rec.totalCount} (${rec.scorePct}%). Reach ${minPct}% above to pass.`
              : check.failDetail ?? 'Answer the comprehension check above before verifying this step.',
          },
        ],
      });
    }

    case 'dev_branch': {
      const projectId = check.projectId ?? spec.looker.projectId;
      const disallowed = new Set((check.disallowBranches ?? ['master', 'main', 'solution']).map((b) => b.toLowerCase()));
      try {
        const branch = await bridge.rawRequest<{ name?: string }>('GET', `/projects/${projectId}/git_branch`);
        const branchName = String(branch?.name ?? '').trim();
        const prefixOk = !check.expectedPrefix || branchName.startsWith(check.expectedPrefix);
        const isPersonal = Boolean(branchName && !disallowed.has(branchName.toLowerCase()) && prefixOk);
        return {
          subchecks: [
            {
              id: check.id ?? 'dev_branch',
              label: check.label ?? 'Personal Development Mode branch active',
              passed: isPersonal,
              detail: isPersonal
                ? `Active branch: ${branchName}`
                : check.failDetail ??
                  `Enable Development mode in Looker's Main menu (☰), open /projects/${projectId}, and click "Create Developer Copy" (uses your auto-created dev-* personal branch, or open Git Actions -> Git branch dropdown -> New Branch from master).`,
            },
          ],
          stop: !isPersonal && Boolean(check.stopOnFail),
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id ?? 'dev_branch',
              label: check.label ?? 'Personal Development Mode branch active',
              passed: false,
              detail:
                err instanceof Error
                  ? `Open Develop -> Projects -> ${projectId} with Development mode ON (${err.message}).`
                  : 'Developer copy not initialized yet.',
            },
          ],
          stop: true,
        };
      }
    }

    case 'lookml_validate': {
      const projectId = check.projectId ?? spec.looker.projectId;
      try {
        const val = await bridge.rawRequest<ValidationResponse>('POST', `/projects/${projectId}/validate`);
        const issues = (val?.errors ?? []).filter((e) =>
          check.failOnWarnings ? true : !e.severity || e.severity === 'fatal' || e.severity === 'error'
        );
        if (issues.length > 0) {
          const sample = issues
            .slice(0, 3)
            .map((e) => `${e.file_path || 'LookML'}:${e.line_number || '?'} — ${e.message || 'Validation error'}`)
            .join(' | ');
          return {
            subchecks: [
              {
                id: check.id ?? 'lookml_validate',
                label: check.label ?? 'LookML Validator clean (0 errors)',
                passed: false,
                detail: `${issues.length} error(s): ${sample}`,
              },
            ],
            validationPassed: false,
          };
        }
        return {
          subchecks: [
            {
              id: check.id ?? 'lookml_validate',
              label: check.label ?? 'LookML Validator clean (0 errors)',
              passed: true,
              detail: 'Project compiles with zero LookML syntax or reference errors.',
            },
          ],
          validationPassed: true,
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id ?? 'lookml_validate',
              label: check.label ?? 'LookML Validator clean (0 errors)',
              passed: false,
              detail: err instanceof Error ? err.message : 'Unable to run LookML Validator.',
            },
          ],
          validationPassed: false,
        };
      }
    }

    case 'lookml_data_tests': {
      const projectId = check.projectId ?? spec.looker.projectId;
      try {
        const results = await bridge.rawRequest<
          Array<{ test_name?: string; success?: boolean; errors?: Array<{ message?: string }> }>
        >('GET', `/projects/${projectId}/lookml_test/run`);
        const allTests = Array.isArray(results) ? results : [];
        const targetNames = check.testNames?.length ? new Set(check.testNames) : null;
        const filtered = targetNames ? allTests.filter((t) => t.test_name && targetNames.has(t.test_name)) : allTests;
        const failed = filtered.filter((t) => !t.success);
        const passed = filtered.length > 0 && failed.length === 0;
        return {
          subchecks: [
            {
              id: check.id ?? 'lookml_data_tests',
              label: check.label ?? 'LookML Data Tests pass',
              passed,
              detail: passed
                ? `All ${filtered.length} LookML Data Test(s) passed.`
                : filtered.length === 0
                  ? 'No matching LookML Data Tests found in project.'
                  : `Failed tests: ${failed.map((f) => `${f.test_name}: ${f.errors?.[0]?.message || 'failed'}`).join(' | ')}`,
            },
          ],
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id ?? 'lookml_data_tests',
              label: check.label ?? 'LookML Data Tests pass',
              passed: false,
              detail: err instanceof Error ? err.message : 'Unable to execute LookML Data Tests.',
            },
          ],
        };
      }
    }

    case 'explore_fields': {
      const exp = await getExplore(check.model ?? spec.looker.modelName, check.explore ?? spec.looker.exploreName);
      return { subchecks: evaluateFieldRequirements(exp, check.fields) };
    }

    case 'explore_guardrails': {
      const exp = await getExplore(check.model ?? spec.looker.modelName, check.explore ?? spec.looker.exploreName);
      const list =
        check.guardrailType === 'always_filter'
          ? Array.isArray(exp?.always_filter)
            ? exp.always_filter
            : []
          : Array.isArray(exp?.conditionally_filter)
            ? exp.conditionally_filter
            : [];
      const needle = check.fieldContains.toLowerCase();
      const matched = list.some((cf) => String(cf?.name ?? cf?.field ?? '').toLowerCase().includes(needle));
      return {
        subchecks: [
          {
            id: check.id ?? `${check.guardrailType}_${check.fieldContains}`,
            label:
              check.label ??
              `Explore guardrail (${check.guardrailType}) configured on field matching "${check.fieldContains}"`,
            passed: matched,
            detail: matched
              ? `Verified ${check.guardrailType} on ${list.map((c) => `${c.name ?? c.field} = "${c.value}"`).join(', ')}.`
              : check.failDetail ??
                `Configure ${check.guardrailType} targeting a field containing "${check.fieldContains}" in your LookML model.`,
          },
        ],
      };
    }

    case 'sql_pattern_check': {
      if (check.requiresCleanValidation && !ctx.validationPassed) {
        return { subchecks: [] };
      }
      try {
        const compiledSql = await bridge.rawRequest<string>('POST', '/queries/run/sql', undefined, check.query);
        const sqlText = String(compiledSql ?? '');
        const diagPrefix = check.diagnosticCommentPrefix ?? '-- Did not use';
        const diagLine = sqlText
          .split('\n')
          .find((line) => line.trim().startsWith(diagPrefix));

        const fromRegexOk = check.fromTableRegex ? new RegExp(check.fromTableRegex, 'i').test(sqlText) : false;
        const mustMatchOk = (check.mustMatch ?? []).every((pat) => new RegExp(pat, 'i').test(sqlText));
        const mustNotMatchOk = (check.mustNotMatch ?? []).every((pat) => !new RegExp(pat, 'i').test(sqlText));

        const passed = check.fromTableRegex
          ? (fromRegexOk || (mustMatchOk && !diagLine)) && mustNotMatchOk
          : mustMatchOk && mustNotMatchOk && !diagLine;

        return {
          subchecks: [
            {
              id: check.id,
              label: check.label,
              passed,
              detail: passed
                ? check.passDetail ?? 'Verified compiled SQL pattern in Dev Mode.'
                : diagLine
                  ? `Compiler skipped optimization: ${diagLine.replace(/^--\s*/, '')}`
                  : check.failDetail ?? 'Compiled SQL did not match the expected optimization pattern.',
            },
          ],
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id,
              label: check.label,
              passed: false,
              detail: err instanceof Error ? err.message : 'Unable to compile SQL query in Dev Mode.',
            },
          ],
        };
      }
    }

    case 'query_invariant': {
      if (check.requiresPreviousPassed && !ctx.allPreviousPassed) {
        return { subchecks: [] };
      }
      try {
        const rawRows = await bridge.rawRequest<Array<Record<string, unknown>>>(
          'POST',
          '/queries/run/json',
          undefined,
          check.query
        );
        const rows = Array.isArray(rawRows) ? rawRows : [];
        const failures: string[] = [];
        for (const a of check.assertions) {
          const r = evaluateQueryAssertion(rows, a);
          if (!r.passed && r.failure) failures.push(r.failure);
        }
        const passed = failures.length === 0;
        return {
          subchecks: [
            {
              id: check.id,
              label: check.label,
              passed,
              detail: passed
                ? check.passDetail ?? 'Live warehouse algebraic invariant verified.'
                : check.failDetail ? `${check.failDetail} (${failures.join('; ')})` : failures.join('; '),
            },
          ],
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id,
              label: check.label,
              passed: false,
              detail: err instanceof Error ? err.message : 'Live query invariant execution failed.',
            },
          ],
        };
      }
    }

    case 'dashboard_activity': {
      const sources = check.sources ?? ['alerts', 'schedules'];
      const enforceOwner = check.enforceOwnerMatch !== false;
      const requireAll = check.requireMode === 'all';
      const foundParts: string[] = [];
      let matchedCount = 0;

      if (sources.includes('alerts')) {
        try {
          const alerts = await bridge.rawRequest<
            Array<{ id?: string; disabled?: boolean; owner_id?: string | number; created_at?: string }>
          >('GET', '/alerts/search');
          const count = (Array.isArray(alerts) ? alerts : []).filter(
            (a) =>
              a &&
              !a.disabled &&
              (!enforceOwner || String(a.owner_id ?? '') === String(learner.userId)) &&
              (!check.requireAfterStepOpened || isCreatedAfter(a.created_at, ctx.openedAt))
          ).length;
          if (count > 0) {
            matchedCount += 1;
            foundParts.push(`${count} active Alert(s) owned by ${learner.displayName}`);
          }
        } catch {
          // ignore if unavailable
        }
      }

      if (sources.includes('schedules')) {
        try {
          const plans = await bridge.rawRequest<
            Array<{ id?: string | number; enabled?: boolean; user_id?: string | number; created_at?: string; updated_at?: string }>
          >('GET', '/scheduled_plans/search', enforceOwner ? { user_id: String(learner.userId) } : undefined);
          const count = (Array.isArray(plans) ? plans : []).filter(
            (p) =>
              p &&
              p.enabled !== false &&
              (!enforceOwner || !p.user_id || String(p.user_id) === String(learner.userId)) &&
              (!check.requireAfterStepOpened || isCreatedAfter(p.updated_at || p.created_at, ctx.openedAt))
          ).length;
          if (count > 0) {
            matchedCount += 1;
            foundParts.push(`${count} Scheduled Delivery plan(s) owned by ${learner.displayName}`);
          }
        } catch {
          // ignore if unavailable
        }
      }

      if (sources.includes('personal_dashboards') && learner.personalFolderId) {
        try {
          const dashes = await bridge.rawRequest<
            Array<{ id?: string | number; deleted?: boolean; created_at?: string; updated_at?: string }>
          >('GET', `/folders/${learner.personalFolderId}/dashboards`);
          const count = (Array.isArray(dashes) ? dashes : []).filter(
            (d) =>
              d &&
              !d.deleted &&
              (!check.requireAfterStepOpened || isCreatedAfter(d.updated_at || d.created_at, ctx.openedAt))
          ).length;
          if (count > 0) {
            matchedCount += 1;
            foundParts.push(`${count} Dashboard(s) in Personal Folder`);
          }
        } catch {
          // ignore
        }
      }

      const passed = requireAll ? matchedCount === sources.length : matchedCount > 0;
      return {
        subchecks: [
          {
            id: check.id ?? 'dashboard_activity',
            label: check.label ?? 'Personal Tile Alert or Scheduled Delivery created by your account',
            passed,
            detail: passed
              ? `Verified: ${foundParts.join(', ')}.`
              : check.failDetail ??
                'Create your own active Tile Alert (Permissions: "Private: Only you") or Scheduled Delivery, then re-check.',
          },
        ],
      };
    }

    case 'personal_board_pin': {
      let userBoards: RawBoardSummary[] = [];
      try {
        const boards = await bridge.rawRequest<RawBoardSummary[]>('GET', '/boards/search', {
          creator_id: String(learner.userId),
          fields: 'id,title,user_id,deleted_at,board_sections',
        });
        userBoards = Array.isArray(boards) ? boards : [];
      } catch (err) {
        return {
          subchecks: [
            {
              id: 'personal_board_fetch',
              label: 'Personal Board created with custom-filtered dashboard pin',
              passed: false,
              detail: err instanceof Error ? err.message : 'Unable to search your Boards.',
            },
          ],
          stop: true,
        };
      }

      const excludedBoards = new Set((check.excludeBoardIds ?? [spec.looker.sharedBoardId ?? '']).filter(Boolean));
      const targetDashIds = new Set((check.targetDashboardIds ?? [spec.looker.sharedDashboardId ?? '']).filter(Boolean));
      const targetLookmlIds = new Set(
        (check.targetLookmlDashboardIds ?? [spec.looker.starterLookmlDashboardId ?? '']).filter(Boolean)
      );
      const requireCustom = check.requireCustomFilterUrl !== false;

      const personalBoards = userBoards.filter(
        (b) =>
          b &&
          !b.deleted_at &&
          !excludedBoards.has(String(b.id ?? '')) &&
          String(b.user_id ?? '') === String(learner.userId)
      );

      let matchedPin: { boardId: string; boardTitle: string } | null = null;
      let sawUnfilteredPin: { boardTitle: string } | null = null;

      for (const b of personalBoards.slice(0, 12)) {
        let sections = Array.isArray(b.board_sections) ? b.board_sections : null;
        if (!sections && b.id) {
          try {
            const full = await bridge.rawRequest<RawBoardSummary>('GET', `/boards/${b.id}`);
            sections = Array.isArray(full?.board_sections) ? full.board_sections : [];
          } catch {
            sections = [];
          }
        }
        for (const sec of sections ?? []) {
          for (const item of sec?.board_items ?? []) {
            if (!item) continue;
            const dashId = String(item.dashboard_id ?? '').trim();
            const lookmlId = String(item.lookml_dashboard_id ?? '').trim();
            const url = String(item.custom_url || item.url || '').trim();
            const matchesTarget =
              (targetDashIds.size === 0 && targetLookmlIds.size === 0) ||
              targetDashIds.has(dashId) ||
              targetLookmlIds.has(lookmlId) ||
              Array.from(targetDashIds).some((id) => url.includes(`/dashboards/${id}`)) ||
              url.includes('/dashboards/');
            if (!matchesTarget) continue;

            if (!requireCustom || boardItemHasCustomFilters(item)) {
              matchedPin = { boardId: String(b.id ?? ''), boardTitle: String(b.title ?? 'Personal Board') };
              break;
            }
            sawUnfilteredPin = { boardTitle: String(b.title ?? 'Personal Board') };
          }
          if (matchedPin) break;
        }
        if (matchedPin) break;
      }

      return {
        subchecks: [
          {
            id: 'personal_board_exists',
            label: 'Personal Looker Board created',
            passed: personalBoards.length > 0,
            detail:
              personalBoards.length > 0
                ? `Found ${personalBoards.length} personal Board(s) (e.g. "${personalBoards[0].title}").`
                : check.boardMissingDetail ?? 'In Looker left navigation, click "+ Create" -> "Board".',
          },
          {
            id: 'filtered_board_pin',
            label: requireCustom
              ? 'Dashboard pinned to your Board with "Include custom filter values" enabled'
              : 'Dashboard pinned to your personal Board',
            passed: Boolean(matchedPin),
            detail: matchedPin
              ? `Verified bookmark on Board "${matchedPin.boardTitle}" (/boards/${matchedPin.boardId}).`
              : sawUnfilteredPin
                ? check.unfilteredDetail ??
                  `Found a dashboard pinned on "${sawUnfilteredPin.boardTitle}", but without custom filter values. Change a filter, click Update, click Add to boards, and toggle "Include custom filter values" ON.`
                : check.missingPinDetail ??
                  'Open the certified dashboard, change a filter, click Update, then click Add to boards with "Include custom filter values" enabled.',
          },
        ],
      };
    }

    case 'scratch_dashboard': {
      if (!learner.personalFolderId) {
        return {
          subchecks: [
            {
              id: 'personal_folder',
              label: 'Personal Folder available',
              passed: false,
              detail: 'Could not detect a Personal Folder on your Looker profile.',
            },
          ],
          stop: true,
        };
      }
      const dashes = await bridge.rawRequest<
        Array<{ id?: string | number; title?: string; deleted?: boolean; created_at?: string; updated_at?: string }>
      >('GET', `/folders/${learner.personalFolderId}/dashboards`);
      const activeDashes = (Array.isArray(dashes) ? dashes : []).filter((d) => d && !d.deleted && d.id);
      const excludeLinks = new Set(
        (check.excludeLookmlLinkIds ?? [spec.looker.starterLookmlDashboardId ?? '']).filter(Boolean)
      );
      const excludeExt = check.excludeInlineExtensions !== false;
      const minVis = check.minVisTiles ?? 2;
      const requireExtra = check.requireFilterOrTextOrNote !== false;
      const reqVisTypes = (check.requiredVisTypes ?? []).map((v) => String(v).trim().toLowerCase()).filter(Boolean);

      let completeDash: { id: string; title: string; visCount: number; extras: string; foundVisTypes: string[] } | null =
        null;
      let partialDash: {
        title: string;
        visCount: number;
        hasFilterOrContext: boolean;
        foundVisTypes: string[];
        missingVisTypes: string[];
      } | null = null;
      let sawOlderOnly = false;

      for (const d of activeDashes.slice(0, 15)) {
        try {
          const detail = await bridge.rawRequest<RawDashboardDetail>('GET', `/dashboards/${d.id}`);
          const elements = Array.isArray(detail?.dashboard_elements) ? detail.dashboard_elements : [];
          const isOnlyExtension =
            elements.length > 0 &&
            elements.every((el) => el?.type === 'extension' || String(el?.extension_id ?? '').startsWith('db::'));
          if (excludeExt && isOnlyExtension) continue;
          if (detail?.lookml_link_id && excludeLinks.has(detail.lookml_link_id)) continue;

          if (check.requireAfterStepOpened) {
            const stamp = detail?.updated_at || detail?.created_at || d.updated_at || d.created_at;
            if (!isCreatedAfter(stamp, ctx.openedAt)) {
              sawOlderOnly = true;
              continue;
            }
          }

          const visElements = elements.filter(
            (el) => el && el.type !== 'text' && el.type !== 'extension' && !String(el.extension_id ?? '').startsWith('db::')
          );
          const foundVisTypesSet = new Set<string>();
          for (const el of visElements) {
            const vt =
              el?.query?.vis_config?.type ??
              el?.result_maker?.vis_config?.type ??
              el?.result_maker?.query?.vis_config?.type;
            if (vt) foundVisTypesSet.add(String(vt).trim().toLowerCase());
          }
          const foundVisTypes = Array.from(foundVisTypesSet);
          const missingVisTypes = reqVisTypes.filter((rt) => !foundVisTypesSet.has(rt));

          const hasTextTile = elements.some((el) => el?.type === 'text' || Boolean(String(el?.body_text ?? '').trim()));
          const hasNote = elements.some((el) => Boolean(String(el?.note_text ?? '').trim()));
          const filterCount = Array.isArray(detail?.dashboard_filters) ? detail.dashboard_filters.length : 0;
          const hasFilterOrContext = filterCount > 0 || hasTextTile || hasNote;

          if (visElements.length >= minVis && (!requireExtra || hasFilterOrContext) && missingVisTypes.length === 0) {
            const extras: string[] = [];
            if (filterCount > 0) extras.push(`${filterCount} dashboard filter(s)`);
            if (hasTextTile) extras.push('Text context tile');
            if (hasNote) extras.push('tile Note');
            completeDash = {
              id: String(detail.id ?? d.id),
              title: String(detail.title ?? d.title ?? 'Personal Dashboard'),
              visCount: visElements.length,
              extras: extras.join(', ') || 'Verified',
              foundVisTypes,
            };
            break;
          }
          if (!partialDash || visElements.length > partialDash.visCount) {
            partialDash = {
              title: String(detail?.title ?? d.title ?? 'Personal Dashboard'),
              visCount: visElements.length,
              hasFilterOrContext,
              foundVisTypes,
              missingVisTypes,
            };
          }
        } catch {
          // continue scanning remaining dashboards
        }
      }

      const subchecks: SubcheckResult[] = [
        {
          id: 'scratch_dash_tiles',
          label: `Purpose-built dashboard in Personal Folder (#${learner.personalFolderId}) with >= ${minVis} visualization tiles`,
          passed: Boolean(completeDash || (partialDash && partialDash.visCount >= minVis)),
          detail: completeDash
            ? `Found "${completeDash.title}" (/dashboards/${completeDash.id}) with ${completeDash.visCount} visualization tile(s).`
            : partialDash
              ? `Found "${partialDash.title}" with ${partialDash.visCount} visualization tile(s). Add at least ${minVis} tiles and click Save.`
              : sawOlderOnly
                ? 'Found older dashboards in your Personal Folder, but none created/updated since opening this step. Create or update your dashboard now and click Save.'
                : `No user-built dashboard found in Personal Folder #${learner.personalFolderId} yet. Click "+ Create" -> "Dashboard", add >= ${minVis} visualizations, and click Save.`,
        },
      ];
      if (requireExtra) {
        subchecks.push({
          id: 'scratch_dash_filter_or_text',
          label: 'Interactive Dashboard Filter or Text/Note context saved on your dashboard',
          passed: Boolean(completeDash || partialDash?.hasFilterOrContext),
          detail: completeDash
            ? `Verified: ${completeDash.extras}.`
            : 'In Edit dashboard mode, add a Markdown header (Add -> Text) and/or wire an interactive filter (Filters -> Add Filter), then click Save.',
        });
      }
      if (reqVisTypes.length > 0) {
        const visOk = Boolean(completeDash || (partialDash && partialDash.missingVisTypes.length === 0));
        subchecks.push({
          id: 'scratch_dash_vis_types',
          label: `Includes required visualization types (${reqVisTypes.join(', ')})`,
          passed: visOk,
          detail: completeDash
            ? `Found chart types: ${completeDash.foundVisTypes.join(', ')}.`
            : partialDash
              ? `Missing chart type(s): ${partialDash.missingVisTypes.join(', ')} (found: ${partialDash.foundVisTypes.join(', ') || 'none'}).`
              : `Create a dashboard containing ${reqVisTypes.join(' and ')} tiles.`,
        });
      }
      return { subchecks };
    }

    case 'personal_look': {
      if (!learner.personalFolderId) {
        return {
          subchecks: [
            {
              id: 'personal_folder',
              label: 'Personal Folder available',
              passed: false,
              detail: 'Could not detect a Personal Folder on your Looker profile.',
            },
          ],
          stop: true,
        };
      }
      const targetModel = check.model ?? spec.looker.modelName;
      const targetExplore = check.explore ?? spec.looker.exploreName;
      const minPivots = check.minPivots ?? 1;
      const reqDyn = check.requireDynamicFields !== false;

      const looks = await bridge.rawRequest<
        Array<{ id?: string | number; title?: string; deleted?: boolean; created_at?: string; updated_at?: string }>
      >('GET', `/folders/${learner.personalFolderId}/looks`);
      const activeLooks = (Array.isArray(looks) ? looks : []).filter((l) => l && !l.deleted && l.id);

      let matchedLook: { id: string; title: string; pivots: string[] } | null = null;
      let sawPivotOnly = false;
      let sawCalcOnly = false;
      let anyTargetLook = false;
      let sawOlderOnly = false;

      for (const l of activeLooks.slice(0, 15)) {
        try {
          const detail = await bridge.rawRequest<RawLookDetail>('GET', `/looks/${l.id}`);
          const q = detail?.query;
          if (!q || q.model !== targetModel || q.view !== targetExplore) continue;
          if (check.requireAfterStepOpened) {
            const stamp = detail?.updated_at || detail?.created_at || l.updated_at || l.created_at;
            if (!isCreatedAfter(stamp, ctx.openedAt)) {
              sawOlderOnly = true;
              continue;
            }
          }
          anyTargetLook = true;
          const pivots = Array.isArray(q.pivots) ? q.pivots.filter(Boolean) : [];
          const hasCalc = hasDynamicFields(q.dynamic_fields);
          const fieldsSet = new Set(q.fields ?? []);
          const requiredFieldsOk = (check.requiredFields ?? []).every((f) => fieldsSet.has(f));
          const filtersOk = Object.keys(q.filters ?? {}).length >= (check.minFilters ?? 0);

          if (pivots.length >= minPivots && (!reqDyn || hasCalc) && requiredFieldsOk && filtersOk) {
            matchedLook = {
              id: String(detail.id ?? l.id),
              title: String(detail.title ?? l.title ?? 'Saved Look'),
              pivots,
            };
            break;
          }
          if (pivots.length >= minPivots) sawPivotOnly = true;
          if (hasCalc) sawCalcOnly = true;
        } catch {
          // continue scanning
        }
      }

      return {
        subchecks: [
          {
            id: 'pivoted_calc_look',
            label: `Saved Look in Personal Folder (#${learner.personalFolderId}) matching ${targetModel}/${targetExplore}`,
            passed: Boolean(matchedLook),
            detail: matchedLook
              ? `Verified Look "${matchedLook.title}" (/looks/${matchedLook.id}${matchedLook.pivots.length ? `, pivoted on ${matchedLook.pivots.join(', ')}` : ''}).`
              : sawPivotOnly
                ? 'Found a pivoted Look, but it does not have a Custom Field or Table Calculation yet. Add a calculation and save the Look.'
                : sawCalcOnly
                  ? 'Found a Look with a custom calculation, but no pivoted dimension yet. Pivot a dimension and save the Look.'
                  : anyTargetLook
                    ? 'Found a Look on the target Explore, but it does not satisfy all required pivot/calculation/field criteria.'
                    : sawOlderOnly
                      ? `Found older Looks on ${check.exploreLabel || `${targetModel}/${targetExplore}`}, but none created/updated since opening this step.`
                      : `No Look on ${check.exploreLabel || `${targetModel}/${targetExplore}`} found in Personal Folder #${learner.personalFolderId} yet.`,
          },
        ],
      };
    }

    case 'ca_agent': {
      const targetModel = check.model ?? spec.looker.modelName;
      const targetExplore = check.explore ?? spec.looker.exploreName;
      const excludeAgents = new Set((check.excludeAgentIds ?? [spec.looker.referenceAgentId ?? '']).filter(Boolean));
      const minInstLen = check.minInstructionsLength ?? 80;
      const minGqs = check.minGoldenQueries ?? 1;
      const minGqFields = check.minGoldenQueryFields ?? 2;
      const minMsgs = check.minConversationMessages ?? 2;

      const rawAgents = await bridge.rawRequest<RawAgentItem[]>('GET', '/agents/search', {
        created_by_user_id: String(learner.userId),
      });
      const agents = (Array.isArray(rawAgents) ? rawAgents : []).filter((a) => {
        if (!a || a.deleted) return false;
        if (excludeAgents.has(String(a.id ?? ''))) return false;
        const ownerMatch = String(a.created_by_user_id ?? '') === String(learner.userId);
        const sourceMatch = Array.isArray(a.sources)
          ? a.sources.some((s) => s?.model === targetModel && s?.explore === targetExplore)
          : false;
        return ownerMatch && sourceMatch;
      });

      if (agents.length === 0) {
        return {
          subchecks: [
            {
              id: 'agent_exists',
              label: `Personal Conversational Analytics Agent created on ${targetModel}::${targetExplore}`,
              passed: false,
              detail: `No agent created by your account was found on model "${targetModel}" / explore "${targetExplore}". Open Manage agents (/agents) and click New agent.`,
            },
          ],
          stop: true,
        };
      }

      const agent = agents[0];
      const subchecks: SubcheckResult[] = [
        {
          id: 'agent_exists',
          label: 'Personal Conversational Analytics Agent created',
          passed: true,
          detail: `Found agent "${agent.name}"`,
        },
      ];

      const instructions = String(agent?.context?.instructions ?? '').trim();
      const lengthOk = instructions.length >= minInstLen;
      subchecks.push({
        id: 'agent_instructions',
        label: 'Behavioral System Instructions configured on your Data Agent',
        passed: lengthOk,
        detail: lengthOk
          ? `Configured (${instructions.length} chars) on "${agent.name}".`
          : `System Instructions are ${instructions.length} chars (expected >= ${minInstLen}). Paste your behavioral instructions and click Save.`,
      });

      const gqs = Array.isArray(agent.golden_queries) ? agent.golden_queries : [];
      const activeGqs = gqs.filter(
        (gq) => gq && gq.is_active !== false && Array.isArray(gq.fields) && gq.fields.length >= minGqFields
      );
      subchecks.push({
        id: 'golden_query',
        label: `At least ${minGqs} Verified Query saved on your Data Agent`,
        passed: activeGqs.length >= minGqs,
        detail:
          activeGqs.length >= minGqs
            ? `Verified Query: "${activeGqs[0].questions?.[0] || 'Saved verified query'}" (${activeGqs[0].fields?.length ?? 0} fields).`
            : 'Scroll to "Verified queries" in your Agent editor, click "Add verified query", and click Save on your Agent.',
      });

      const convs = await bridge.rawRequest<Array<{ id?: string; deleted?: boolean; created_at?: string; updated_at?: string }>>(
        'GET',
        '/conversations/search',
        {
          agent_id: String(agent.id),
          limit: '20',
        }
      );
      const activeConvs = (Array.isArray(convs) ? convs : []).filter(
        (c) =>
          !c.deleted &&
          (!check.requireAfterStepOpened || isCreatedAfter(c.updated_at || c.created_at, ctx.openedAt))
      );
      let totalMessages = 0;
      for (const c of activeConvs.slice(0, 3)) {
        if (!c.id) continue;
        try {
          const msgs = await bridge.rawRequest<unknown[]>('GET', `/conversations/${c.id}/messages`);
          if (Array.isArray(msgs)) totalMessages += msgs.length;
        } catch {
          totalMessages = Math.max(totalMessages, minMsgs);
        }
      }

      const hasChat = activeConvs.length >= 1 && totalMessages >= minMsgs;
      subchecks.push({
        id: 'agent_conversations',
        label: 'Multi-turn investigation executed with your Data Agent',
        passed: hasChat,
        detail: hasChat
          ? `Verified ${activeConvs.length} conversation(s) (${totalMessages} messages) with "${agent.name}".`
          : `Save/update "${agent.name}" and click "+ New conversation" at the top of your Agent page, then run at least one investigation prompt.`,
      });
      return { subchecks };
    }

    case 'api3_creds': {
      const minKeys = check.minActiveKeys ?? 1;
      try {
        const creds = await bridge.rawRequest<Array<{ id?: string | number; is_disabled?: boolean }>>(
          'GET',
          `/users/${learner.userId}/credentials_api3`
        );
        const active = (Array.isArray(creds) ? creds : []).filter((c) => !c.is_disabled);
        return {
          subchecks: [
            {
              id: check.id ?? 'api3_creds',
              label: check.label ?? 'Personal self-service Looker API3 key generated at /account',
              passed: active.length >= minKeys,
              detail:
                active.length >= minKeys
                  ? `Found ${active.length} active API3 key(s) on your user profile.`
                  : 'No active API3 key found yet. Open /account -> Authentication -> API Keys -> Manage -> Create New API Key.',
            },
          ],
        };
      } catch (err) {
        return {
          subchecks: [
            {
              id: check.id ?? 'api3_creds',
              label: check.label ?? 'Personal self-service Looker API3 key generated at /account',
              passed: false,
              detail:
                err instanceof Error
                  ? `Could not verify API3 credentials (${err.message}).`
                  : 'Could not verify API3 credentials.',
            },
          ],
        };
      }
    }

    case 'published_data_app': {
      if (!learner.personalFolderId) {
        return {
          subchecks: [
            {
              id: 'personal_folder',
              label: 'Personal Looker folder available',
              passed: false,
              detail: 'Could not detect a personal_folder_id on your Looker account.',
            },
          ],
          stop: true,
        };
      }
      const prefix = check.extensionPrefix ?? 'db::';
      const dashboards = await bridge.rawRequest<Array<{ id?: string | number; title?: string; deleted?: boolean }>>(
        'GET',
        `/folders/${learner.personalFolderId}/dashboards`
      );
      const activeDashes = (Array.isArray(dashboards) ? dashboards : []).filter((d) => !d.deleted && d.id);
      let foundDash: { id: string; title: string; extensionId: string } | null = null;
      for (const d of activeDashes) {
        try {
          const detail = await bridge.rawRequest<RawDashboardDetail>('GET', `/dashboards/${d.id}`);
          const extElem = (detail?.dashboard_elements ?? []).find(
            (el) => el?.type === 'extension' || String(el?.extension_id ?? '').startsWith(prefix)
          );
          if (extElem) {
            foundDash = {
              id: String(detail.id ?? d.id),
              title: String(detail.title ?? d.title ?? 'Data App'),
              extensionId: String(extElem.extension_id ?? 'extension'),
            };
            break;
          }
        } catch {
          // continue scanning
        }
      }
      return {
        subchecks: [
          {
            id: check.id ?? 'published_data_app',
            label:
              check.label ??
              `Governed Data App inline extension published to Personal Folder (#${learner.personalFolderId})`,
            passed: Boolean(foundDash),
            detail: foundDash
              ? `Found published Data App "${foundDash.title}" (/dashboards/${foundDash.id}, ${foundDash.extensionId}).`
              : check.failDetail ??
                `Checked ${activeDashes.length} dashboard(s) in Folder #${learner.personalFolderId}; none mount a published Data App inline extension (${prefix}<uuid>) yet.`,
          },
        ],
      };
    }

    case 'custom': {
      const fn = customVerifiers[check.handler];
      if (!fn) {
        return {
          subchecks: [
            {
              id: `custom_${check.handler}`,
              label: `Custom verifier "${check.handler}"`,
              passed: false,
              detail: `No custom verifier registered for handler "${check.handler}" in customVerifiers.ts.`,
            },
          ],
        };
      }
      const res = await fn({ bridge, learner, params: check.params ?? {} });
      return { subchecks: res };
    }
  }
}

export async function verifyTask(
  taskId: string,
  bridge: Pick<LookerBridge, 'rawRequest'>,
  learner: LearnerContext,
  options?: {
    spec?: LabProgramSpec;
    checkpoint?: TaskCheckpointSpec;
    customVerifiers?: CustomVerifierRegistry;
    progress?: PersistedProgress;
    openedAt?: string;
  }
): Promise<VerificationResult> {
  const previewMode = typeof window !== 'undefined' ? window.__LOOKLAB_PREVIEW__?.checkpointMode : undefined;
  const spec = options?.spec ?? getProgramSpec();
  const checkpoint = options?.checkpoint ?? getTaskCheckpoint(taskId);
  const openedAt = options?.openedAt ?? options?.progress?.openedTasks?.[taskId];

  if (!checkpoint) {
    return {
      passed: false,
      summary: `Unknown task ID: ${taskId}`,
      subchecks: [],
      checkedAt: new Date().toISOString(),
    };
  }

  if (previewMode === 'mock_pass') {
    const criteria = deriveCheckpointPreviewCriteria(checkpoint);
    return buildResult(
      criteria.map((c) => ({
        id: c.id,
        label: c.label,
        passed: true,
        detail: 'Mock Simulator: forced PASS state in Local Preview.',
        ...(c.showMeWhere ? { showMeWhere: c.showMeWhere } : {}),
        ...(c.showMeHref ? { showMeHref: c.showMeHref } : {}),
      })),
      checkpoint.passSummary,
      checkpoint.failSummary
    );
  }
  if (previewMode === 'mock_fail' || previewMode === 'mock_recheck') {
    const criteria = deriveCheckpointPreviewCriteria(checkpoint);
    return buildResult(
      criteria.map((c) => ({
        id: c.id,
        label: c.label,
        passed: false,
        detail: 'Mock Simulator: forced FAIL state in Local Preview to inspect failure/retained-points UI.',
        ...(c.showMeWhere ? { showMeWhere: c.showMeWhere } : {}),
        ...(c.showMeHref ? { showMeHref: c.showMeHref } : {}),
      })),
      checkpoint.passSummary,
      checkpoint.failSummary
    );
  }

  const customVerifiers = options?.customVerifiers ?? CUSTOM_VERIFIERS;
  const targetWorkspace = checkpoint.workspace ?? 'preserve';

  let initialWorkspaceId: string | undefined;
  if (checkpoint.checks.some((c) => c.type === 'dev_mode')) {
    try {
      const sess = await bridge.rawRequest<{ workspace_id?: string }>('GET', '/session');
      initialWorkspaceId = String(sess?.workspace_id ?? '').trim() || learner.workspaceId;
    } catch {
      initialWorkspaceId = learner.workspaceId;
    }
  }

  return withWorkspace(bridge, targetWorkspace, async () => {
    const subchecks: SubcheckResult[] = [];
    const exploreCache = new Map<string, ExploreMetaResponse>();
    let validationPassed = true;

    for (const check of checkpoint.checks) {
      const allPreviousPassed = subchecks.every((s) => s.passed);
      const outcome = await runSingleCheck(check, {
        spec,
        bridge,
        learner,
        customVerifiers,
        exploreCache,
        validationPassed,
        allPreviousPassed,
        progress: options?.progress,
        openedAt,
        initialWorkspaceId,
      });
      const enriched = outcome.subchecks.map((sc) => ({
        ...sc,
        ...(check.showMeWhere && !sc.showMeWhere ? { showMeWhere: check.showMeWhere } : {}),
        ...(check.showMeHref && !sc.showMeHref ? { showMeHref: check.showMeHref } : {}),
      }));
      subchecks.push(...enriched);
      if (outcome.validationPassed !== undefined) {
        validationPassed = outcome.validationPassed;
      }
      if (outcome.stop) break;
    }

    return buildResult(subchecks, checkpoint.passSummary, checkpoint.failSummary);
  });
}
