import type { LabProgramSpec } from './labSpec';

export interface AdminCohortConfig {
  groupId?: string;
  groupName?: string;
  label: string;
  track: 'developer' | 'consumer';
}

export interface AdminTaskSummary {
  id: string;
  numberLabel: string;
  shortLabel?: string;
  title: string;
  points: number;
  tier: 'core' | 'stretch';
}

export interface AdminLabSummary {
  id: string;
  shortTitle: string;
  badgeText: string;
  track: 'consumer' | 'developer';
  tier: 'core' | 'challenge';
  tasks: AdminTaskSummary[];
}

export interface AdminConsoleConfig {
  schemaVersion: '1.0';
  title: string;
  subtitle: string;
  orgName: string;
  adminProjectId: string;
  adminApplicationName: string;
  existingProject?: boolean;
  bundleFile?: string;
  targetProjectId: string;
  artifactNamespace: string;
  branchPrefix: string;
  defaultHideDisabled?: boolean;
  defaultEmailDomain?: string;
  cohorts: AdminCohortConfig[];
  labs: AdminLabSummary[];
}

export type AccountActivationStatus = 'active' | 'pending_invite' | 'setup_expired' | 'disabled';

export interface CompletedTaskRecord {
  passedAt: string;
  summary: string;
}

export interface TaskFeedbackEntry {
  rating: 'up' | 'down';
  note?: string;
  updatedAt: string;
}

export interface ParticipantLabScore {
  labId: string;
  coreEarned: number;
  corePossible: number;
  corePct: number;
  stretchCompleted: number;
  stretchTotal: number;
  completedTaskIds: string[];
}

export interface AdminParticipantRow {
  userId: string;
  displayName: string;
  email: string;
  emailDomain: string;
  cohortLabels: string[];
  cohortGroupIds: string[];
  isDeveloperCohort: boolean;
  accountStatus: AccountActivationStatus;
  createdAt: string | null;
  loggedInAt: string | null;
  api3KeyCount: number;
  personalFolderId: string;
  portalOpened: boolean;
  firstOpenedAt: string | null;
  lastSeenAt: string | null;
  lastCheckpointAt: string | null;
  workflowMode: 'web_ide' | 'antigravity_cli' | null;
  completedTasks: Record<string, CompletedTaskRecord>;
  taskFeedback?: Record<string, TaskFeedbackEntry>;
  labScores: Record<string, ParticipantLabScore>;
  devBranches: string[];
  sharedBranches: string[];
}

export interface AdminDashboardSnapshot {
  fetchedAt: string;
  adminDisplayName: string;
  adminEmail: string;
  config: AdminConsoleConfig;
  resolvedCohorts: Array<{ groupId: string; label: string; track: 'developer' | 'consumer'; userCount: number }>;
  participants: AdminParticipantRow[];
  totalArtifactCount: number;
  warnings: string[];
}

export function extractEmailDomain(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at <= 0 || at === clean.length - 1) return '';
  return clean.slice(at + 1);
}

