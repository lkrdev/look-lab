# LookLab Authoring, Pedagogy, API & Security Rules

Every lab built with LookLab MUST obey these non-negotiable rules (mechanically enforced by `scripts/verify-lab.mjs` and `templates/lab-companion-core` Vitest tests).

---

## 1. Role-Gating & Pedagogy
- **Role-Based Visibility**: Non-developer learners (`canDevelop: false`) must never see LookML labs (`requiresDeveloper: true`), Development Mode pills, Git branch instructions, or developer-only orientation sections. Always include the Trainer Consumer Preview toggle (`rolePreview`) so instructors can audit the business-user UI.
- **Educational-First Scaffolding**: Open every track with business goals, Looker content context, and inline Concept Diagrams (`kind: 'diagram'`). When pairing Consumer and Developer tracks, open the Developer track with an explicit Morning-to-Afternoon dovetail explaining how LookML solves friction observed in the Consumer track.
- **Plain Language & Exact Looker Terminology**:
  - Spell out Looker acronyms on first use (e.g., *Native Derived Table (NDT)*, *Persistent Derived Table (PDT)*, *Conversational Analytics (CA)*).
  - Never describe Explores as *"pre-joined tables"*—say *"predefined join patterns, dynamically joining only the tables each query needs"*.
  - Omit legacy built-in LookML Assistant; for AI-assisted LookML development, focus on one cohesive primary track (`Antigravity (agy) + looker-cli + looker-skills`) with OAuth PKCE primary + API3 fallback, user-specific branch checkout, agent-driven LookML validation, and an optional local cleanup step.
  - Omit *"Qwiklabs-style"* branding in all learner-facing copy and code.
- **Guided Walkthrough → Independent Challenge & Early-Win Pacing**:
  - Target **30–35 minutes** for Core (`100/100`) completion inside a 45-minute live workshop slot, with an **early-win Task 1 checkpoint achievable in under 5 minutes** (e.g., entering Dev Mode, clicking **Create Developer Copy**, and confirming `0` LookML errors before coding).
  - Decouple harder/longer challenges from the `100/100` core score using `tier: "stretch"` and `points: 0` on `LabTaskSpec` — Stretch Challenges render in their own **Optional Stretch Challenges (Bonus Badges)** section with full live verification so fast finishers stay engaged without blocking newcomers from completing 100/100.
  - Consumer tracks MUST set `variant: "hands_on"` on Challenge cards (*Hands-On Exercise*, *Workspace:*, static *Key Controls & Fields* chips).
  - Developer tracks set `variant: "code"` (*Hands-On Coding Task*, *Target File:*, copyable LookML identifiers) and NEVER embed literal LookML answer blocks inside student-facing Challenge cards.
  - Each lab scores independently on its own 100-point core scale (no aggregate cross-lab score).
  - Prefer **Personal Board custom-filtered pins** (`"Include custom filter values"`) and **building a dashboard from scratch** over copying existing dashboards (prevents content bloat).
  - Structure Governed Data Apps labs as a **3-turn iterative flow**: (1) Build & verify, (2) Local preview review + single stakeholder iteration turn, (3) Publish to Personal Folder.
- **Cloud Skills Boost Step Structure & Single-Location Code Snippets**:
  - Structure `steps.items[]` as crisp, atomic `1, 2, 3` actions (1 UI click or 1 logical step per numbered item, 1–2 short lines). Use `**bold**` for UI buttons/menu paths, balanced single-backtick `` `code` `` chips for identifiers/files, `substeps` or `fields` for multi-field dialogs, and `expectedOutcome` right before *Check My Progress*.
  - **1 Copy Card = 1 Paste Location in 1 File**: NEVER combine code meant for two separate files or two separate locations in the same file (e.g., top-level `datagroup:` + inside `explore:`) into one copyable `code` block. Split into dedicated copy cards (`Snippet 1A`, `Snippet 1B`) with explicit paste locations in each title (enforced by `verify-lab.mjs`).
  - **Interactive Micro-Learning Blocks & Hints**: Use `fill_code` (`{{blank:id}}` placeholders) for guided LookML coding exercises without spoiling the full solution, `quiz` blocks (`One question to pass` comprehension gates or multi-question quizzes with explanations + HTTPS `sourceUrl` citations), `video_cards`, `glossary` (`KEY TERMS`), `official_source`, `refresherTaskId`, and `defaultLayoutMode: "stepped"` for focused step-by-step tracks. Attach `showMeWhere` micro-hints on checkpoints where learners commonly get stuck.

