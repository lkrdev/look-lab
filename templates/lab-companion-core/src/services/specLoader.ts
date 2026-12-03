import type { LabProgramSpec, TaskCheckpointSpec } from '../schema/labSpec';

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
