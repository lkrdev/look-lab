import type {
  AccountActivationStatus,
  AdminConsoleConfig,
  AdminDashboardSnapshot,
  AdminParticipantRow,
  CompletedTaskRecord,
  ParticipantLabScore,
  TaskFeedbackEntry,
} from '../schema/adminConfig';
import { extractEmailDomain, matchUserBranches } from '../schema/adminConfig';
import type { LookerBridge } from '../services/lookerApi';

export class AdminAccessDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminAccessDeniedError';
  }
}

interface RawMeResponse {
  id?: string | number;
  display_name?: string;
  email?: string;
  can?: {
    index?: boolean;
    index_details?: boolean;
    view_in_ui?: boolean;
  };
}

interface RawGroup {
  id?: string | number;
  name?: string;
}

interface RawGroupUser {
  id?: string | number;
  display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  is_disabled?: boolean;
  personal_folder_id?: string | number;
  group_ids?: Array<string | number>;
  credentials_email?: {
    created_at?: string;
    logged_in_at?: string;
    account_setup_url_expired?: boolean;
  } | null;
  credentials_google?: {
    created_at?: string;
    logged_in_at?: string;
  } | null;
  credentials_saml?: {
    created_at?: string;
    logged_in_at?: string;
  } | null;
  credentials_oidc?: {
    created_at?: string;
    logged_in_at?: string;
  } | null;
  credentials_api3?: Array<{ id?: string | number; is_disabled?: boolean }> | null;
}

interface RawArtifact {
  key?: string;
  value?: string | Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
  created_by_userid?: string | number;
}

interface RawGitBranch {
  name?: string;
  personal?: boolean;
  is_production?: boolean;
}

export function isLookerAdminProfile(me: RawMeResponse | null | undefined): boolean {
  return Boolean(me?.can?.index_details === true && me?.can?.view_in_ui === true);
}

function classifyAccountStatus(u: RawGroupUser): {
  status: AccountActivationStatus;
  createdAt: string | null;
  loggedInAt: string | null;
} {
  const emailCred = u.credentials_email;
  const loggedInAt =
    emailCred?.logged_in_at ||
    u.credentials_google?.logged_in_at ||
    u.credentials_saml?.logged_in_at ||
    u.credentials_oidc?.logged_in_at ||
    null;

  const createdAt =
    emailCred?.created_at ||
    u.credentials_google?.created_at ||
    u.credentials_saml?.created_at ||
    u.credentials_oidc?.created_at ||
    null;

  if (u.is_disabled) {
    return { status: 'disabled', createdAt: createdAt || null, loggedInAt: loggedInAt || null };
  }
  if (loggedInAt) {
    return { status: 'active', createdAt: createdAt || null, loggedInAt };
  }
  if (emailCred && emailCred.account_setup_url_expired === true) {
    return { status: 'setup_expired', createdAt: createdAt || null, loggedInAt: null };
  }
  return { status: 'pending_invite', createdAt: createdAt || null, loggedInAt: null };
}

interface ParsedArtifactProgress {
  completedTasks: Record<string, CompletedTaskRecord>;
  taskFeedback: Record<string, TaskFeedbackEntry>;
  workflowMode: 'web_ide' | 'antigravity_cli' | null;
  firstOpenedAt: string | null;
  lastSeenAt: string | null;
  updatedAt: string | null;
}

function parseArtifactValue(raw: unknown): ParsedArtifactProgress {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  const completedTasks: Record<string, CompletedTaskRecord> = {};
  const rawCompleted = obj.completedTasks;
  if (rawCompleted && typeof rawCompleted === 'object') {
    for (const [taskId, rec] of Object.entries(rawCompleted as Record<string, unknown>)) {
      if (rec && typeof rec === 'object') {
        const passedAt = String((rec as { passedAt?: unknown }).passedAt ?? '');
        const summary = String((rec as { summary?: unknown }).summary ?? 'Completed');
        if (passedAt) {
          completedTasks[taskId] = { passedAt, summary };
        }
      }
    }
  }

  const taskFeedback: Record<string, TaskFeedbackEntry> = {};
  const rawFeedback = obj.taskFeedback;
  if (rawFeedback && typeof rawFeedback === 'object') {
    for (const [taskId, rec] of Object.entries(rawFeedback as Record<string, unknown>)) {
      if (rec && typeof rec === 'object') {
        const rating = (rec as { rating?: unknown }).rating;
        const updatedAt = String((rec as { updatedAt?: unknown }).updatedAt ?? '');
        const rawNote = (rec as { note?: unknown }).note;
        const cleanNote = typeof rawNote === 'string' ? rawNote.trim().slice(0, 240) : '';
        if ((rating === 'up' || rating === 'down') && updatedAt) {
          taskFeedback[taskId] = {
            rating,
            ...(cleanNote ? { note: cleanNote } : {}),
            updatedAt,
          };
        }
      }
    }
  }

  const wm = obj.preferredWorkflowMode;
  const workflowMode = wm === 'antigravity_cli' ? 'antigravity_cli' : wm === 'web_ide' ? 'web_ide' : null;

  return {
    completedTasks,
    taskFeedback,
    workflowMode,
    firstOpenedAt: typeof obj.firstOpenedAt === 'string' ? obj.firstOpenedAt : null,
    lastSeenAt: typeof obj.lastSeenAt === 'string' ? obj.lastSeenAt : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
  };
}