export function maskEmailAddress(email: string): string {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '***' : '—';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const prefix = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

/**
 * Prevents spreadsheet CSV formula injection (=, +, -, @, tab, CR) and quotes safely.
 */
export function sanitizeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildShortTaskBadge(numberLabel: string, fallbackIndex: number): string {
  const clean = String(numberLabel || '').trim();
  const partMatch = clean.match(/Part\s+([0-9A-Za-z]+)/i);
  if (partMatch) return partMatch[1];
  const modMatch = clean.match(/Module\s+([0-9A-Za-z]+)/i);
  if (modMatch) return `M${modMatch[1]}`;
  const taskMatch = clean.match(/Task\s+([0-9A-Za-z]+)/i);
  if (taskMatch) return `T${taskMatch[1]}`;
  const stretchMatch = clean.match(/Stretch\s+([0-9A-Za-z]+)/i);
  if (stretchMatch) return `S${stretchMatch[1]}`;
  const bonusMatch = clean.match(/Bonus(?:\s+Part)?\s+([0-9A-Za-z]+)/i);
  if (bonusMatch) return `B${bonusMatch[1]}`;
  return clean.length <= 4 ? clean : `T${fallbackIndex + 1}`;
}

/**
 * Matches Looker personal branches (`dev-first-last-xxxx`) and shared lab branches (`lab/first_last`)
 * using full token boundaries so short initials (e.g. "J T") never match unrelated developer branches.
 */
export function matchUserBranches(
  displayName: string,
  email: string,
  allBranches: Array<{ name: string; personal?: boolean; is_production?: boolean }>,
  branchPrefix = 'lab/'
): { devBranches: string[]; sharedBranches: string[] } {
  const devBranches: string[] = [];
  const sharedBranches: string[] = [];

  const tokens = String(displayName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const hyphenSlug = tokens.join('-');
  const underscoreSlug = tokens.join('_');
  const emailLocal = String(email || '')
    .toLowerCase()
    .split('@')[0]
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const emailLocalBase = emailLocal.replace(/[0-9]+$/, '');
  const initials = tokens.length >= 2 ? tokens.map((t) => t[0]).join('') : '';
  const normPrefix = String(branchPrefix || 'lab/').toLowerCase();

  for (const b of allBranches) {
    const name = String(b?.name || '').trim();
    if (!name || b.is_production || name.startsWith('__LOOKER_PROD_')) continue;
    const lower = name.toLowerCase();

    if (b.personal || lower.startsWith('dev-')) {
      if (hyphenSlug && new RegExp(`^dev-${hyphenSlug}-[a-z0-9]{3,6}$`).test(lower)) {
        devBranches.push(name);
      }
      continue;
    }

    if (normPrefix && lower.startsWith(normPrefix)) {
      const suffix = lower.slice(normPrefix.length);
      const exactCandidates = new Set(
        [underscoreSlug, hyphenSlug, emailLocal, emailLocalBase].filter((c) => c.length >= 2)
      );
      if (exactCandidates.has(suffix)) {
        sharedBranches.push(name);
      } else if (
        initials.length >= 2 &&
        suffix.length === initials.length + 1 &&
        tokens.length >= 2 &&
        suffix.startsWith(tokens[0][0]) &&
        suffix.includes(tokens[tokens.length - 1].slice(0, 2))
      ) {
        sharedBranches.push(name);
      }
    }
  }

  return { devBranches, sharedBranches };
}

export function buildAdminConfigFromSpec(
  spec: LabProgramSpec,
  options?: {
    adminProjectId?: string;
    adminApplicationName?: string;
    existingProject?: boolean;
    bundleFile?: string;
    cohorts?: AdminCohortConfig[];
    defaultEmailDomain?: string;
  }
): AdminConsoleConfig {
  const targetProjectId = spec.looker.projectId;
  const adminProjectId = options?.adminProjectId || `${targetProjectId}_admin`;
  const adminApplicationName = options?.adminApplicationName || 'lab_admin';
  return {
    schemaVersion: '1.0',
    title: `${spec.branding.portalTitle} — Admin Console`,
    subtitle: `Live Participant Activation, Checkpoint Funnel & Lab Completion Scores (${targetProjectId})`,
    orgName: spec.branding.orgName,
    adminProjectId,
    adminApplicationName,
    ...(options?.existingProject ? { existingProject: true } : {}),
    ...(options?.bundleFile ? { bundleFile: options.bundleFile } : {}),
    targetProjectId,
    artifactNamespace: spec.branding.artifactNamespace,
    branchPrefix: spec.branding.branchPrefix || 'lab/',
    defaultHideDisabled: true,
    defaultEmailDomain: options?.defaultEmailDomain || '',
    cohorts: options?.cohorts ?? [],
    labs: (spec.labs ?? []).map((lab) => ({
      id: lab.id,
      shortTitle: lab.shortTitle,
      badgeText: lab.badgeText,
      track: lab.track,
      tier: lab.tier,
      tasks: (lab.tasks ?? []).map((t, idx) => ({
        id: t.id,
        numberLabel: t.numberLabel,
        shortLabel: buildShortTaskBadge(t.numberLabel, idx),
        title: t.title,
        points: t.tier === 'stretch' ? 0 : Number(t.points ?? 0),
        tier: t.tier === 'stretch' ? 'stretch' : 'core',
      })),
    })),
  };
}
