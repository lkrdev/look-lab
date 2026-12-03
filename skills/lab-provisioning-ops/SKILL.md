---
name: lab-provisioning-ops
description: Generates provision-manifest.json and ADMIN_HANDOFF_RUNBOOK.md, provisions isolated two-cohort Looker RBAC (Consumers vs. Developers, strictly excluding admin_agents and deploy), sets Group landing_page attributes, wires Git remotes and production deploys, and manages temporary self-service API3 key lifecycles.
---

# Lab Provisioning & Operations

Close every Looker instance administration, deployment, and day-of-event operation cleanly through `scripts/provision-looker.mjs` (or a copy-paste `ADMIN_HANDOFF_RUNBOOK.md` when the author is non-admin).

## Two-Cohort RBAC Isolation Standard

When running mixed Business Consumer + Developer workshops on a shared Looker instance:

| Cohort | Permission Set Highlights | Mandatory Exclusions |
| :--- | :--- | :--- |
| **Consumers (`requiresDeveloper: false`)** | `access_data`, `see_lookml_dashboards`, `see_looks`, `explore`, `save_content`, `save_dashboards`, `save_agents`, `gemini_in_looker`, `chat_with_agent`, `chat_with_explore`, `download_with_limit` | **Exclude** `develop`, `see_lookml`, `admin_agents`, `deploy` |
| **Developers (`requiresDeveloper: true`)** | All Consumer permissions + `develop`, `see_lookml`, `use_sql_runner`, `see_pdts` | **Exclude** `admin_agents`, `deploy` |

- **Why `admin_agents` MUST be excluded**: Even with Closed System enabled, `admin_agents` bypasses `content_metadata_access` and exposes every agent across the instance.
- **Why `deploy` MUST be excluded**: Keeps learners safely isolated in personal Development Mode branches without overwriting Production `master`.
- **Model Set**: Scope strictly to `["<lab_model_name>"]`.
- **Landing Page User Attribute**: Resolve `landing_page` User Attribute ID dynamically and bind both Groups to `/extensions/<project_id>::<app_id>`.

## Commands (`scripts/provision-looker.mjs`)

1. **Generate Non-Admin Handoff Runbook** (always run so any developer can hand off cleanly to a Looker Admin):
   ```bash
   node scripts/provision-looker.mjs runbook \
     --manifest labs/<lab-name>/provision-manifest.json \
     --out labs/<lab-name>/ADMIN_HANDOFF_RUNBOOK.md
   ```

2. **Dry-Run Provisioning Plan** (read-only diff — mandatory before `apply`):
   ```bash
   node scripts/provision-looker.mjs plan \
     --manifest labs/<lab-name>/provision-manifest.json
   ```

3. **Apply Provisioning Plan** (only after explicit human confirmation):
   ```bash
   node scripts/provision-looker.mjs apply \
     --manifest labs/<lab-name>/provision-manifest.json
   ```

4. **Deploy Production Branch** (ensures `git_release_mgmt_enabled: true`, preserves active instructor dev branches):
   ```bash
   node scripts/provision-looker.mjs deploy \
     --manifest labs/<lab-name>/provision-manifest.json
   ```

5. **Self-Service API3 Key Lifecycle for Data Apps Bonus Labs**:
   ```bash
   node scripts/provision-looker.mjs api-keys status --group-id <GROUP_ID>
   node scripts/provision-looker.mjs api-keys enable --group-id <GROUP_ID>   # Pre-workshop
   node scripts/provision-looker.mjs api-keys disable --group-id <GROUP_ID>  # Post-workshop (auto-revokes keys)
   ```
