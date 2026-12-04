import type { PersistedProgress, RolePreviewMode, WorkflowMode } from '../schema/labSpec';
import type { LookerBridge } from './lookerApi';

interface RawArtifactRecord {
  key?: string;
  value?: string | Record<string, unknown>;
  version?: number;
}

export function createDefaultProgress(userId: string): PersistedProgress {
  return {
    userId,
    completedTasks: {},
    preferredWorkflowMode: 'web_ide',
    rolePreview: 'auto',
    updatedAt: new Date().toISOString(),
  };
}

export function progressArtifactKey(userId: string): string {
  const safeId = String(userId || '0').replace(/[^a-zA-Z0-9_-]/g, '');
  return `user_${safeId || '0'}`;
}

function parseProgressPayload(raw: unknown, userId: string): PersistedProgress {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return createDefaultProgress(userId);
    }
  }
  if (!obj || typeof obj !== 'object') {
    return createDefaultProgress(userId);
  }
  const rec = obj as Partial<PersistedProgress>;
  const mode: WorkflowMode = rec.preferredWorkflowMode === 'antigravity_cli' ? 'antigravity_cli' : 'web_ide';
  const rolePreview: RolePreviewMode = rec.rolePreview === 'consumer' ? 'consumer' : 'auto';
  const completedTasks: PersistedProgress['completedTasks'] = {};
  if (rec.completedTasks && typeof rec.completedTasks === 'object') {
    for (const [k, v] of Object.entries(rec.completedTasks)) {
      if (v && typeof v === 'object' && typeof v.passedAt === 'string') {
        completedTasks[k] = {
          passedAt: v.passedAt,
          summary: typeof v.summary === 'string' ? v.summary : 'Completed',
        };
      }
    }
  }
  return {
    userId,
    completedTasks,
    preferredWorkflowMode: mode,
    rolePreview,
    firstOpenedAt: typeof rec.firstOpenedAt === 'string' ? rec.firstOpenedAt : undefined,
    lastSeenAt: typeof rec.lastSeenAt === 'string' ? rec.lastSeenAt : undefined,
    updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
  };
}

export async function loadLearnerProgress(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  userId: string,
  namespace: string
): Promise<PersistedProgress> {
  const key = progressArtifactKey(userId);
  try {
    const res = await bridge.rawRequest<RawArtifactRecord[] | RawArtifactRecord>(
      'GET',
      `/artifact/${encodeURIComponent(namespace)}`,
      { key }
    );
    const item = Array.isArray(res) ? res[0] : res;
    if (item && item.value !== undefined) {
      return parseProgressPayload(item.value, userId);
    }
  } catch {
    // Artifact key does not exist yet on first visit; return clean initial progress.
  }
  return createDefaultProgress(userId);
}

export async function saveLearnerProgress(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  progress: PersistedProgress,
  namespace: string
): Promise<PersistedProgress> {
  const key = progressArtifactKey(progress.userId);
  const now = new Date().toISOString();
  const next: PersistedProgress = {
    ...progress,
    firstOpenedAt: progress.firstOpenedAt || now,
    lastSeenAt: now,
    updatedAt: now,
  };

  let existingVersion: number | undefined;
  try {
    const res = await bridge.rawRequest<RawArtifactRecord[] | RawArtifactRecord>(
      'GET',
      `/artifact/${encodeURIComponent(namespace)}`,
      { key }
    );
    const item = Array.isArray(res) ? res[0] : res;
    if (item && typeof item.version === 'number') {
      existingVersion = item.version;
    }
  } catch {
    existingVersion = undefined;
  }

  const updatePayload: Record<string, unknown> = {
    key,
    value: JSON.stringify(next),
    content_type: 'application/json',
  };
  if (existingVersion !== undefined) {
    updatePayload.version = existingVersion;
  }

  try {
    await bridge.rawRequest(
      'PUT',
      `/artifacts/${encodeURIComponent(namespace)}`,
      undefined,
      [updatePayload]
    );
  } catch {
    // Non-blocking persistence fallback: in-session React state retains progress.
  }

  return next;
}

const HEARTBEAT_MIN_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Persists a lightweight firstOpenedAt / lastSeenAt heartbeat when a learner opens the portal
 * in Looker (throttled to once every 5 minutes) so an optional Admin Console can distinguish
 * "logged into Looker" from "opened Lab Companion (0 pts)".
 */
export async function recordPortalHeartbeat(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  progress: PersistedProgress,
  namespace: string
): Promise<PersistedProgress> {
  const lastSeenMs = progress.lastSeenAt ? Date.parse(progress.lastSeenAt) : 0;
  if (progress.firstOpenedAt && lastSeenMs > 0 && Date.now() - lastSeenMs < HEARTBEAT_MIN_INTERVAL_MS) {
    return progress;
  }
  return saveLearnerProgress(bridge, progress, namespace);
}
