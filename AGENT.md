# LookLab Agent Orchestrator

LookLab turns a customer's live Looker models (Mode A) or a turnkey sandbox dataset (Mode B) into a branded, role-gated, interactive **Looker Lab Companion Extension** with live Looker 4.0 API checkpoints, local preview before deploy, 4-stage QA verification, and 2-cohort RBAC provisioning.

**Workflow ordering lives here, not inside individual skills.** Always load the relevant skill in `skills/<name>/SKILL.md` before executing its phase.

---

## Strict Workspace Boundaries & Credential Isolation

1. **Workspace-Local Config Only**: Read Looker profile/auth settings exclusively from `./lab-studio-config.json` (which may reference a named `looker-cli` profile or workspace-local PKCE/API3 config). Never search parent directories or unrelated repos for credentials.
2. **Customer Labs Live Under `labs/<lab-name>/`**: Never mutate `templates/lab-companion-core/` or `skills/` for a single customer's lab. Customize via `labs/<lab-name>/lab-spec.json` and optional `labs/<lab-name>/customVerifiers.ts`.
3. **Single Unified Looker API 4.0 Surface**: All Looker discovery, dashboard tile audits, LookML authoring, live local preview proxying, and provisioning use **Looker API 4.0** via `scripts/lib/looker-client.mjs` (Primary: `looker-cli` OAuth PKCE via built-in `com.looker.cli`; Optional: built-in Node PKCE `scripts/auth-login.mjs`; Fallback: API3 key). No Managed MCP server is required.
4. **Never Stream Compiled Bundles Through LLM File-Edit Tools**: Compile `extensions/lab_companion.bundle.js` locally via `esbuild` and push via `git` (or `provision-looker.mjs deploy`).

---

## 6-Phase Authoring Workflow

### Phase 1 — Pre-Flight & Intake (`lab-curriculum-architect`)
1. Run `node scripts/bootstrap.mjs --check` to verify Node 20+, auth status (`looker-cli` / Node PKCE / API3), and caller privileges (Admin vs. Developer).
2. Interview the author (or extract from their brief) and **adapt the curriculum, project placement, and RBAC topology to what the lab admin actually asks for** — never force a cookie-cutter template when the prompt specifies custom goals, personas, explores, or constraints:
   - **Mode**: Mode A (existing customer Looker Explores/Dashboards) vs. Mode B (turnkey sandbox with baseline LookML + invariant tests).
   - **Project Placement**: Dedicated lab LookML project vs. registering inside an **existing LookML project** (`looker.existingProject: true`, custom `looker.applicationName`, collision-free `extensions/<appName>.bundle.js`, and non-destructive `sync-manifest.mjs --merge` / `--snippet`).
   - **RBAC / Access Topology**:
     - `greenfield_cohorts` (default for turnkey workshops: dedicated Groups, Permission Sets, scoped Model Set, Roles, optional `landing_page`).
     - `additive_existing_groups` (enterprise / IdP-synced users: append lab model(s) to `existingModelSets[]` and/or attach an additive lab Role to existing Looker Groups, auditing permission gaps without mutating corporate Permission Sets and keeping `setLandingPage: false` by default).
     - `model_only` (Terraform / IaC / manual handoff: emit only the model/extension access delta + minimum permission checklist).
   - **Tracks & Role-Gating**: Tailor to the admin's requested audience (Consumer-only, Developer-only, or dual-track): Data Consumers & Explorers (`requiresDeveloper: false`), Data Modelers (`requiresDeveloper: true`), optional Bonus Challenge labs (e.g., Governed Data Apps — open to business users by default with `consumer*` copy overrides).
   - **Time Budget, Early Wins & Stretch Challenges**: Scope each lab's Core `100/100` track to the admin's time budget (default **30–35 mins** inside a 45-min slot, with a <5-min early-win Task 1 checkpoint), and decouple advanced coding/styling challenges into optional `tier: "stretch"` (`points: 0`) tasks with Bonus Badges.
   - **Optional Admin Instructor Console (Opt-In Only)**: Ask if the author wants a separate Admin-only Instructor Console—either in a net-new isolated project (`<project_id>_admin::lab_admin`) OR registered inside an **existing verified admin-only LookML project** (`--existing-project`, verified to have zero models in any non-admin Model Set). **Do NOT create or provision an Admin Console unless the author explicitly requests it.**
3. Load matching starter module templates from `skills/lab-curriculum-architect/recipes/`.

### Phase 2 — Live Grounding & Starter Asset Audit (`lab-model-discovery`)
1. Query live Looker API 4.0 via `looker-cli` (or `scripts/lib/looker-client.mjs`) to verify every model, explore, dimension, measure, filter, parameter, dashboard, and Look before writing a single line of `lab-spec.json`.
2. **Mandatory Starter Dashboard Audit**: Execute every query element on every referenced starter dashboard and verify **0 query errors** before including it in a lab.
3. Verify cascading linked-filter cardinality (e.g. Country → State) returns visually obvious narrowed results.

