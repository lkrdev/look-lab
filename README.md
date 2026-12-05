<h1>
  <img src="assets/logo.svg" alt="Look Lab logo" width="38" height="38" align="absmiddle" />
  &nbsp;Look Lab
</h1>

**Self-service hands-on Looker labs, local preview workbench, and multi-harness AI agent plugin.**

Look Lab lets customer BI Centers of Excellence (CoEs), Looker Partners, and trainers design, locally preview, verify, and deploy interactive **Looker Extension Framework Lab Portals** with live Looker 4.0 API checkpoints—either on **live customer Looker models (Mode A)** or **turnkey sandbox workshops (Mode B)**.

![Look Lab Interactive Lab Portal Overview showing learner progress, Dev Mode branch status, personal sandbox folder, and workshop tracks](docs/images/looklab-overview.png)

---

## Architecture

```mermaid
flowchart LR
  Author["BI CoE / Partner / Trainer"] -->|"Prompts in AI Harness"| Plugin["Look Lab Plugin\n(AGENT.md + 8 Skills + Recipes)"]
  Plugin -->|"Single Unified Auth & API 4.0\n(looker-cli OAuth / Node PKCE / API3)"| LookerAPI["Looker API 4.0\n(100% Coverage · Zero MCP Divide)"]
  Plugin -->|"Generates lab-spec.json"| LabDir["labs/<lab-name>/"]
  LabDir -->|"esbuild IIFE + sync-manifest"| Core["lab-companion-core\n(Role-Aware React 18 Engine)"]
  Core -->|"Live Local Preview BEFORE Deploy\n(127.0.0.1:8780 + /api/looker-proxy)"| Preview["Local Preview Server & Gallery\n(Viewports · Role Toggle · Live/Mock Checks)"]
  Preview -->|"4-Stage verify-lab.mjs QA"| Gate["0 Errors · 0 Broken Routes\n0 Failing Dashboard Tiles"]
  Gate -->|"Deploy + 2-Cohort RBAC"| Portal["Looker Extension Portal\n(/extensions/project::lab_companion)"]
```

---

## Key Capabilities

- **Role-Gated Two-Track Portals**: Automatically detects `can_develop` / `can_see_lookml` per user. Non-developer business users never see LookML labs, Development Mode pills, or Git branch UI; trainers get a 1-click **Consumer UI Preview** toggle.
- **14 Composable Declarative Verifier Primitives + `customVerifiers.ts` Escape Hatch**: Author ~90% of labs purely in `lab-spec.json` (zero custom TypeScript, zero `eval()`/`new Function()`), covering Dev Branches, LookML Validate, LookML Data Tests, Explore Fields/Synonyms, Explore Guardrails (`conditionally_filter`/`always_filter`), Aggregate Awareness SQL Rewrites, Live Algebraic Query Invariants, User-Owned Alerts/Schedules, Personal Board Custom-Filtered Pins (`/boards/search`), Scratch Dashboards, Personal Looks, Conversational Analytics Agents, Self-Service API3 Keys, and Published Data Apps.
- **Local Live Preview Before Deploy (`127.0.0.1:8780`)**: Preview every lab locally in the browser with a **Lab Gallery**, **Floating Preview Dock** (Ultrawide/1600px/1280px/Mobile viewports, Developer vs. Consumer role simulator, Live API vs. Mock Pass/Fail checkpoints, and API Request Inspector), backed by a server-side `/api/looker-proxy` BFF (**zero Looker CORS setup, zero tokens in browser JS**).
- **4-Stage Progressive QA (`scripts/verify-lab.mjs`)**: Compiles the IIFE bundle, enforces pedagogy/route/entitlement/security invariants, dry-runs live starter dashboard tiles for 0 errors, and validates local preview endpoints.
- **Least-Privilege Manifest Sync & Flexible RBAC Provisioning**: Auto-computes exact `core_api_methods` and `new_window_external_urls` into `manifest.lkml` (including non-destructive `--merge` / `--snippet` block upsert for **existing LookML projects**), supports `greenfield_cohorts`, `additive_existing_groups` (append models to existing Model Sets without hijacking `landing_page`), and `model_only` handoff topologies, and strictly blocks `admin_agents` and `deploy` on learner roles.
- **Universal 7-Harness Plugin Distribution**: Ships pure-POSIX adapters (`tools/build-adapters.sh`, `tools/install.sh`) for Antigravity, Claude Code, Gemini CLI, Codex CLI, Cursor, GitHub Copilot, and Windsurf.

## Example Lab UI

All screenshots below are captured from the included reference workshop ([examples/ecommerce-workshop/lab-spec.json](examples/ecommerce-workshop/lab-spec.json)) running in sanitized demo mode (`LOOKLAB_DEMO_MODE=1`).

### Guided Lab Module & Inline Concept Visuals

Each module combines structured walkthrough steps, expected-outcome callouts, inline architecture diagrams, live score/stretch-badge tracking, and automated Looker API 4.0 self-checking checkpoints:

