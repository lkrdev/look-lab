import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterVisibleLabs, interpolateTemplate, resolveEffectiveIsDeveloper } from '../components/App';
import { resolveCheckpointVisualState } from '../components/CheckpointCard';
import type { LabProgramSpec, LearnerContext } from '../schema/labSpec';
import { createDefaultProgress, loadLearnerProgress, saveLearnerProgress } from '../services/progressStore';
import { setRuntimeSpec } from '../services/specLoader';
import { deriveCheckpointPreviewCriteria } from '../services/specLoader';
import { isCreatedAfter, verifyTask } from '../services/verifierEngine';

const ecommerceSpecPath = path.resolve(__dirname, '../../../../examples/ecommerce-workshop/lab-spec.json');
const ecommerceSpec = JSON.parse(fs.readFileSync(ecommerceSpecPath, 'utf8')) as LabProgramSpec;
setRuntimeSpec(ecommerceSpec);

const mockDevLearner: LearnerContext = {
  userId: '991',
  displayName: 'Alex Chen',
  userAlias: 'alex_chen',
  personalFolderId: '18400',
  canManageApi3Creds: true,
  canDevelop: true,
  canSeeLookml: true,
  workspaceId: 'production',
  gitBranch: 'lab/alex_chen',
};

const mockConsumerLearner: LearnerContext = {
  userId: '992',
  displayName: 'Sam Patel',
  userAlias: 'sam_patel',
  personalFolderId: '18401',
  canManageApi3Creds: false,
  canDevelop: false,
  canSeeLookml: false,
  workspaceId: 'production',
  gitBranch: null,
};

