---
name: lab-verifier-authoring
description: Authors declarative live Looker 4.0 API checkpoints using LookLab's 14 composable verifier primitives (zero eval/new Function) and optional typed customVerifiers.ts handlers with mock unit tests.
---

# Lab Verifier Authoring

Author deterministic, dataset-refresh-proof checkpoints inside `lab-spec.json#labs[].tasks[].checkpoint`.

## Workspace Safety Rule

Set `"workspace": "dev"` on any Developer task checkpoint. The engine automatically snapshots the learner's current API workspace before running checks and restores it inside `try { ... } finally { ... }`. Never leave a learner's API session stuck in `dev` after a check finishes.

*(Note: `dev_mode` inspects the learner's actual browser/API session workspace **before** switching to `workspace: "dev"`, so pairing `dev_mode` + `dev_branch` accurately verifies Development Mode is toggled ON.)*

## The 16 Declarative Primitives

All primitives support optional `previewLabel`, `showMeWhere`, and `showMeHref` micro-hint fields for pre-rendered checkpoint criteria.

| Primitive (`type`) | Purpose | Key Options |
| :--- | :--- | :--- |
| `dev_mode` | Verify learner session is actively in Looker Development Mode (`workspace_id === 'dev'`) | `id`, `label`, `failDetail`, `stopOnFail` |
| `knowledge_check` | Verify learner passed an interactive `kind: "quiz"` block in the same task/lab | `quizId`, `minScorePct` (default `80`), `failDetail` |
| `dev_branch` | Verify personal Dev branch (not `master`/`main`/`solution`) | `projectId`, `disallowBranches`, `expectedPrefix` |
| `lookml_validate` | Run `POST /projects/:id/validate` and require 0 errors | `projectId`, `failOnWarnings` |
| `lookml_data_tests` | Run LookML `test:` blocks via `run_lookml_test` | `projectId`, `testNames` |
| `explore_fields` | Verify dimensions/measures exist with type, description, synonyms, tags | `model`, `explore`, `fields[]` |
| `explore_guardrails` | Verify `conditionally_filter` or `always_filter` (checks `cf.name ?? cf.field`) | `model`, `explore`, `guardrailType`, `fieldContains` |
| `sql_pattern_check` | Compile SQL via `POST /queries/run/sql` and assert Aggregate Awareness / Join Pruning | `query` (include `unless` override filters), `fromTableRegex`, `mustMatch`, `mustNotMatch`, `diagnosticCommentPrefix` |
| `query_invariant` | Run live query (`POST /queries/run/json`) and assert algebraic invariants | `query`, `assertions[]` (`gt`, `lt`, `gte`, `lte`, `eq`, `approx_eq`, `between`, `is_null`, `sum_equals_field`, `ratio_equals`, `row_count_gte`, `bucket_bounds`, `diff_gt_field`) |
| `dashboard_activity` | Verify personal Tile Alert or Scheduled Delivery owned by current `learner.userId` | `requireMode` (`any`/`all`), `sources` (`alerts`/`schedules`), `enforceOwnerMatch: true`, `requireAfterStepOpened` |
| `personal_board_pin` | Verify personal Board (`GET /boards/search?creator_id=`) with custom-filtered dashboard pin | `excludeBoardIds`, `targetDashboardIds`, `targetLookmlDashboardIds`, `requireCustomFilterUrl` |
| `scratch_dashboard` | Verify user-built Personal Folder dashboard (`>= N` vis tiles + filter/text/note), excluding `db::` Data Apps and starter copies | `excludeLookmlLinkIds`, `excludeInlineExtensions`, `minVisTiles`, `requireFilterOrTextOrNote`, `requiredVisTypes`, `requireAfterStepOpened` |
| `personal_look` | Verify saved Look in Personal Folder matching `model`/`explore` + pivots/dynamic fields | `model`, `explore`, `minPivots`, `requireDynamicFields`, `requiredFields`, `minFilters`, `requireAfterStepOpened` |
| `ca_agent` | Verify learner-owned Conversational Analytics Agent, instructions, Verified Query, and chat messages | `model`, `explore`, `excludeAgentIds`, `minInstructionsLength`, `minGoldenQueries`, `minGoldenQueryFields`, `minConversationMessages`, `requireAfterStepOpened` |
| `api3_creds` | Verify active self-service API3 key at `/users/:id/credentials_api3` | `minActiveKeys` |
| `published_data_app` | Verify inline Data App extension (`db::`) published to Personal Folder | `extensionPrefix` |

## Query Invariant DSL (Zero `eval()`)

Never write raw JavaScript expressions in JSON. Compose safe algebraic assertions:
- **Zero-on-excluded-status**: Filter `status: "Cancelled,Returned"`, assert `approx_eq` to `0` (`tolerance: 0.01`) on `net_revenue` and `net_gross_margin`, plus `gt: 0` on `total_sale_price`.
- **Cohort reconciliation**: Assert `sum_equals_field` (`leftFields: ["first_purchase_count", "repeat_purchase_count"]`, `targetField: "order_count"`) and `ratio_equals` (`numeratorField: "repeat_purchase_count"`, `denominatorField: "order_count"`, `targetField: "repeat_order_rate"`, `tolerance: 0.0005`).
- **SLA / Tier bounds**: Assert `bucket_bounds` mapping each expected tier label to `mode: "lt" | "range" | "gt" | "null"` with `min`/`max` bounds.

## Custom Escape Hatch (`customVerifiers.ts`)

Only when none of the 14 primitives fit (~10% of cases):
1. Add `{ "type": "custom", "handler": "myCheck", "params": { ... } }` in `lab-spec.json`.
2. Declare any extra Looker API methods in `lab-spec.json#looker.extraEntitlements`.
3. Export `CUSTOM_VERIFIERS` in `labs/<lab-name>/customVerifiers.ts` and add a matching Vitest unit test.
