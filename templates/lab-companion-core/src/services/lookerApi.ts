import type { ExtensionSDK } from '@looker/extension-sdk';
import type { Looker40SDK } from '@looker/sdk';
import type {
  LabProgramSpec,
  LearnerContext,
  LiveBenchmarkTableWidgetSpec,
  LiveMetricBannerWidgetSpec,
} from '../schema/labSpec';

export interface RawLookerResponse {
  ok?: boolean;
  statusCode?: number;
  status?: number;
  body?: unknown;
  error?: unknown;
}

type RawRequestFn = (
  method: string,
  path: string,
  queryParams?: Record<string, unknown>,
  body?: unknown
) => Promise<RawLookerResponse>;

export interface LookerBridge {
  mode: 'extension' | 'local_preview';
  extensionSDK?: ExtensionSDK;
  core40SDK?: Looker40SDK;
  rawRequest: <T = unknown>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    queryParams?: Record<string, unknown>,
    body?: unknown
  ) => Promise<T>;
  openUrl: (href: string, external?: boolean) => void;
  copyText: (text: string) => Promise<boolean>;
}

function parseBody<T>(resp: RawLookerResponse): T {
  const raw = resp?.body !== undefined ? resp.body : resp;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return JSON.parse(trimmed) as T;
      } catch {
        return raw as unknown as T;
      }
    }
  }
  return raw as T;
}

export function createLocalPreviewBridge(): LookerBridge {
  const previewCfg = typeof window !== 'undefined' ? window.__LOOKLAB_PREVIEW__ : undefined;
  const lookerBaseUrl = String(previewCfg?.lookerBaseUrl ?? '').replace(/\/+$/, '');

  const rawRequest = async <T = unknown>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    queryParams?: Record<string, unknown>,
    body?: unknown
  ): Promise<T> => {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const started = performance.now();
    const res = await fetch('/api/looker-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        method,
        path: cleanPath,
        queryParams: queryParams ?? undefined,
        body: body ?? undefined,
      }),
    });

    const durationMs = Math.round(performance.now() - started);
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: number;
      body?: unknown;
      error?: string;
    };
    const status = Number(payload?.status ?? res.status);

    previewCfg?.onApiLog?.({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      method,
      path: cleanPath,
      status,
      durationMs,
      ok: res.ok && payload.ok !== false && status < 400,
      error: !res.ok || payload.ok === false || status >= 400 ? String(payload.error ?? 'Request failed') : undefined,
    });

    if (!res.ok || payload.ok === false || status >= 400) {
      throw new Error(`Looker API ${method} ${cleanPath} (${status}): ${payload.error || 'Request rejected'}`);
    }
    return payload.body as T;
  };

  const openUrl = (href: string, external?: boolean) => {
    const target = href.trim();
    if (!target) return;
    if (external || /^https?:\/\//i.test(target)) {
      window.open(target, '_blank', 'noopener,noreferrer');
      return;
    }
    if (target.startsWith('/') && lookerBaseUrl) {
      window.open(`${lookerBaseUrl}${target}`, '_blank', 'noopener,noreferrer');
    }
  };

  const copyText = async (text: string): Promise<boolean> => {
    if (!text) return false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  return { mode: 'local_preview', rawRequest, openUrl, copyText };
}

export async function initLookerBridge(): Promise<LookerBridge> {
  if (typeof window !== 'undefined' && window.__LOOKLAB_PREVIEW__?.enabled) {
    return createLocalPreviewBridge();
  }

  const { connectExtensionHost, LookerExtensionSDK } = await import('@looker/extension-sdk');
  const extensionSDK = await connectExtensionHost({ chattyTimeout: 120000 });
  const core40SDK = LookerExtensionSDK.createClient(extensionSDK) as unknown as Looker40SDK;

  const transport = (
    core40SDK as unknown as {
      authSession?: { transport?: { rawRequest?: RawRequestFn } };
    }
  ).authSession?.transport;

  const rawRequest = async <T = unknown>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    queryParams?: Record<string, unknown>,
    body?: unknown
  ): Promise<T> => {
    if (!transport || typeof transport.rawRequest !== 'function') {
      throw new Error('Looker Extension SDK raw transport is unavailable.');
    }
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const serializedBody =
      body !== undefined && body !== null
        ? typeof body === 'string'
          ? body
          : JSON.stringify(body)
        : undefined;
    const resp = await transport.rawRequest(method, cleanPath, queryParams, serializedBody);
    const status = Number(resp?.statusCode ?? resp?.status ?? 200);
    if (resp?.ok === false || status >= 400) {
      const parsedErr = parseBody<{ message?: string; error?: string }>(resp);
      const detail =
        typeof parsedErr === 'object' && parsedErr !== null
          ? parsedErr.message || parsedErr.error || 'Request rejected'
          : String(parsedErr || 'Request rejected');
      throw new Error(`Looker API ${method} ${cleanPath} (${status}): ${detail}`);
    }
    return parseBody<T>(resp);
  };

  const openUrl = (href: string, external?: boolean) => {
    const target = href.trim();
    if (!target) return;
    try {
      extensionSDK.openBrowserWindow(target, '_blank');
    } catch {
      if (!external && target.startsWith('/')) {
        extensionSDK.updateLocation(target);
      }
    }
  };

  const copyText = async (text: string): Promise<boolean> => {
    if (!text) return false;
    try {
      await extensionSDK.clipboardWrite(text);
      return true;
    } catch {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    }
  };

  return { mode: 'extension', extensionSDK, core40SDK, rawRequest, openUrl, copyText };
}

