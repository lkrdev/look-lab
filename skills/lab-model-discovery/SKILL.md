---
name: lab-model-discovery
description: Discovers live Looker models, explores, fields, dashboards, Looks, and boards through Looker API 4.0 (via looker-cli or LookerClient), audits starter dashboards for zero tile errors, and grounds all lab metrics and cascading filter demos against real warehouse data.
---

# Lab Model Discovery & Live Asset Audit

Never invent Looker model names, explore names, field names, dashboard IDs, or metric figures from memory. Ground every single identifier against the live Looker instance via Looker API 4.0.

## 1. Pre-Flight Auth & Privilege Check

```bash
node scripts/bootstrap.mjs --check
```

Confirm the active Looker host, authenticated user, and whether the account holds Looker Admin or Developer permissions.

## 2. Live Semantic & Content Discovery (`looker-cli`)

Use the workspace's configured profile (`--profile <name>`):

```bash
# Models & Explores
looker-cli api lookml_model all_lookml_models --profile <name>
looker-cli api lookml_model lookml_model_explore <model> <explore> --profile <name>

# Dashboards, Looks & Curated Boards (NEVER call GET /boards on multi-tenant instances)
looker-cli api dashboard search_dashboards --title "<keyword>" --profile <name>
looker-cli api dashboard dashboard <dashboard_id> --profile <name>
looker-cli api board search_boards --title "<keyword>" --profile <name>
```

Inspect:
- Exact dimension/measure names (`view.field`), types, existing `description`, `synonyms`, `conditionally_filter`, and `always_filter`.
- Curated Board items — verify the board curates **multiple asset types** (e.g., Dashboard + Look + Explore link + Reference Agent), not just one dashboard.

## 3. Mandatory Starter Dashboard Tile Audit

Before referencing any starter dashboard in `lab-spec.json`, run every query element on that dashboard (or run `node scripts/verify-lab.mjs <spec> --stage 3`) and confirm **0 fatal errors** across all tiles.
- Watch specifically for parameter filter escaping errors, broken field references, or stale LookML link IDs.

## 4. Cascading Linked Filter & Baseline Metric Grounding

Run live inline queries (`POST /api/4.0/queries/run/json`) to verify:
1. **Cascading Linked Filters**: Confirm that picking a parent filter value (e.g., `Country = Australia`) visibly narrows child filter choices (e.g., `State`)—avoid picking low-contrast filters where the narrowing is barely noticeable.
2. **Baseline Numbers & Invariants**: Capture live baseline metrics (e.g., gross vs. cancelled/returned share, top categories, SLA tier counts) and confirm every query passes an `unless` override filter if a `conditionally_filter` exists or will be added in a Developer lab.
3. **Compiled SQL Verification**: Run `POST /api/4.0/queries/run/sql` to verify join pruning and Aggregate Awareness table hits.