![Look Lab Data Modelers module showing inline LookML lifecycle concept visual, guided walkthrough steps, and sidebar progress tracking](docs/images/looklab-module-modelers.png)

### Optional Admin Console (Isolated Project)

When opted in, Look Lab also generates a standalone admin-only Looker Extension (`<project>_admin::lab_admin`) to monitor cohort activation, Dev Mode branch adoption, and checkpoint completion funnels:

![Look Lab Admin Console showing cohort filters, activation KPIs, and live checkpoint completion funnels](docs/images/looklab-admin-console.png)

---

## Quick Start

### Prerequisites
- **Node.js 20+** (required for `esbuild` compilation, Local Preview Server, and scripts)
- **Looker API 4.0 access** via one of the three unified auth modes below (recommended: `looker-cli` OAuth PKCE)

### 1. Install Extension Core Dependencies
```bash
npm --prefix templates/lab-companion-core install
```

### 2. Authenticate With Looker (Single Unified API 4.0 System)

Look Lab intentionally uses **Looker API 4.0 directly** rather than splitting authoring across Managed MCP and separate admin scripts—giving **100% endpoint coverage** (models, explores, queries, `run_dashboard`, `/boards/search`, LookML validation, `deploy_ref_to_production`, Groups/Roles/`landing_page`, CA Agents, and `can_manage_api3_creds`) through a single auth layer (`scripts/lib/looker-client.mjs`).

Choose one of three supported authentication modes:

#### Option 1 — `looker-cli` OAuth PKCE (Recommended · Zero Admin Setup)
Looker ships the built-in **`com.looker.cli`** OAuth client pre-registered in its Application Library (callback `http://127.0.0.1:7777`, with built-in headless URL-paste fallback for SSH/Cloudtop). **No Looker Admin setup or custom OAuth app registration is required.**

```bash
# 1. Add and sign in to your Looker profile via OAuth PKCE
looker-cli profile add my-looker --host your-instance.looker.com --port 443
looker-cli profile use my-looker
looker-cli session login --oauth

# 2. Point this Look Lab workspace at that profile
cat > lab-studio-config.json <<'EOF'
{
  "authMode": "looker-cli",
  "lookerCliProfile": "my-looker"
}
EOF
chmod 600 lab-studio-config.json

# 3. Verify connectivity and privileges (Developer vs. Admin)
node scripts/bootstrap.mjs --check
```

#### Option 2 — Built-In Pure-Node OAuth 2.0 PKCE (No `looker-cli` Binary Required)
Use this if corporate policy restricts installing the `looker-cli` Go binary or if your Looker Admin prefers a dedicated custom OAuth client (with optional Group access control):

1. Ask a Looker Admin to register a custom OAuth client via **Admin -> Platform -> OAuth** or `register_oauth_client_app`:
   ```json
   {
     "client_guid": "looklab-workbench",
     "redirect_uri": "http://127.0.0.1:8780/callback",
     "display_name": "Look Lab Workbench",
     "description": "Local Look Lab preview and authoring OAuth client",
     "enabled": true
   }
   ```
   *(No Looker CORS allowlist configuration is required—Look Lab proxies all API calls server-side via `127.0.0.1:8780/api/looker-proxy`.)*
2. Authenticate via Look Lab's built-in PKCE `S256` flow (supports both automatic local callback and SSH/remote redirected-URL paste):
   ```bash
   node scripts/auth-login.mjs \
     --url https://your-instance.looker.com \
     --client-id looklab-workbench \
     --redirect-uri http://127.0.0.1:8780/callback
   ```
   Tokens are cached locally in `.lab-studio-auth.json` (`chmod 600`, gitignored) and auto-refreshed via `POST /api/token`.

#### Option 3 — API3 Key Fallback (CI / Port-Blocked Networks)
If interactive browser OAuth is blocked, store workspace-local API3 credentials in `./lab-studio-config.json` (`chmod 600`, gitignored):

```bash
node scripts/bootstrap.mjs   # Interactive wizard (choose Option 3)
```

---

### 3. Preview Locally Before Deploying to Looker

```bash
# Start detached local preview daemon on 127.0.0.1:8780
npm run preview:start -- examples/ecommerce-workshop/lab-spec.json

# If running on a remote workstation / Cloudtop, forward port 8780:
ssh -L 8780:127.0.0.1:8780 <your-host>
```

Open **`http://127.0.0.1:8780/`** for the Lab Gallery or **`http://127.0.0.1:8780/?lab=examples/ecommerce-workshop/lab-spec.json`** to inspect:
- **Viewport Presets**: `Ultrawide` · `1600px` · `1280px` · `420px`
- **Role Simulator**: `Auto` · `Developer` · `Consumer`
- **Checkpoint Mode**: `Live API` (proxied via `/api/looker-proxy`) · `Mock Pass` · `Mock Fail`
- **API Log Drawer**: Inspect every Looker 4.0 endpoint, status code, and latency
- **Sanitized Demo Mode**: Start with `LOOKLAB_DEMO_MODE=1 node preview-server/serve.mjs` (and append `&dock=0` to hide the floating preview dock) to preview or capture screenshots with a dummy learner profile (`Alex Rivera`, `lab/alex_rivera`, folder `#1042`) without reading personal Looker credentials.

