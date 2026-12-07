import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AdminAccessDeniedError, computeLabScores, fetchAdminDashboardSnapshot, isLookerAdminProfile } from '../admin/adminApi';
import { tokenizeCodeOnly, tokenizeInlineRichText } from '../components/RichText';
import {
  buildAdminConfigFromSpec,
  maskEmailAddress,
  matchUserBranches,
  sanitizeCsvCell,
  type AdminConsoleConfig,
} from '../schema/adminConfig';
import type { LabProgramSpec } from '../schema/labSpec';

const sampleConfig: AdminConsoleConfig = {
  schemaVersion: '1.0',
  title: 'Test Workshop Admin Console',
  subtitle: 'Live scores',
  orgName: 'Test Org',
  adminProjectId: 'test_lab_admin',
  adminApplicationName: 'lab_admin',
  targetProjectId: 'test_lab',
  artifactNamespace: 'test_lab_progress',
  branchPrefix: 'lab/',
  cohorts: [{ groupId: '101', label: 'Developers', track: 'developer' }],
  labs: [
    {
      id: 'lab1',
      shortTitle: 'Lab 1',
      badgeText: 'Lab 1',
      track: 'consumer',
      tier: 'core',
      tasks: [
        { id: 't1', numberLabel: 'Task 1', shortLabel: 'T1', title: 'First', points: 50, tier: 'core' },
        { id: 't2', numberLabel: 'Task 2', shortLabel: 'T2', title: 'Second', points: 50, tier: 'core' },
        { id: 's1', numberLabel: 'Stretch 1', shortLabel: 'S1', title: 'Bonus', points: 0, tier: 'stretch' },
      ],
    },
  ],
};