export function computeLabScores(
  config: AdminConsoleConfig,
  completedTasks: Record<string, CompletedTaskRecord>
): Record<string, ParticipantLabScore> {
  const out: Record<string, ParticipantLabScore> = {};
  for (const lab of config.labs) {
    const coreTasks = lab.tasks.filter((t) => t.tier !== 'stretch');
    const stretchTasks = lab.tasks.filter((t) => t.tier === 'stretch');

    let coreEarned = 0;
    let corePossible = 0;
    const completedTaskIds: string[] = [];

    for (const t of coreTasks) {
      corePossible += t.points;
      if (completedTasks[t.id]) {
        coreEarned += t.points;
        completedTaskIds.push(t.id);
      }
    }

    let stretchCompleted = 0;
    for (const t of stretchTasks) {
      if (completedTasks[t.id]) {
        stretchCompleted += 1;
        completedTaskIds.push(t.id);
      }
    }

    out[lab.id] = {
      labId: lab.id,
      coreEarned,
      corePossible,
      corePct: corePossible > 0 ? Math.min(100, Math.round((coreEarned / corePossible) * 100)) : 0,
      stretchCompleted,
      stretchTotal: stretchTasks.length,
      completedTaskIds,
    };
  }
  return out;
}

export async function fetchAdminDashboardSnapshot(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  config: AdminConsoleConfig
): Promise<AdminDashboardSnapshot> {
  // Defense-in-depth fail-closed admin verification BEFORE any cohort/artifact/branch calls.
  const me = await bridge.rawRequest<RawMeResponse>('GET', '/user', {
    fields: 'id,display_name,email,can',
  });
  if (!isLookerAdminProfile(me)) {
    throw new AdminAccessDeniedError(
      'Looker Administrator privileges are required to view participant rosters and completion telemetry.'
    );
  }

  const warnings: string[] = [];

  // Resolve cohort group IDs (supporting explicit groupId or groupName lookup).
  const resolvedCohortDefs: Array<{ groupId: string; label: string; track: 'developer' | 'consumer' }> = [];
  const needNameLookup = config.cohorts.some((c) => !c.groupId && c.groupName);
  let allGroups: RawGroup[] = [];
  if (needNameLookup) {
    try {
      const grpRes = await bridge.rawRequest<RawGroup[]>('GET', '/groups', { fields: 'id,name' });
      allGroups = Array.isArray(grpRes) ? grpRes : [];
    } catch {
      warnings.push('Could not enumerate Looker groups by name; specify numeric groupId in admin config.');
    }
  }

  for (const c of config.cohorts) {
    if (c.groupId) {
      resolvedCohortDefs.push({ groupId: String(c.groupId), label: c.label, track: c.track });
    } else if (c.groupName) {
      const found = allGroups.find((g) => String(g.name || '').toLowerCase() === c.groupName?.toLowerCase());
      if (found?.id) {
        resolvedCohortDefs.push({ groupId: String(found.id), label: c.label, track: c.track });
      } else {
        warnings.push(`Configured cohort group "${c.groupName}" was not found on this Looker instance.`);
      }
    }
  }

  const userFields =
    'id,display_name,first_name,last_name,email,is_disabled,personal_folder_id,group_ids,credentials_email,credentials_google,credentials_saml,credentials_oidc,credentials_api3';

  const [cohortUserResults, artifactsRes, branchesRes] = await Promise.all([
    Promise.all(
      resolvedCohortDefs.map(async (c) => {
        try {
          const users = await bridge.rawRequest<RawGroupUser[]>('GET', `/groups/${encodeURIComponent(c.groupId)}/users`, {
            fields: userFields,
          });
          return { cohort: c, users: Array.isArray(users) ? users : [] };
        } catch {
          warnings.push(`Unable to read users for Group #${c.groupId} (${c.label}).`);
          return { cohort: c, users: [] as RawGroupUser[] };
        }
      })
    ),
    bridge
      .rawRequest<RawArtifact[]>('GET', `/artifact/${encodeURIComponent(config.artifactNamespace)}/search`)
      .catch(() => {
        warnings.push(
          `No progress artifacts found yet in namespace "${config.artifactNamespace}" (expected before the first learner checks progress).`
        );
        return [] as RawArtifact[];
      }),
    config.targetProjectId
      ? bridge
          .rawRequest<RawGitBranch[]>('GET', `/projects/${encodeURIComponent(config.targetProjectId)}/git_branches`)
          .catch(() => {
            warnings.push(`Could not load Git branches for project "${config.targetProjectId}".`);
            return [] as RawGitBranch[];
          })
      : Promise.resolve([] as RawGitBranch[]),
  ]);

  const artifactByUserId = new Map<string, { parsed: ParsedArtifactProgress; createdAt: string | null; updatedAt: string | null }>();
  const rawArtifacts = Array.isArray(artifactsRes) ? artifactsRes : [];
  for (const a of rawArtifacts) {
    const key = String(a?.key || '');
    const uid = key.startsWith('user_') ? key.slice('user_'.length) : String(a?.created_by_userid || '');
    if (!uid) continue;
    artifactByUserId.set(uid, {
      parsed: parseArtifactValue(a.value),
      createdAt: a.created_at || null,
      updatedAt: a.updated_at || null,
    });
  }

  const branches = (Array.isArray(branchesRes) ? branchesRes : []).map((b) => ({
    name: String(b?.name || ''),
    personal: Boolean(b?.personal),
    is_production: Boolean(b?.is_production),
  }));

  const usersById = new Map<
    string,
    {
      user: RawGroupUser;
      cohortLabels: Set<string>;
      cohortGroupIds: Set<string>;
      isDeveloperCohort: boolean;
    }
  >();

  const resolvedCohorts = cohortUserResults.map(({ cohort, users }) => {
    for (const u of users) {
      const uid = String(u?.id ?? '');
      if (!uid) continue;
      let entry = usersById.get(uid);
      if (!entry) {
        entry = {
          user: u,
          cohortLabels: new Set<string>(),
          cohortGroupIds: new Set<string>(),
          isDeveloperCohort: false,
        };
        usersById.set(uid, entry);
      }
      entry.cohortLabels.add(cohort.label);
      entry.cohortGroupIds.add(cohort.groupId);
      if (cohort.track === 'developer') entry.isDeveloperCohort = true;
    }
    return {
      groupId: cohort.groupId,
      label: cohort.label,
      track: cohort.track,
      userCount: users.length,
    };
  });

  const participants: AdminParticipantRow[] = [];
  for (const [uid, entry] of usersById.entries()) {
    const u = entry.user;
    const displayName =
      String(u.display_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || `User #${uid}`).trim();
    const email = String(u.email || '').trim();
    const emailDomain = extractEmailDomain(email);
    const { status, createdAt, loggedInAt } = classifyAccountStatus(u);

    const art = artifactByUserId.get(uid);
    const completedTasks = art?.parsed.completedTasks ?? {};
    const labScores = computeLabScores(config, completedTasks);

    const passedTimestamps = Object.values(completedTasks)
      .map((t) => t.passedAt)
      .filter(Boolean)
      .sort();
    const lastCheckpointAt = passedTimestamps.length > 0 ? passedTimestamps[passedTimestamps.length - 1] : null;
    const lastSeenAt = art?.parsed.lastSeenAt || art?.parsed.updatedAt || art?.updatedAt || lastCheckpointAt;
    const firstOpenedAt = art?.parsed.firstOpenedAt || art?.createdAt || null;

    const { devBranches, sharedBranches } = matchUserBranches(displayName, email, branches, config.branchPrefix);
    const activeApi3 = Array.isArray(u.credentials_api3)
      ? u.credentials_api3.filter((c) => c && !c.is_disabled).length
      : 0;

    participants.push({
      userId: uid,
      displayName,
      email,
      emailDomain,
      cohortLabels: Array.from(entry.cohortLabels),
      cohortGroupIds: Array.from(entry.cohortGroupIds),
      isDeveloperCohort: entry.isDeveloperCohort,
      accountStatus: status,
      createdAt,
      loggedInAt,
      api3KeyCount: activeApi3,
      personalFolderId: String(u.personal_folder_id || ''),
      portalOpened: Boolean(art),
      firstOpenedAt,
      lastSeenAt,
      lastCheckpointAt,
      workflowMode: art?.parsed.workflowMode ?? null,
      completedTasks,
      taskFeedback: art?.parsed.taskFeedback ?? {},
      labScores,
      devBranches,
      sharedBranches,
    });
  }

  return {
    fetchedAt: new Date().toISOString(),
    adminDisplayName: String(me.display_name || 'Looker Admin'),
    adminEmail: String(me.email || ''),
    config,
    resolvedCohorts,
    participants,
    totalArtifactCount: rawArtifacts.length,
    warnings,
  };
}