export function deriveUserAlias(firstName?: string | null, lastName?: string | null, displayName?: string | null): string {
  const base = `${firstName || ''}${lastName ? '_' + lastName : ''}`.trim() || displayName || 'learner';
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'learner';
}

export async function fetchLearnerContext(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  lookerCfg: Pick<LabProgramSpec['looker'], 'projectId' | 'modelName' | 'exploreName'>
): Promise<LearnerContext> {
  const [me, session, explorePerms] = await Promise.all([
    bridge.rawRequest<{
      id?: string | number;
      display_name?: string;
      first_name?: string;
      last_name?: string;
      personal_folder_id?: string | number;
      can_manage_api3_creds?: boolean;
    }>('GET', '/user'),
    bridge.rawRequest<{
      workspace_id?: string;
      can?: { update?: boolean; view?: boolean };
    }>('GET', '/session'),
    bridge
      .rawRequest<{
        can_develop?: boolean;
        can_see_lookml?: boolean;
      }>('GET', `/lookml_models/${lookerCfg.modelName}/explores/${lookerCfg.exploreName}`, {
        fields: 'can_develop,can_see_lookml',
      })
      .catch(() => null),
  ]);

  const canDevelop = Boolean(explorePerms?.can_develop ?? session?.can?.update ?? false);
  const canSeeLookml = Boolean(explorePerms?.can_see_lookml ?? canDevelop);
  const workspaceId: 'production' | 'dev' = canDevelop && session?.workspace_id === 'dev' ? 'dev' : 'production';

  let gitBranch: string | null = null;
  if (canDevelop && workspaceId === 'dev') {
    try {
      const branch = await bridge.rawRequest<{ name?: string }>('GET', `/projects/${lookerCfg.projectId}/git_branch`);
      gitBranch = branch?.name ? String(branch.name) : null;
    } catch {
      gitBranch = null;
    }
  }

  const displayName =
    String(me?.display_name || `${me?.first_name || ''} ${me?.last_name || ''}`.trim() || 'Practitioner').trim();

  return {
    userId: String(me?.id ?? '0'),
    displayName,
    userAlias: deriveUserAlias(me?.first_name, me?.last_name, displayName),
    personalFolderId: String(me?.personal_folder_id ?? ''),
    canManageApi3Creds: Boolean(me?.can_manage_api3_creds),
    canDevelop,
    canSeeLookml,
    workspaceId,
    gitBranch,
  };
}

export async function switchWorkspace(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  workspaceId: 'production' | 'dev'
): Promise<void> {
  await bridge.rawRequest('PATCH', '/session', undefined, { workspace_id: workspaceId });
}

export async function withWorkspace<T>(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  target: 'production' | 'dev' | 'preserve',
  fn: () => Promise<T>
): Promise<T> {
  if (target === 'preserve') {
    return fn();
  }
  const prevSession = await bridge
    .rawRequest<{ workspace_id?: string }>('GET', '/session')
    .catch(() => null);
  const prevWs: 'production' | 'dev' = prevSession?.workspace_id === 'dev' ? 'dev' : 'production';
  if (prevWs !== target) {
    await switchWorkspace(bridge, target);
  }
  try {
    return await fn();
  } finally {
    if (prevWs !== target) {
      await switchWorkspace(bridge, prevWs).catch(() => {});
    }
  }
}

export interface MetricBannerResult {
  totalAmount: number;
  excludedAmount: number;
  excludedSharePct: number;
}

export async function fetchMetricBannerWidget(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  widget: LiveMetricBannerWidgetSpec
): Promise<MetricBannerResult | null> {
  return withWorkspace(bridge, widget.workspace ?? 'preserve', async () => {
    const rows = await bridge.rawRequest<Array<Record<string, unknown>>>(
      'POST',
      '/queries/run/json',
      undefined,
      widget.query
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const excludedSet = new Set(widget.excludedStatuses.map((s) => s.toLowerCase()));
    let totalAmount = 0;
    let excludedAmount = 0;
    for (const r of rows) {
      const status = String(r[widget.statusField] ?? '').toLowerCase();
      const amt = Number(r[widget.amountField] ?? 0);
      if (!Number.isNaN(amt)) {
        totalAmount += amt;
        if (excludedSet.has(status)) {
          excludedAmount += amt;
        }
      }
    }
    const excludedSharePct = totalAmount > 0 ? (excludedAmount / totalAmount) * 100 : 0;
    return { totalAmount, excludedAmount, excludedSharePct };
  });
}

export async function fetchBenchmarkTableWidget(
  bridge: Pick<LookerBridge, 'rawRequest'>,
  widget: LiveBenchmarkTableWidgetSpec
): Promise<Array<Array<Record<string, unknown>>>> {
  return withWorkspace(bridge, widget.workspace ?? 'dev', async () => {
    return Promise.all(
      widget.sections.map((sec) =>
        bridge
          .rawRequest<Array<Record<string, unknown>>>('POST', '/queries/run/json', undefined, sec.query)
          .then((rows) => (Array.isArray(rows) ? rows : []))
      )
    );
  });
}
