---
name: lab-provisioning-ops
description: Generates provision-manifest.json and ADMIN_HANDOFF_RUNBOOK.md, provisions isolated two-cohort Looker RBAC (Consumers vs. Developers, strictly excluding admin_agents and deploy), sets Group landing_page attributes, wires Git remotes and production deploys, and manages temporary self-service API3 key lifecycles.
---

# Lab Provisioning & Operations

Close every Looker instance administration, deployment, and day-of-event operation cleanly through `scripts/provision-looker.mjs` (or a copy-paste `ADMIN_HANDOFF_RUNBOOK.md` when the author is non-admin).

## Provisioning Topology Modes (`provisioningMode`)

Choose the topology that matches the customer's Looker instance governance (set in `provision-manifest.json`):

1. **`greenfield_cohorts` (Default — Turnkey Workshops & Sandboxes)**: Creates/updates scoped Model Set (`modelNames` or `[modelName]`), cohort Groups, Permission Sets, Roles, and sets `landing_page` by default (override via `setLandingPage: false`).
2. **`additive_existing_groups` (Enterprise / IdP-Synced Groups)**:
   - **Additive Model Set Expansion (`existingModelSets: [...]`)**: Appends the lab model(s) via `PATCH /model_sets/:id` without removing any existing production models.
   - **Existing Group Audit & Optional Additive Lab Role (`cohorts[].existingGroupName` / `groupId`)**: Never auto-creates duplicate groups; audits each group's effective permissions for lab gaps without mutating existing corporate Permission Sets, and optionally attaches a lightweight lab-scoped Role alongside existing roles.
   - **Preserves `landing_page` by default (`setLandingPage: false`)** so everyday BI users are not redirected into the lab portal on login.
3. **`model_only` (Terraform / IaC / Manual RBAC Handoff)**: Performs zero Group/Role/PermissionSet API mutations; outputs only the model/extension access delta, portal URL, and minimum permission checklist in `ADMIN_HANDOFF_RUNBOOK.md`.

### Existing LookML Project Registration (`existingProject: true`)
When registering the lab extension inside an **existing** LookML project:
- Set `"existingProject": true` and a unique `"applicationName"` in both `lab-spec.json` and `provision-manifest.json`.
- Merge `manifest.lkml` non-destructively via `node scripts/sync-manifest.mjs --spec ... --merge <existing-manifest.lkml> --out ...` (preserving constants, dependencies, and sibling extensions).
- `provision-looker.mjs deploy` preserves existing project-wide Git settings (`git_production_branch_name`, `allow_warnings`, `validation_required`) when `existingProject: true` (or `--existing-project`).

## Two-Cohort RBAC Isolation Standard

When running mixed Business Consumer + Developer workshops on a shared Looker instance:

| Cohort | Permission Set Highlights | Mandatory Exclusions |
| :--- | :--- | :--- |
| **Consumers (`requiresDeveloper: false`)** | `access_data`, `see_lookml_dashboards`, `see_looks`, `see_user_dashboards`, `explore`, `create_table_calculations`, `create_custom_fields`, `can_override_vis_config`, `see_sql`, `see_drill_overlay`, `clear_cache_refresh`, `save_content`, `save_looks`, `save_dashboards`, `save_agents`, `gemini_in_looker`, `chat_with_agent`, `chat_with_explore`, `download_with_limit`, `schedule_look_emails`, `create_alerts`, `follow_alerts` | **Exclude** `develop`, `see_lookml`, `admin_agents`, `deploy` |
| **Developers (`requiresDeveloper: true`)** | All Consumer permissions + `develop`, `see_lookml`, `use_sql_runner`, `see_pdts`, `see_datagroups` | **Exclude** `admin_agents`, `deploy` |

- **Why `can_override_vis_config` MUST be included**: Gates Looker's Chart Config Editor and **Visualization Assistant** in Explore Next.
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

## Optional Step (On Explicit User Request Only): Isolated Admin Instructor Console

**Do NOT build or provision the Admin Instructor Console by default.** Only run this step when the user explicitly asks for an Admin-only view of participant account activation, checkpoint drop-off funnels, and completion scores.

Because Looker grants extension access at the **Project / Model Set** level (and `search_artifacts` is not admin-restricted by Looker API), the Admin Console MUST live either in a **separate net-new LookML project** (`<project_id>_admin`) OR inside an **existing admin-only LookML project** (`--existing-project`, such as a BI CoE admin-tools project) whose models are **ALL excluded from every non-admin Model Set**. `provision-admin-console.mjs` audits every model in the target project and hard-blocks deployment if any non-admin Model Set has access (e.g., it refuses registration inside the learner's own lab project).

```bash
# Option A: Net-new isolated bare-Git admin project (<project_id>_admin)
node scripts/provision-admin-console.mjs plan \
  --config labs/<lab-name>/admin-config.json \
  --connection <CONNECTION_NAME>
node scripts/provision-admin-console.mjs apply \
  --config labs/<lab-name>/admin-config.json \
  --connection <CONNECTION_NAME>

# Option B: Register inside an EXISTING verified admin-only LookML project (non-destructive manifest merge)
node scripts/provision-admin-console.mjs plan \
  --config labs/<lab-name>/admin-config.json \
  --existing-project
node scripts/provision-admin-console.mjs apply \
  --config labs/<lab-name>/admin-config.json \
  --existing-project

# Optional: emit standalone Admin Console handoff runbook (or --snippet for manual manifest merge)
node scripts/provision-admin-console.mjs runbook \
  --config labs/<lab-name>/admin-config.json \
  --out labs/<lab-name>/ADMIN_CONSOLE_RUNBOOK.md
```

- **Admin URL**: `/extensions/<admin_project_id>::<admin_application_name>`
- **Hard Isolation**: Audits every LookML model in `<admin_project_id>` against all non-admin Model Sets so non-admins receive server-enforced `403`/`404`, never see the extension in Applications, and `lab_companion` never receives `search_artifacts` or user directory entitlements.
- **Runtime Defense-in-Depth**: On load, the extension enforces a fail-closed `GET /user` check (`can.index_details === true && can.view_in_ui === true`) and masks email addresses by default for safe classroom screen-sharing.
