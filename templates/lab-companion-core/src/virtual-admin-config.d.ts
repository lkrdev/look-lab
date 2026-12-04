declare module 'virtual:admin-config' {
  import type { AdminConsoleConfig } from './schema/adminConfig';
  export const BAKED_ADMIN_CONFIG: AdminConsoleConfig | null;
}
