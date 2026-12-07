import type {
  CheckSpec,
  CheckpointCriterionPreview,
  LabProgramSpec,
  TaskCheckpointSpec,
} from '../schema/labSpec';

export interface LookLabPreviewGlobals {
  enabled: boolean;
  lookerBaseUrl: string;
  spec?: LabProgramSpec;
  roleOverride?: 'auto' | 'developer' | 'consumer';
  checkpointMode?: 'live' | 'mock_pass' | 'mock_fail' | 'mock_recheck';
  onApiLog?: (entry: {
    id: string;
    timestamp: string;
    method: string;
    path: string;
    status: number;
    durationMs: number;
    ok: boolean;
    error?: string;
  }) => void;
}

declare global {
  interface Window {
    __LOOKLAB_PREVIEW__?: LookLabPreviewGlobals;
  }
}

let cachedProgramSpec: LabProgramSpec | null = null;
let cachedCheckpoints: Record<string, TaskCheckpointSpec> | null = null;

function decodeBase64Utf8(b64Str: string): string {
  if (!b64Str) return '{}';
  if (typeof atob === 'function') {
    const bin = atob(b64Str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(b64Str, 'base64').toString('utf8');
}

export function setRuntimeSpec(spec: LabProgramSpec | null): void {
  cachedProgramSpec = spec;
  cachedCheckpoints = null;
  if (spec) {
    const map: Record<string, TaskCheckpointSpec> = {};
    for (const lab of spec.labs) {
      for (const task of lab.tasks) {
        if (task.checkpoint) {
          map[task.id] = task.checkpoint;
        }
      }
    }
    cachedCheckpoints = map;
  }
}

export function hydrateBakedSpec(
  bakedSpec: LabProgramSpec | null,
  bakedCheckpointsB64: string
): void {
  if (cachedProgramSpec) return;
  if (typeof window !== 'undefined' && window.__LOOKLAB_PREVIEW__?.spec) {
    setRuntimeSpec(window.__LOOKLAB_PREVIEW__.spec);
    return;
  }
  if (!bakedSpec) return;
  const decodedCheckpoints = JSON.parse(
    decodeBase64Utf8(bakedCheckpointsB64)
  ) as Record<string, TaskCheckpointSpec>;

  const hydrated: LabProgramSpec = {
    ...bakedSpec,
    labs: bakedSpec.labs.map((lab) => ({
      ...lab,
      tasks: lab.tasks.map((task) => ({
        ...task,
        checkpoint: task.checkpoint ?? decodedCheckpoints[task.id],
      })),
    })),
  };
  cachedProgramSpec = hydrated;
  cachedCheckpoints = decodedCheckpoints;
}

export function getProgramSpec(): LabProgramSpec {
  if (typeof window !== 'undefined' && window.__LOOKLAB_PREVIEW__?.spec) {
    if (cachedProgramSpec !== window.__LOOKLAB_PREVIEW__.spec) {
      setRuntimeSpec(window.__LOOKLAB_PREVIEW__.spec);
    }
  }
  if (!cachedProgramSpec) {
    throw new Error('LookLab specification has not been initialized.');
  }
  return cachedProgramSpec;
}

export function getTaskCheckpoint(taskId: string): TaskCheckpointSpec | undefined {
  const spec = getProgramSpec();
  if (cachedCheckpoints && cachedCheckpoints[taskId]) {
    return cachedCheckpoints[taskId];
  }
  for (const lab of spec.labs) {
    for (const task of lab.tasks) {
      if (task.id === taskId) return task.checkpoint;
    }
  }
  return undefined;
}

function previewItemsForCheck(check: CheckSpec, index: number): CheckpointCriterionPreview[] {
  const hintFields = {
    ...(check.showMeWhere ? { showMeWhere: check.showMeWhere } : {}),
    ...(check.showMeHref ? { showMeHref: check.showMeHref } : {}),
  };

  if (check.previewLabel) {
    return [{ id: `preview_${check.type}_${index}`, label: check.previewLabel, ...hintFields }];
  }

  switch (check.type) {
    case 'dev_mode':
      return [{ id: check.id ?? 'dev_mode', label: check.label ?? 'Development Mode is ON', ...hintFields }];
    case 'knowledge_check':
      return [
        {
          id: check.id ?? `knowledge_${check.quizId}`,
          label: check.label ?? `Comprehension check passed (>= ${check.minScorePct ?? 80}%)`,
          ...hintFields,
        },
      ];
    case 'dev_branch':
      return [{ id: check.id ?? 'dev_branch', label: check.label ?? 'Personal Development Mode branch active', ...hintFields }];
    case 'lookml_validate':
      return [{ id: check.id ?? 'lookml_validate', label: check.label ?? 'LookML Validator clean (0 errors)', ...hintFields }];
    case 'lookml_data_tests':
      return [{ id: check.id ?? 'lookml_data_tests', label: check.label ?? 'LookML Data Tests pass', ...hintFields }];
    case 'explore_fields':
      return check.fields.map((f) => ({
        id: `field_${f.name}`,
        label: `Field ${f.name} defined in ${f.category === 'dimensions' ? 'Dimensions' : 'Measures'}`,
        ...hintFields,
      }));
    case 'explore_guardrails':
      return [
        {
          id: check.id ?? `${check.guardrailType}_${check.fieldContains}`,
          label:
            check.label ??
            `Explore guardrail (${check.guardrailType}) configured on field matching "${check.fieldContains}"`,
          ...hintFields,
        },
      ];
    case 'sql_pattern_check':
    case 'query_invariant':
      return [{ id: check.id, label: check.label, ...hintFields }];
    case 'dashboard_activity':
      return [
        {
          id: check.id ?? 'dashboard_activity',
          label: check.label ?? 'Personal Tile Alert or Scheduled Delivery created by your account',
          ...hintFields,
        },
      ];
    case 'personal_board_pin':
      return [
        { id: 'personal_board_exists', label: 'Personal Looker Board created', ...hintFields },
        {
          id: 'filtered_board_pin',
          label:
            check.requireCustomFilterUrl !== false
              ? 'Dashboard pinned to your Board with "Include custom filter values" enabled'
              : 'Dashboard pinned to your personal Board',
          ...hintFields,
        },
      ];
    case 'scratch_dashboard': {
      const items: CheckpointCriterionPreview[] = [
        {
          id: 'scratch_dash_tiles',
          label: `Purpose-built dashboard in Personal Folder with >= ${check.minVisTiles ?? 2} visualization tiles`,
          ...hintFields,
        },
      ];
      if (check.requireFilterOrTextOrNote !== false) {
        items.push({
          id: 'scratch_dash_filter_or_text',
          label: 'Interactive Dashboard Filter or Text/Note context saved on your dashboard',
          ...hintFields,
        });
      }
      if (check.requiredVisTypes && check.requiredVisTypes.length > 0) {
        items.push({
          id: 'scratch_dash_vis_types',
          label: `Includes required visualization types (${check.requiredVisTypes.join(', ')})`,
          ...hintFields,
        });
      }
      return items;
    }
    case 'personal_look':
      return [
        {
          id: 'pivoted_calc_look',
          label: `Saved Look in Personal Folder${check.exploreLabel ? ` on ${check.exploreLabel}` : ''}`,
          ...hintFields,
        },
      ];
    case 'ca_agent':
      return [
        { id: 'agent_exists', label: 'Personal Conversational Analytics Agent created', ...hintFields },
        { id: 'agent_instructions', label: 'Behavioral System Instructions configured on your Data Agent', ...hintFields },
        {
          id: 'golden_query',
          label: `At least ${check.minGoldenQueries ?? 1} Verified Query saved on your Data Agent`,
          ...hintFields,
        },
        { id: 'agent_conversations', label: 'Multi-turn investigation executed with your Data Agent', ...hintFields },
      ];
    case 'api3_creds':
      return [
        {
          id: check.id ?? 'api3_creds',
          label: check.label ?? 'Personal self-service Looker API3 key generated at /account',
          ...hintFields,
        },
      ];
    case 'published_data_app':
      return [
        {
          id: check.id ?? 'published_data_app',
          label: check.label ?? 'Governed Data App inline extension published to Personal Folder',
          ...hintFields,
        },
      ];
    case 'custom':
      return [{ id: `custom_${check.handler}`, label: `Custom check (${check.handler})`, ...hintFields }];
  }
}

export function deriveCheckpointPreviewCriteria(checkpoint: TaskCheckpointSpec): CheckpointCriterionPreview[] {
  const out: CheckpointCriterionPreview[] = [];
  for (let i = 0; i < checkpoint.checks.length; i++) {
    out.push(...previewItemsForCheck(checkpoint.checks[i], i));
  }
  return out;
}

export function getTaskPreviewCriteria(taskId: string): CheckpointCriterionPreview[] {
  const cp = getTaskCheckpoint(taskId);
  return cp ? deriveCheckpointPreviewCriteria(cp) : [];
}
