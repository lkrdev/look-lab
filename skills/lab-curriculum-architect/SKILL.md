---
name: lab-curriculum-architect
description: Designs educational, role-gated Looker hands-on lab curricula (Mode A live customer models or Mode B turnkey sandboxes), selects composable module recipes, enforces Guided Walkthrough to Independent Challenge pedagogy, and drafts wireframes for stakeholder sign-off.
---

# Lab Curriculum Architect

Design cohesive, persona-aware Looker enablement labs grounded in real business narratives.

## Intake Dimensions

Gather (or confirm from the author's brief):
1. **Mode**:
   - **Mode A (Live Customer CoE)**: Built on the customer's existing Looker models, Explores, dashboards, and boards (zero synthetic data required).
   - **Mode B (Turnkey Sandbox)**: Bootstrapped with baseline LookML views/explores, algebraic LookML Data Tests, and sample/public BigQuery data.
2. **Role Tracks**:
   - **Data Consumers & Explorers** (`track: "consumer"`, `requiresDeveloper: false`): Boards, certified dashboards, Dashboard Agents, Explore Next + Insight Assistant, building dashboards from scratch, Conversational Analytics Data Agents.
   - **Data Modelers** (`track: "developer"`, `requiresDeveloper: true`): Morning-to-Afternoon dovetail, Datagroups, `conditionally_filter`, Join Pruning, compact Aggregate Awareness tables via Explore *Get LookML*, cross-view semantic metrics, Native Derived Tables (NDTs), and AI-assisted LookML (`Antigravity + looker-cli + looker-skills`).
   - **Bonus Challenge (e.g., Governed Data Apps)** (`tier: "challenge"`, `requiresDeveloper: false` when exposed to business users with `consumerTitle`/`consumerSubtitle` overrides): 3-turn iterative flow (Build → Local Preview Stakeholder Iteration → Publish).
3. **Time Budget, Project Placement & Access Topology**:
   - Adapt strictly to the admin's requested audience, focus topics, duration, and custom scenarios (do not force unnecessary tracks or boilerplate modules if the admin asks for a focused workshop).
   - Collect `orgName`, `portalTitle`, `branchPrefix`, `artifactNamespace`, plus:
     - **Project Placement**: Dedicated lab project vs. registering in an **existing LookML project** (`looker.existingProject: true`, custom `looker.applicationName` + collision-free `extensions/<appName>.bundle.js`, merged safely into `manifest.lkml`).
     - **RBAC Topology**: `greenfield_cohorts` (net-new Groups/Roles/Model Set) vs. `additive_existing_groups` (append lab model(s) to existing Model Sets or attach additive lab Role to existing IdP/customer groups without modifying `landing_page`) vs. `model_only` (manual/IaC handoff).
     - **Optional Admin Console**: Only include if explicitly requested (supports net-new `<project>_admin` OR an existing verified admin-only CoE project).

## Composable Module Recipes (`recipes/`)

Inspect and adapt proven JSON starter blocks from `skills/lab-curriculum-architect/recipes/`:
- `01-dashboard-and-agent.json` — Curated Board, cascading Linked Filters, Parameter, Dashboard Agent (`"Chat with this dashboard"`), Downloads, Private Alert/Schedule.
- `02-filtered-board-pin.json` — Personal Board + named section + `"Include custom filter values"` pin.
- `03-explore-next-insight-assistant.json` — Insight Assistant → Insert → Pivot → Table Calc → Column Hiding → Style & Visualization Assistant → Saved Look.
- `04-scratch-dashboard.json` — Purpose-built dashboard from scratch in Personal Folder (`>= 2` vis tiles + Filter or Text/Note).
- `05-conversational-analytics-agent.json` — Behavioral System Instructions + Explore Verified Query + `+ New conversation` audit.
- `06-lookml-perf-aggregate-awareness.json` — Morning-to-Afternoon dovetail + Datagroup + `conditionally_filter` + compact `aggregate_table` + dry-run cost-savings inspection.
- `07-lookml-cross-view-semantics.json` — Filtered Net Revenue/Margin + `unless`-pinned NDT cohort + `synonyms` + SLA tiers.
- `08-governed-data-apps-3turn.json` — Self-service API3 key + 3-turn iterative Data App build/refine/publish.

## Pedagogical Standards

- Open every track with goals/context and a Concept Diagram (`kind: "diagram"`). For multi-step onboarding tracks, use `stepKind: "reading"` steps (`video_cards`, `glossary`, `official_source`, and a 1-question `quiz` comprehension check) linked via `refresherTaskId` to hands-on lab steps, and optionally set `branding.defaultLayoutMode: "stepped"`.
- **Target ~30–35 mins for 100/100 Core completion** inside a 45-min live slot, starting with an **early-win Task 1 achievable in <5 mins** (for Developer tracks: turn Development mode ON, click **Create Developer Copy**, and confirm `0` LookML errors).
- **Interactive Fill-in-the-Blank LookML (`fill_code`) & Checkpoint Micro-Hints**: Prefer `kind: "fill_code"` with `{{blank:id}}` placeholders for scaffolded LookML coding exercises and add `showMeWhere` hints on tricky checkpoint checks.
- **Temporal Verification on Live Instances**: Set `requireAfterStepOpened: true` on Mode A `scratch_dashboard`, `personal_look`, `dashboard_activity`, and `ca_agent` checks when learners may already have older personal content.
- **Decouple harder/longer challenges** from the 100/100 score using `tier: "stretch"` and `points: 0` on `LabTaskSpec` so fast finishers earn verified Bonus Badges without blocking newcomers from completing 100/100.
- **Cloud Skills Boost Step Pattern**: Keep `steps.items[]` atomic (1 action per numbered bullet), highlight UI controls with `**bold**` and identifiers with `` `code` ``, use `substeps` or `fields` for multi-field dialogs, and include `expectedOutcome` right before *Check My Progress*.
- **Single-Location Code Snippets**: Always keep code meant for two separate files or two separate locations inside a file in **separate Copy Cards** (1 Copy Card = 1 paste target).
- **Exact IDE Git Flow**: Always include clicking **Create Developer Copy** on first Dev Mode entry, and never reference nonexistent `View branches` (stay on auto-created `dev-*` personal branch for 45-min Web IDE labs, or use **Git Actions** > **Git branch dropdown** > **New Branch**).
- Pair every Guided Walkthrough with an Independent Challenge (`variant: "hands_on"` on consumer tracks; `variant: "code"` on developer tracks with zero leaked LookML solution blocks).
- Score each lab independently on a 100-point core scale.
- Spell out Looker acronyms on first use (e.g., *Native Derived Table (NDT)*) and describe Explores as *"predefined join patterns, dynamically joining only the tables each query needs"*.
- Present a concise wireframe table (modules, core vs. stretch tiers, durations, point allocations, check primitives, required Looker entitlements, and whether the optional Admin Instructor Console is requested) for approval before generating `lab-spec.json`.