### Phase 3 — Curriculum Wireframe Approval
Present a concise blueprint before generating files:
- Executive problem statement & goals + inline Concept Diagrams (`content_ecosystem`, `explore_anatomy`, `modeler_sdlc_perf`, or custom `flow_diagram`).
- Morning-to-Afternoon dovetail (when both Consumer and Developer tracks exist).
- Guided Walkthrough → Independent Challenge split (`hands_on` for Consumers, `code` for Developers) and exact checkpoint primitives.
- Least-privilege Looker entitlements (`core_api_methods` & `new_window_external_urls`).
Wait for user sign-off before proceeding to Phase 4.

### Phase 4 — Spec, LookML & Extension Build (`lab-extension-builder`, `lab-verifier-authoring`, `lab-sandbox-bootstrapper`)
1. Author `labs/<lab-name>/lab-spec.json` (plus optional `customVerifiers.ts` only if the 14 declarative primitives cannot express a bespoke check).
2. For Mode B sandboxes, generate baseline LookML views/explores (pinning NDTs against `conditionally_filter` truncation and avoiding `full_outer` inventory fanout) and algebraic invariant `tests/*.test.lkml`.
3. Run `node scripts/sync-manifest.mjs --spec labs/<lab-name>/lab-spec.json` to emit least-privilege `manifest.lkml` (pass `--merge <existing-manifest.lkml>` or `--snippet` when registering into an existing LookML project so existing constants, dependencies, and applications are preserved).
4. Compile `dist/<bundle>.js` (`dist/lab_companion.bundle.js` or `dist/<applicationName>.bundle.js`) via `LAB_SPEC=... npm --prefix templates/lab-companion-core run build`.

### Phase 5 — Local Live Preview & 4-Stage QA (`lab-previewer` + `verify-lab.mjs`)
1. Run `node scripts/verify-lab.mjs labs/<lab-name>/lab-spec.json` (Stage 1: Schema/TS/IIFE compile; Stage 2: Pedagogy/Route/Entitlement/Security static audit; Stage 3: Live Looker API & starter dashboard dry-run; Stage 4: Local preview render check). Self-heal until exit code is `0`.
2. Launch local preview (`node preview-server/start-preview.mjs labs/<lab-name>/lab-spec.json`) and present the live preview URL (`http://127.0.0.1:8780/`) so the author can test Laptop/Ultrawide viewports, Developer vs. Consumer role modes, and Live vs. Mock checkpoints before publishing to Looker.

### Phase 6 — Provisioning, Production Deploy & Pre-Event Sync (`lab-provisioning-ops`)
1. Generate `labs/<lab-name>/provision-manifest.json` using the requested `provisioningMode` (`greenfield_cohorts`, `additive_existing_groups`, or `model_only`) and `existingProject` setting (strictly excluding `admin_agents` and `deploy`), plus `ADMIN_HANDOFF_RUNBOOK.md`.
2. If caller has Looker Admin permissions: run `node scripts/provision-looker.mjs plan --manifest ...`, review the diff with the user, and run `apply` only after explicit confirmation.
3. If caller is non-admin: hand off `ADMIN_HANDOFF_RUNBOOK.md` + `provision-manifest.json` + compiled bundle + `manifest.lkml` (or `--snippet` for existing projects).
4. **Optional (On Explicit User Request Only) — Isolated Admin Instructor Console**: If and only if the author requested a live participant roster & score console, build and provision it either into a **separate net-new LookML project** (`<project_id>_admin`) OR an **existing verified admin-only LookML project** (`--existing-project`, audited so zero models in that project appear in any non-admin Model Set) using `node scripts/provision-admin-console.mjs plan|apply --config ...` (or generate `ADMIN_CONSOLE_RUNBOOK.md`).
5. Before workshop day, re-run `verify-lab.mjs` Stage 3 against live warehouse data to confirm all benchmarks and invariants remain valid after daily ETL refreshes.

---

## Skill Routing Table

| Intent | Load Skill |
| :--- | :--- |
| Design curriculum, pick tracks, load recipes | `skills/lab-curriculum-architect/SKILL.md` |
| Discover live Looker models, fields, dashboards, audit tiles | `skills/lab-model-discovery/SKILL.md` |
| Author `lab-spec.json`, compile bundle, run 4-stage QA | `skills/lab-extension-builder/SKILL.md` |
| Start/stop/inspect local preview workbench | `skills/lab-previewer/SKILL.md` |
| Configure 14 declarative verifiers or write `customVerifiers.ts` | `skills/lab-verifier-authoring/SKILL.md` |
| Bootstrap Mode B sandbox LookML, NDTs, and invariant tests | `skills/lab-sandbox-bootstrapper/SKILL.md` |
| Provision Groups/Roles/`landing_page`, deploy, manage API3 keys, build Admin Runbook | `skills/lab-provisioning-ops/SKILL.md` |
| Check for LookLab updates and upgrade safely with rollback | `skills/toolkit-updater/SKILL.md` |