## 2. Link, Route & Copy Hygiene
- **Inline Links Over Link Farms**: Attach action links inline on `steps.items[]`, `callout`, and `challenge` blocks in Developer and Bonus labs rather than dumping a top-of-lab link farm.
- **Valid Looker Routes Only**: Never emit `/boards` (invalid route; use `/boards/<id>` or left-nav `+ Create -> Board`) or `/conversations/agents` (use `/agents`).
- **Exact Looker IDE Git Flow**: Always include clicking **Create Developer Copy** on first Development Mode entry. Never write the nonexistent `View branches` menu label — instruct learners either to work directly on their auto-created `dev-*` personal branch (recommended for 45-min Web IDE workshops) or open **Git Actions** > click the **Git branch dropdown** next to the current branch name > select **New Branch** > choose `master`/`main` under **Create From**.
- **External URL Entitlement Parity**: Every `external: true` link origin MUST be declared in `manifest.lkml` `new_window_external_urls` (auto-synced by `scripts/sync-manifest.mjs`).
- **Clean Formatting**: No duplicate numbered prefixes (`1. `, `Step 1`) in `steps.items[].lead`; no triple-backtick code fences (` ``` `) or unbalanced backticks in prose/steps/callouts; no un-interpolated `{{...}}` tokens.

## 3. Multi-Tenant Safety, Additive Access & Looker API Invariants
- **NEVER Grant `admin_agents` or `deploy` to Learner Roles**: `admin_agents` bypasses `content_metadata_access` on multi-tenant instances and exposes every instance-wide agent; omitting `deploy` keeps learners isolated in personal dev branches.
- **Additive Access & Existing-Project Hygiene**:
  - When targeting existing customer Looker Groups or Model Sets (`provisioningMode: "additive_existing_groups"` or `"model_only"`), **never overwrite or hijack existing `landing_page` user attributes** unless explicitly requested (`setLandingPage: false` default) and never remove existing models from a customer Model Set.
  - When registering a lab or admin extension in an **existing LookML project**, NEVER overwrite `manifest.lkml` from scratch—use `scripts/sync-manifest.mjs --merge` (or `--snippet`) to upsert only the target `application: <appName>` block, use a unique `applicationName` + collision-free bundle filename (`extensions/<appName>.bundle.js`), and set `existingProject: true` so deploy preserves existing Git settings.
- **No `solution` Branch in Remote Git or Looker**: Keep answer keys outside the student LookML repo so learners cannot switch to `solution` in the Looker IDE Git dropdown.
- **No API-Only "Switch to Dev" Button**: Extension `PATCH /session` does not switch the user's browser UI session. Instruct learners to toggle Looker's real **Main menu (`☰`) -> Development mode ON** and explicitly choose `master` (or production branch) in Looker IDE's blank **Create From** dropdown.
- **Restore Workspace in `try / finally`**: Any verifier or benchmark query that temporarily switches the API session to `dev` MUST snapshot and restore the previous `workspace_id` inside `finally`.
- **Strict Per-User Ownership & Safe Endpoints**:
  - Filter `/alerts/search` by `String(a.owner_id) === String(learner.userId)` and `/scheduled_plans/search` by `user_id`.
  - **NEVER call `GET /boards`** (HTTP 500 on multi-tenant instances); always use `GET /boards/search?creator_id={userId}&fields=id,title,user_id,deleted_at,board_sections`.
  - Read `cf.name ?? cf.field` on Explore `conditionally_filter` entries.
  - Exclude inline Data Apps (`db::`) and unmodified starter copies (`lookml_link_id`) in scratch dashboard checks.
- **LookML `conditionally_filter`, NDT & Aggregate Awareness Traps**:
  - Pin NDTs (`explore_source:`) and verifier/benchmark queries with an `unless` field filter (e.g. `order_items.order_id: "NOT NULL"`) so learner `conditionally_filter` rules do not truncate lifetime cohorts or inject time filters that bypass non-time-grained `aggregate_table` rollups.
  - Keep training `aggregate_table` exercises compact (~100–500 rows) and timezone-safe (low-cardinality categorical dimensions or unquoted `timezone: query_timezone`), using `type: count` on primary keys for re-aggregatable ratios.
  - When teaching Explore **Get LookML** for aggregate tables, instruct learners to clear the default date filter to *any time* first and note that the `+explore` refinement wrapper can be omitted when pasting inside `explore:`.

## 4. Security Invariants
- **Zero Unsafe DOM Sinks or Dynamic Eval**: Never use `dangerouslySetInnerHTML`, `.innerHTML`, `.outerHTML`, `document.write`, `eval()`, `new Function()`, or native `alert()` / `confirm()` / `prompt()`.
- **No Browser Token Storage or Wildcard CORS**: Never store Looker tokens in `localStorage`/`sessionStorage`; keep all local preview API proxying server-side on `127.0.0.1` with strict path allowlists, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Cache-Control: no-store`.
- **No Hardcoded Secrets**: Never commit API3 keys, OAuth tokens, or GitHub PATs. Local credential files use `0600` permissions and stay gitignored.
- **Optional Admin Instructor Console Isolation (`<admin_project>::<app_name>`)**:
  - Building and provisioning an Admin Console is **STRICTLY OPTIONAL** — only create or deploy it when the user explicitly requests an instructor/admin roster & score view.
  - Whenever built, it MUST live either in its own **net-new isolated LookML project** (`<project_id>_admin`) OR inside an **existing admin-only LookML project** (`--existing-project`) verified via `auditProjectModelIsolation` to have **zero models in any non-admin Model Set** (never inside the learner's own lab project!). Always preserve existing blocks via `manifest.lkml` upsert, keep the runtime fail-closed Looker Admin check (`me.can.index_details && me.can.view_in_ui`) and masked-by-default emails, and never add `search_artifacts`, `all_groups`, or `all_group_users` entitlements to learner-facing `lab_companion`.