describe('Role-gating, template interpolation & security invariants', () => {
  it('hides developer-only labs from consumers and consumer preview mode while keeping bonus Data Apps open', () => {
    expect(resolveEffectiveIsDeveloper(false, 'auto')).toBe(false);
    expect(resolveEffectiveIsDeveloper(true, 'auto')).toBe(true);
    expect(resolveEffectiveIsDeveloper(true, 'consumer')).toBe(false);
    expect(resolveEffectiveIsDeveloper(false, 'auto', 'developer')).toBe(true);
    expect(resolveEffectiveIsDeveloper(true, 'auto', 'consumer')).toBe(false);

    expect(filterVisibleLabs(ecommerceSpec.labs, false).map((l) => l.id)).toEqual(['consumers', 'bonus_data_apps']);
    expect(filterVisibleLabs(ecommerceSpec.labs, true).map((l) => l.id)).toEqual([
      'consumers',
      'modelers',
      'bonus_data_apps',
    ]);
  });

  it('interpolates learner and Looker template variables cleanly', () => {
    const out = interpolateTemplate(
      'Branch {{branchPrefix}}{{userAlias}} in {{projectId}} (#{{personalFolderId}})',
      mockDevLearner,
      ecommerceSpec
    );
    expect(out).toBe('Branch lab/alex_chen in ecommerce_lab (#18400)');
  });

  it('enforces zero unsafe DOM sinks, zero eval/new Function, and zero qwiklabs strings across engine source', () => {
    const srcRoot = path.resolve(__dirname, '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== '__tests__') walk(full);
        else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) files.push(full);
      }
    };
    walk(srcRoot);
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|document\.write\(/);
      expect(text).not.toMatch(/\beval\s*\(|\bnew\s+Function\s*\(/);
      expect(text).not.toMatch(/\b(alert|confirm|prompt)\s*\(/);
      expect(text).not.toMatch(/localStorage\.setItem\(['"][^'"]*token/i);
      expect(text).not.toMatch(/qwiklabs/i);
    }
  });
});

describe('eCommerce Workshop Declarative Parity — Consumer Track (5 Checkpoints, 0 Custom TS)', () => {
  it('consumers_1a enforces strict user ownership on Alerts and Schedules', async () => {
    const otherUserRes = await verifyTask(
      'consumers_1a',
      {
        rawRequest: async (_m, url) => {
          if (url === '/alerts/search') return [{ id: 'a1', disabled: false, owner_id: '777' }] as never;
          if (url === '/scheduled_plans/search') return [] as never;
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(otherUserRes.passed).toBe(false);

    const ownRes = await verifyTask(
      'consumers_1a',
      {
        rawRequest: async (_m, url) => {
          if (url === '/alerts/search') return [{ id: 'a2', disabled: false, owner_id: '992' }] as never;
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(ownRes.passed).toBe(true);
  });

  it('consumers_1b uses /boards/search and requires a custom-filtered dashboard pin', async () => {
    const unfiltered = await verifyTask(
      'consumers_1b',
      {
        rawRequest: async (_m, url) => {
          if (url === '/boards/search') {
            return [
              {
                id: '801',
                title: 'Sam Merchandising Board',
                user_id: '992',
                board_sections: [{ board_items: [{ dashboard_id: '201', url: '/dashboards/201' }] }],
              },
            ] as never;
          }
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(unfiltered.passed).toBe(false);

    const filtered = await verifyTask(
      'consumers_1b',
      {
        rawRequest: async (_m, url) => {
          if (url === '/boards/search') {
            return [
              {
                id: '801',
                title: 'Sam Merchandising Board',
                user_id: '992',
                board_sections: [
                  {
                    board_items: [
                      {
                        dashboard_id: '201',
                        use_custom_url: true,
                        custom_url: '/dashboards/201?Country=Australia',
                      },
                    ],
                  },
                ],
              },
            ] as never;
          }
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(filtered.passed).toBe(true);
  });

  it('consumers_2 verifies pivoted Explore Look with dynamic_fields in Personal Folder', async () => {
    const res = await verifyTask(
      'consumers_2',
      {
        rawRequest: async (_m, url) => {
          if (url === '/folders/18401/looks') return [{ id: '501', title: 'Channel Share' }] as never;
          if (url === '/looks/501') {
            return {
              id: '501',
              title: 'Channel Share',
              query: {
                model: 'ecommerce_lab',
                view: 'order_items',
                pivots: ['users.traffic_source'],
                dynamic_fields: '[{"table_calculation":"share_pct"}]',
              },
            } as never;
          }
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(res.passed).toBe(true);
  });

  it('consumers_3 verifies purpose-built scratch dashboard while ignoring starter copies and db:: Data Apps', async () => {
    const res = await verifyTask(
      'consumers_3',
      {
        rawRequest: async (_m, url) => {
          if (url === '/folders/18401/dashboards') {
            return [
              { id: '1', title: 'Starter Copy' },
              { id: '2', title: 'Data App' },
              { id: '3', title: 'My Scratch Dash' },
            ] as never;
          }
          if (url === '/dashboards/1') {
            return {
              id: '1',
              lookml_link_id: 'ecommerce_lab::operations_pulse',
              dashboard_elements: [{ type: 'vis' }, { type: 'vis' }],
              dashboard_filters: [{ id: 'f1' }],
            } as never;
          }
          if (url === '/dashboards/2') {
            return {
              id: '2',
              dashboard_elements: [{ type: 'extension', extension_id: 'db::abc' }],
            } as never;
          }
          if (url === '/dashboards/3') {
            return {
              id: '3',
              title: 'My Scratch Dash',
              dashboard_elements: [{ type: 'vis' }, { type: 'vis' }, { type: 'text', body_text: '# Header' }],
              dashboard_filters: [],
            } as never;
          }
          return {} as never;
        },
      },
      mockConsumerLearner
    );
    expect(res.passed).toBe(true);
  });

  it('consumers_4 verifies personal CA Agent, instructions, Verified Query & conversation', async () => {
    const res = await verifyTask(
      'consumers_4',
      {
        rawRequest: async (_m, url) => {
          if (url === '/agents/search') {
            return [
              {
                id: 'ag-1',
                name: 'Sam Advisor',
                created_by_user_id: '992',
                sources: [{ model: 'ecommerce_lab', explore: 'order_items' }],
                context: {
                  instructions:
                    'You are the Merchandising Advisor. Always pair order_items.total_sale_price with order_items.return_rate and present executive takeaways clearly.',
                },
                golden_queries: [
                  {
                    is_active: true,
                    fields: ['products.category', 'order_items.total_sale_price'],
                    questions: ['Top categories?'],
                  },
                ],
              },
            ] as never;
          }
          if (url === '/conversations/search') return [{ id: 'c1' }] as never;
          if (url === '/conversations/c1/messages') return [{ id: 'm1' }, { id: 'm2' }] as never;
          return [] as never;
        },
      },
      mockConsumerLearner
    );
    expect(res.passed).toBe(true);
  });
});

describe('eCommerce Workshop Declarative Parity — Modeler & Bonus Tracks + Workspace Restoration', () => {
  it('modelers_task1 checks dev_branch, validate, conditionally_filter (cf.name), aggregate SQL, and restores production workspace', async () => {
    const patchedWorkspaces: string[] = [];
    const res = await verifyTask(
      'modelers_task1',
      {
        rawRequest: async (method, url, _q, body) => {
          if (method === 'GET' && url === '/session') return { workspace_id: 'production' } as never;
          if (method === 'PATCH' && url === '/session') {
            patchedWorkspaces.push(String((body as { workspace_id: string }).workspace_id));
            return {} as never;
          }
          if (url === '/projects/ecommerce_lab/git_branch') return { name: 'lab/alex_chen' } as never;
          if (url.endsWith('/validate')) return { errors: [] } as never;
          if (url.includes('/explores/order_items')) {
            return { conditionally_filter: [{ name: 'order_items.created_date', value: '90 days' }] } as never;
          }
          if (method === 'POST' && url === '/queries/run/sql') {
            return 'SELECT products_category FROM `your-gcp-project.looker_scratch.LR_AGG_category_status_rollup` GROUP BY 1' as never;
          }
          return {} as never;
        },
      },
      mockDevLearner
    );
    expect(res.passed).toBe(true);
    expect(patchedWorkspaces).toEqual(['dev', 'production']);
  });

  it('modelers_task2 verifies all 7 semantic fields + financial & cohort invariants', async () => {
    const res = await verifyTask(
      'modelers_task2',
      {
        rawRequest: async (method, url, _q, body) => {
          if (method === 'GET' && url === '/session') return { workspace_id: 'dev' } as never;
          if (url.includes('/explores/order_items')) {
            return {
              fields: {
                dimensions: [
                  { name: 'order_items.is_net_sale', type: 'yesno', description: 'Excludes cancelled and returned.' },
                  { name: 'order_facts.customer_order_type', description: 'First vs Repeat cohort.', synonyms: ['buyer type', 'new vs repeat'] },
                  { name: 'users.traffic_source', description: 'Acquisition marketing channel.', synonyms: ['acquisition channel', 'marketing channel'] },
                ],
                measures: [
                  { name: 'order_items.net_revenue', type: 'sum', description: 'Realized net revenue.', synonyms: ['net sales', 'realized sales'] },
                  { name: 'order_items.net_gross_margin', type: 'sum', description: 'Realized net margin.', synonyms: ['net profit', 'realized profit'] },
                  { name: 'order_items.repeat_purchase_count', description: 'Repeat buyer orders.', synonyms: ['repeat orders', 'reorders'] },
                  { name: 'order_items.repeat_order_rate', description: 'Share of repeat orders.', synonyms: ['repeat rate', 'retention rate'] },
                ],
              },
            } as never;
          }
          if (url.endsWith('/validate')) return { errors: [] } as never;
          if (method === 'POST' && url === '/queries/run/json') {
            const q = body as { fields: string[]; filters?: Record<string, string> };
            if (q.filters?.['order_items.status'] === 'Cancelled,Returned') {
              return [{ 'order_items.total_sale_price': 2650000, 'order_items.net_revenue': 0, 'order_items.net_gross_margin': 0 }] as never;
            }
            if (q.fields.includes('order_items.repeat_order_rate')) {
              return [{ 'order_items.order_count': 100000, 'order_items.first_purchase_count': 64000, 'order_items.repeat_purchase_count': 36000, 'order_items.repeat_order_rate': 0.36 }] as never;
            }
            return [{ 'order_items.total_sale_price': 10800000, 'order_items.returned_total_sale_price': 1050000, 'order_items.net_revenue': 8150000, 'order_items.total_gross_margin': 5600000, 'order_items.net_gross_margin': 4200000 }] as never;
          }
          return {} as never;
        },
      },
      mockDevLearner
    );
    expect(res.passed).toBe(true);
  });

  it('modelers_task3 verifies SLA fields & 4 bucket bounds', async () => {
    const res = await verifyTask(
      'modelers_task3',
      {
        rawRequest: async (method, url) => {
          if (method === 'GET' && url === '/session') return { workspace_id: 'dev' } as never;
          if (url.includes('/explores/order_items')) {
            return {
              fields: {
                dimensions: [
                  { name: 'order_items.delivery_lead_time_days', description: 'Days from order to delivery.', synonyms: ['lead time', 'turnaround'] },
                  { name: 'order_items.fulfillment_speed_tier', description: 'SLA speed tier bucket.', synonyms: ['shipping speed', 'sla tier'] },
                ],
                measures: [
                  { name: 'order_items.average_delivery_lead_time', description: 'Average delivery lead time.', synonyms: ['avg lead time', 'mean lead time'] },
                ],
              },
            } as never;
          }
          if (url.endsWith('/validate')) return { errors: [] } as never;
          if (method === 'POST' && url === '/queries/run/json') {
            return [
              { 'order_items.fulfillment_speed_tier': 'Fast (< 3 days)', 'order_items.order_count': 19500, 'order_items.average_delivery_lead_time': 0.85 },
              { 'order_items.fulfillment_speed_tier': 'Standard (3-5 days)', 'order_items.order_count': 24100, 'order_items.average_delivery_lead_time': 3.92 },
              { 'order_items.fulfillment_speed_tier': 'Delayed (> 5 days)', 'order_items.order_count': 5300, 'order_items.average_delivery_lead_time': 6.31 },
              { 'order_items.fulfillment_speed_tier': 'In Progress / Unfulfilled', 'order_items.order_count': 81000, 'order_items.average_delivery_lead_time': null },
            ] as never;
          }
          return {} as never;
        },
      },
      mockDevLearner
    );
    expect(res.passed).toBe(true);
  });

  it('bonus_apps_1, bonus_apps_2, lookml_data_tests, and custom verifier escape hatch all pass', async () => {
    const b1 = await verifyTask(
      'bonus_apps_1',
      { rawRequest: async () => [{ id: '1', is_disabled: false }] as never },
      mockConsumerLearner
    );
    expect(b1.passed).toBe(true);

    const b2 = await verifyTask(
      'bonus_apps_2',
      {
        rawRequest: async (_m, url) => {
          if (url === '/folders/18401/dashboards') return [{ id: '77', title: 'Command Center' }] as never;
          if (url === '/dashboards/77') {
            return { id: '77', title: 'Command Center', dashboard_elements: [{ type: 'extension', extension_id: 'db::1234' }] } as never;
          }
          return {} as never;
        },
      },
      mockConsumerLearner
    );
    expect(b2.passed).toBe(true);

    const dataTestRes = await verifyTask(
      'synthetic_tests',
      {
        rawRequest: async (_m, url) => {
          if (url === '/projects/ecommerce_lab/lookml_test/run') {
            return [{ test_name: 'net_rev_zero', success: true }] as never;
          }
          return [] as never;
        },
      },
      mockDevLearner,
      {
        spec: ecommerceSpec,
        checkpoint: {
          title: 'LookML Data Tests',
          hint: 'Run tests',
          passSummary: 'Passed',
          failSummary: 'Failed',
          workspace: 'preserve',
          checks: [
            { type: 'lookml_data_tests', testNames: ['net_rev_zero'] },
            { type: 'custom', handler: 'customCheck', params: { ok: true } },
          ],
        },
        customVerifiers: {
          customCheck: async ({ params }) => [
            { id: 'c1', label: 'Custom check', passed: Boolean(params.ok), detail: 'Custom OK' },
          ],
        },
      }
    );
    expect(dataTestRes.passed).toBe(true);
  });

  it('preserves artifact optimistic lock version & CheckpointCard amber recheck state', async () => {
    const calls: Array<{ method: string; body?: unknown }> = [];
    const p = createDefaultProgress('991');
    p.completedTasks['consumers_1a'] = { passedAt: '2026-12-03T00:00:00Z', summary: 'Done' };

    await saveLearnerProgress(
      {
        rawRequest: async (method, _p, _q, body) => {
          calls.push({ method, body });
          if (method === 'GET') return [{ key: 'user_991', version: 7, value: JSON.stringify(p) }] as never;
          return [] as never;
        },
      },
      p,
      'custom_ns'
    );
    expect((calls[1].body as Array<Record<string, unknown>>)[0].version).toBe(7);

    const loaded = await loadLearnerProgress(
      { rawRequest: async () => [{ key: 'user_991', version: 8, value: JSON.stringify(p) }] as never },
      '991',
      'custom_ns'
    );
    expect(loaded.completedTasks['consumers_1a']?.summary).toBe('Done');

    expect(
      resolveCheckpointVisualState(true, {
        passed: false,
        summary: 'Failed recheck',
        subchecks: [],
        checkedAt: '2026-12-03T00:00:00Z',
      })
    ).toBe('recheck_failed_points_kept');
  });
});

describe('Interactive Checks, Temporal Scoping & Preview Criteria', () => {
  it('checks dev_mode against initial session workspace BEFORE withWorkspace switches to dev', async () => {
    const prodSessionRes = await verifyTask(
      'dev_mode_task',
      {
        rawRequest: async (method, url) => {
          if (method === 'GET' && url === '/session') return { workspace_id: 'production' } as never;
          if (method === 'PATCH' && url === '/session') return {} as never;
          return {} as never;
        },
      },
      mockDevLearner,
      {
        spec: ecommerceSpec,
        checkpoint: {
          title: 'Dev Mode Check',
          hint: 'Turn on Dev Mode',
          passSummary: 'OK',
          failSummary: 'Not in dev',
          workspace: 'dev',
          checks: [{ type: 'dev_mode', showMeWhere: 'Main menu -> Development mode ON' }],
        },
      }
    );
    expect(prodSessionRes.passed).toBe(false);
    expect(prodSessionRes.subchecks[0]?.showMeWhere).toBe('Main menu -> Development mode ON');

    const devSessionRes = await verifyTask(
      'dev_mode_task',
      {
        rawRequest: async (method, url) => {
          if (method === 'GET' && url === '/session') return { workspace_id: 'dev' } as never;
          return {} as never;
        },
      },
      mockDevLearner,
      {
        spec: ecommerceSpec,
        checkpoint: {
          title: 'Dev Mode Check',
          hint: 'Turn on Dev Mode',
          passSummary: 'OK',
          failSummary: 'Not in dev',
          workspace: 'dev',
          checks: [{ type: 'dev_mode' }],
        },
      }
    );
    expect(devSessionRes.passed).toBe(true);
  });

  it('verifies knowledge_check, requiredVisTypes, requireAfterStepOpened, and derives preview criteria', async () => {
    const progress = createDefaultProgress('992');
    progress.openedTasks = { quiz_and_dash: '2026-12-06T12:00:00.000Z' };
    progress.quizResults = {
      lookml_intro: {
        scorePct: 100,
        correctCount: 1,
        totalCount: 1,
        passed: true,
        completedAt: '2026-12-06T12:01:00.000Z',
      },
    };

    const checkpoint = {
      title: 'Quiz + Fresh Dashboard',
      hint: 'Pass quiz and create dashboard',
      passSummary: 'Passed',
      failSummary: 'Incomplete',
      workspace: 'preserve' as const,
      checks: [
        { type: 'knowledge_check' as const, quizId: 'lookml_intro', minScorePct: 80, showMeWhere: 'Answer the quiz above' },
        {
          type: 'scratch_dashboard' as const,
          minVisTiles: 2,
          requiredVisTypes: ['looker_column', 'looker_line'],
          requireAfterStepOpened: true,
          showMeWhere: 'Create a dashboard with a column and line chart',
        },
      ],
    };

    const preview = deriveCheckpointPreviewCriteria(checkpoint);
    expect(preview).toHaveLength(4);
    expect(preview[0]?.showMeWhere).toBe('Answer the quiz above');
    expect(preview[3]?.id).toBe('scratch_dash_vis_types');

    // Old dashboard from yesterday should be rejected by requireAfterStepOpened
    const staleRes = await verifyTask(
      'quiz_and_dash',
      {
        rawRequest: async (_m, url) => {
          if (url === '/folders/18401/dashboards') {
            return [{ id: '10', title: 'Old Dash', updated_at: '2026-12-05T00:00:00.000Z' }] as never;
          }
          if (url === '/dashboards/10') {
            return {
              id: '10',
              title: 'Old Dash',
              updated_at: '2026-12-05T00:00:00.000Z',
              dashboard_elements: [
                { type: 'vis', query: { vis_config: { type: 'looker_column' } } },
                { type: 'vis', query: { vis_config: { type: 'looker_line' } } },
              ],
              dashboard_filters: [{ id: 'f1' }],
            } as never;
          }
          return [] as never;
        },
      },
      mockConsumerLearner,
      { spec: ecommerceSpec, checkpoint, progress }
    );
    expect(staleRes.passed).toBe(false);

    // Fresh dashboard matching vis types passes
    const freshRes = await verifyTask(
      'quiz_and_dash',
      {
        rawRequest: async (_m, url) => {
          if (url === '/folders/18401/dashboards') {
            return [{ id: '11', title: 'New Dash', updated_at: '2026-12-06T12:05:00.000Z' }] as never;
          }
          if (url === '/dashboards/11') {
            return {
              id: '11',
              title: 'New Dash',
              updated_at: '2026-12-06T12:05:00.000Z',
              dashboard_elements: [
                { type: 'vis', query: { vis_config: { type: 'looker_column' } } },
                { type: 'vis', query: { vis_config: { type: 'looker_line' } } },
              ],
              dashboard_filters: [{ id: 'f1' }],
            } as never;
          }
          return [] as never;
        },
      },
      mockConsumerLearner,
      { spec: ecommerceSpec, checkpoint, progress }
    );
    expect(freshRes.passed).toBe(true);
    expect(isCreatedAfter('2026-12-06T12:05:00.000Z', '2026-12-06T12:00:00.000Z')).toBe(true);
    expect(isCreatedAfter('2026-12-05T12:00:00.000Z', '2026-12-06T12:00:00.000Z')).toBe(false);
  });

  it('persists theme, layoutMode, openedTasks, quizResults, and taskFeedback cleanly', async () => {
    const p = createDefaultProgress('991');
    p.preferredTheme = 'dark';
    p.preferredLayoutMode = 'stepped';
    p.openedTasks = { t1: '2026-12-06T10:00:00Z' };
    p.quizResults = { q1: { scorePct: 100, correctCount: 2, totalCount: 2, passed: true, completedAt: '2026-12-06T10:01:00Z' } };
    p.taskFeedback = { t1: { rating: 'down', note: 'Need clearer screenshot', updatedAt: '2026-12-06T10:02:00Z' } };

    const loaded = await loadLearnerProgress(
      { rawRequest: async () => [{ key: 'user_991', version: 2, value: JSON.stringify(p) }] as never },
      '991',
      'custom_ns'
    );
    expect(loaded.preferredTheme).toBe('dark');
    expect(loaded.preferredLayoutMode).toBe('stepped');
    expect(loaded.openedTasks?.t1).toBe('2026-12-06T10:00:00Z');
    expect(loaded.quizResults?.q1?.passed).toBe(true);
    expect(loaded.taskFeedback?.t1?.rating).toBe('down');
    expect(loaded.taskFeedback?.t1?.note).toBe('Need clearer screenshot');
  });
});
