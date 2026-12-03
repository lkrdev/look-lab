declare module 'virtual:lab-spec' {
  import type { LabProgramSpec } from './schema/labSpec';
  export const BAKED_PROGRAM_SPEC: LabProgramSpec | null;
  export const BAKED_CHECKPOINTS_B64: string;
}