Stop the preview server anytime:
```bash
npm run preview:stop
```

---

### 4. Sync Least-Privilege Manifest, Verify (4-Stage QA) & Compile

```bash
# 1. Auto-generate minimal core_api_methods + new_window_external_urls
node scripts/sync-manifest.mjs \
  --spec examples/ecommerce-workshop/lab-spec.json \
  --out examples/ecommerce-workshop/manifest.lkml

# Or non-destructively upsert ONLY the application: block into an existing project's manifest.lkml:
node scripts/sync-manifest.mjs \
  --spec labs/<lab-name>/lab-spec.json \
  --merge path/to/existing/manifest.lkml \
  --out path/to/existing/manifest.lkml

# 2. Run 4-Stage QA Gate (compile, pedagogy/route/security, live API/dashboard tiles, local preview)
node scripts/verify-lab.mjs examples/ecommerce-workshop/lab-spec.json

# 3. Compile standalone single-file classic IIFE bundle for Looker deployment
LAB_SPEC="$(pwd)/examples/ecommerce-workshop/lab-spec.json" \
LAB_BUNDLE_OUT="$(pwd)/examples/ecommerce-workshop/dist/lab_companion.bundle.js" \
npm --prefix templates/lab-companion-core run build
```

---

### 5. Provision RBAC & Deploy (Greenfield, Additive, or Model-Only Runbook)

`provision-manifest.json` supports three `provisioningMode` topologies: `greenfield_cohorts` (default), `additive_existing_groups` (append lab model(s) to existing Model Sets / attach additive Role to existing corporate Groups without modifying `landing_page`), and `model_only` (manual/IaC handoff). Set `"existingProject": true` when deploying into an existing shared LookML project.

```bash
# Non-admin developer: generate copy-paste Looker Admin Handoff Runbook
node scripts/provision-looker.mjs runbook \
  --manifest examples/ecommerce-workshop/provision-manifest.json \
  --out examples/ecommerce-workshop/ADMIN_HANDOFF_RUNBOOK.md

# Looker Admin: preview plan -> confirm -> apply -> deploy production branch
node scripts/provision-looker.mjs plan --manifest examples/ecommerce-workshop/provision-manifest.json
node scripts/provision-looker.mjs apply --manifest examples/ecommerce-workshop/provision-manifest.json
node scripts/provision-looker.mjs deploy --manifest examples/ecommerce-workshop/provision-manifest.json

# Optional Data Apps Bonus Lab: pre-workshop enable / post-workshop revoke self-service API3 keys
node scripts/provision-looker.mjs api-keys enable --group-id <GROUP_ID>
node scripts/provision-looker.mjs api-keys disable --group-id <GROUP_ID>
```

---

### 6. Install Look Lab as an AI Agent Plugin (7 Harnesses)

```bash
# Build all 7 harness bundles under dist/<harness>/looklab/ (pure POSIX sh/awk)
sh tools/build-adapters.sh

# Dry-run first, then install into your detected harness(es)
sh tools/install.sh --dry-run --harness all
sh tools/install.sh --harness auto

# Remove cleanly via receipt file
sh tools/install.sh --uninstall
```

---

## Repository Structure

| Path | Purpose |
| :--- | :--- |
| `AGENT.md` | 6-phase orchestrator & workspace isolation rules |
| `rules/lab-authoring-rules.md` | Pedagogy, role-gating, Looker API & security guardrails |
| `skills/` | 8 modular progressive-disclosure skills + 8 curriculum recipes |
| `templates/lab-companion-core/` | Generalized React 18 + TS + `esbuild` Looker Extension engine & 14 verifier primitives |
| `preview-server/` | Local Lab Preview Server (`127.0.0.1:8780`), Lab Gallery, `/api/looker-proxy` BFF & Floating Dock |
| `scripts/` | Unified `looker-client.mjs`, `oauth-pkce.mjs`, `bootstrap.mjs`, `sync-manifest.mjs`, `verify-lab.mjs`, `provision-looker.mjs` |
| `tools/` | Pure-POSIX 7-harness adapter generator (`build-adapters.sh`) & universal installer (`install.sh`) |
| `examples/ecommerce-workshop/` | Full declarative 3-lab, 10-checkpoint e-commerce enablement workshop (0 custom TS) |
| `examples/coe-analyst-onboarding/` | Mode A Consumer-only Finance Analyst onboarding example on a live Explore |
| `labs/` | Customer-authored labs (protected from toolkit upgrades) |

## Running All Automated Tests

```bash
npm test
```