describe('Admin Console security, RBAC fail-closed gate & utilities', () => {
  it('enforces fail-closed Looker Admin check before making any group/artifact/branch calls', async () => {
    expect(isLookerAdminProfile({ can: { index_details: true, view_in_ui: true } })).toBe(true);
    expect(isLookerAdminProfile({ can: { index_details: false, view_in_ui: false } })).toBe(false);
    expect(isLookerAdminProfile({ can: { index_details: true, view_in_ui: false } })).toBe(false);
    expect(isLookerAdminProfile(null)).toBe(false);

    const calledPaths: string[] = [];
    await expect(
      fetchAdminDashboardSnapshot(
        {
          rawRequest: async (_m, apiPath) => {
            calledPaths.push(apiPath);
            return { id: '9001', display_name: 'Non Admin', can: { index_details: false, view_in_ui: false } } as never;
          },
        },
        sampleConfig
      )
    ).rejects.toThrow(AdminAccessDeniedError);

    expect(calledPaths).toEqual(['/user']);
  });

  it('loads participants, activation status, core vs stretch scores, and branches for verified Admins', async () => {
    const snap = await fetchAdminDashboardSnapshot(
      {
        rawRequest: async (_m, apiPath) => {
          if (apiPath === '/user') {
            return { id: '1', display_name: 'Admin User', email: 'admin@example.com', can: { index_details: true, view_in_ui: true } } as never;
          }
          if (apiPath === '/groups/101/users') {
            return [
              {
                id: '101',
                display_name: 'A B',
                email: 'alex.brown@example.com',
                is_disabled: false,
                credentials_email: { logged_in_at: '2026-12-04T00:10:00Z', account_setup_url_expired: true },
                credentials_api3: [{ id: 'k1', is_disabled: false }],
              },
              {
                id: '102',
                display_name: 'Pending User',
                email: 'pending@example.com',
                is_disabled: false,
                credentials_email: { logged_in_at: '', account_setup_url_expired: false },
              },
            ] as never;
          }
          if (apiPath === '/artifact/test_lab_progress/search') {
            return [
              {
                key: 'user_101',
                value: JSON.stringify({
                  completedTasks: {
                    t1: { passedAt: '2026-12-04T01:00:00Z', summary: 'Passed' },
                    t2: { passedAt: '2026-12-04T01:10:00Z', summary: 'Passed' },
                    s1: { passedAt: '2026-12-04T01:20:00Z', summary: 'Stretch Passed' },
                  },
                  preferredWorkflowMode: 'web_ide',
                  taskFeedback: {
                    t1: { rating: 'up', note: 'Very clear', updatedAt: '2026-12-04T01:30:00Z' },
                  },
                }),
              },
            ] as never;
          }
          if (apiPath === '/projects/test_lab/git_branches') {
            return [
              { name: 'master', is_production: true },
              { name: 'dev-a-b-1111', personal: true },
              { name: 'dev-alice-baker-2222', personal: true },
              { name: 'lab/alex_brown', personal: false },
            ] as never;
          }
          return [] as never;
        },
      },
      sampleConfig
    );

    expect(snap.participants).toHaveLength(2);
    const ab = snap.participants.find((p) => p.userId === '101')!;
    expect(ab.accountStatus).toBe('active');
    expect(ab.labScores.lab1.coreEarned).toBe(100);
    expect(ab.labScores.lab1.corePct).toBe(100);
    expect(ab.labScores.lab1.stretchCompleted).toBe(1);
    expect(ab.devBranches).toEqual(['dev-a-b-1111']);
    expect(ab.sharedBranches).toEqual(['lab/alex_brown']);
    expect(ab.api3KeyCount).toBe(1);
    expect(ab.taskFeedback?.t1?.rating).toBe('up');
    expect(ab.taskFeedback?.t1?.note).toBe('Very clear');

    const pending = snap.participants.find((p) => p.userId === '102')!;
    expect(pending.accountStatus).toBe('pending_invite');
    expect(pending.portalOpened).toBe(false);
  });

  it('matches short-initial personal branches strictly without cross-user false positives', () => {
    const branches = [
      { name: 'dev-a-b-1111', personal: true },
      { name: 'dev-alice-baker-2222', personal: true },
      { name: 'dev-casey-m-3333', personal: true },
      { name: 'lab/casey_m', personal: false },
    ];
    expect(matchUserBranches('A B', 'alex.brown5@example.com', branches)).toEqual({
      devBranches: ['dev-a-b-1111'],
      sharedBranches: [],
    });
    expect(matchUserBranches('Casey M', 'casey.morgan@example.com', branches)).toEqual({
      devBranches: ['dev-casey-m-3333'],
      sharedBranches: ['lab/casey_m'],
    });
  });

  it('masks emails safely and neutralizes CSV formula injection', () => {
    expect(maskEmailAddress('jordan.smith@example.com')).toBe('jo***@example.com');
    expect(maskEmailAddress('a@example.com')).toBe('a***@example.com');
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1+2')).toBe("'+1+2");
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('Normal, Name')).toBe('"Normal, Name"');
  });

  it('computes Core vs Stretch lab scores cleanly and builds admin config from LabProgramSpec', () => {
    const scores = computeLabScores(sampleConfig, {
      t1: { passedAt: '2026-12-04T01:00:00Z', summary: 'ok' },
      s1: { passedAt: '2026-12-04T01:05:00Z', summary: 'ok' },
    });
    expect(scores.lab1.coreEarned).toBe(50);
    expect(scores.lab1.corePossible).toBe(100);
    expect(scores.lab1.stretchCompleted).toBe(1);
    expect(scores.lab1.stretchTotal).toBe(1);

    const specPath = path.resolve(__dirname, '../../../../examples/ecommerce-workshop/lab-spec.json');
    const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')) as LabProgramSpec;
    const derived = buildAdminConfigFromSpec(spec);
    expect(derived.adminProjectId).toBe('ecommerce_lab_admin');
    expect(derived.artifactNamespace).toBe('ecommerce_lab_progress');
    expect(derived.labs.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces zero unsafe DOM sinks or console.log PII leaks across src/admin/', () => {
    const adminDir = path.resolve(__dirname, '../admin');
    for (const file of fs.readdirSync(adminDir)) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      const src = fs.readFileSync(path.join(adminDir, file), 'utf8');
      expect(src).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\(/);
      expect(src).not.toMatch(/\bconsole\.(log|warn|debug)\s*\(/);
      expect(src).not.toMatch(/\b(alert|confirm|prompt)\s*\(/);
      expect(src).not.toMatch(/localStorage/);
    }
  });

  it('tokenizes inline bold UI labels and code chips safely without HTML injection (including nested code in bold)', () => {
    const tokens = tokenizeInlineRichText('Click **Create Developer Copy**, then edit `models/a.model.lkml`.');
    expect(tokens).toEqual([
      { kind: 'text', value: 'Click ' },
      { kind: 'bold', value: 'Create Developer Copy' },
      { kind: 'text', value: ', then edit ' },
      { kind: 'code', value: 'models/a.model.lkml' },
      { kind: 'text', value: '.' },
    ]);

    const nestedOuter = tokenizeInlineRichText('Open **Personal Folder (`#1000`)** now.');
    expect(nestedOuter[1]).toEqual({ kind: 'bold', value: 'Personal Folder (`#1000`)' });
    expect(tokenizeCodeOnly(nestedOuter[1].value)).toEqual([
      { kind: 'text', value: 'Personal Folder (' },
      { kind: 'code', value: '#1000' },
      { kind: 'text', value: ')' },
    ]);
  });
});
