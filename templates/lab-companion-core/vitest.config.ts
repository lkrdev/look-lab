import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    {
      name: 'looklab-virtual-spec-test',
      resolveId(id) {
        if (id === 'virtual:lab-spec') return '\0virtual:lab-spec';
        return null;
      },
      load(id) {
        if (id === '\0virtual:lab-spec') {
          return 'export const BAKED_PROGRAM_SPEC = null; export const BAKED_CHECKPOINTS_B64 = "";';
        }
        return null;
      },
    },
  ],
  test: {
    environment: 'node',
  },
});
