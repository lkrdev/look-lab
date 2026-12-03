---
name: lab-sandbox-bootstrapper
description: Bootstraps Mode B turnkey Looker training sandboxes with un-augmented baseline LookML models/views, conditionally_filter-safe Native Derived Tables (NDTs), algebraic LookML Data Tests, and starter LookML dashboards while guarding against common e-commerce modeling traps.
---

# Lab Sandbox Bootstrapper (Mode B)

Use when building a turnkey sandbox workshop (e.g., on `bigquery-public-data.thelook_ecommerce` or a synthetic BigQuery dataset) rather than an existing customer Looker model.

## Baseline vs. Solution Discipline

- **Production branch (`master`)**: Un-augmented baseline views/models, starter LookML dashboard(s), algebraic `tests/*.test.lkml`, `manifest.lkml`, and compiled `extensions/lab_companion.bundle.js`.
- **Never push a `solution` branch or commit `ANSWER_KEY.md`** to the student-facing LookML Git repo or Looker project (learners can view remote branches in the Looker IDE Git branch dropdown).

## Mandatory LookML Modeling Guardrails

1. **Pin NDTs (`explore_source:`) Against `conditionally_filter` Truncation**:
   When a Developer lab instructs learners to add `conditionally_filter: { filters: [order_items.created_date: "90 days"] unless: [order_items.order_id, ...] }`, any Native Derived Table querying that Explore will silently truncate to 90 days unless it pins an `unless` field:
   ```lookml
   derived_table: {
     explore_source: order_items {
       filters: {
         field: order_items.order_id
         value: "NOT NULL"
       }
       ...
     }
   }
   ```
2. **Avoid `full_outer` Inventory Joins on `thelook_ecommerce`**:
   Use `type: left_outer` on `join: inventory_items` so unsold inventory rows (`order_items.id IS NULL`) do not inflate `COUNT(*)` or distort `return_rate`.
3. **Order-Grain NDT Timestamp Grouping**:
   Group `order_facts` by `MIN(${created_raw})` (`order_created_at`) and rank by `ORDER BY created_at, order_id` to prevent multi-row `order_id` fan-out when items in the same order carry different timestamps.
4. **Aggregate Awareness Compatibility**:
   - Use `type: count` (not `type: count_distinct`) for filtered counts on a view's primary key so derived ratios (`return_rate`) re-aggregate from compact `aggregate_table` rollups.
   - Keep training aggregate tables ultra-compact (~100–500 rows) and timezone-safe (categorical dimensions or unquoted `timezone: query_timezone`).
5. **Algebraic Invariant LookML Data Tests (`tests/*.test.lkml`)**:
   Assert invariants that never break across daily dataset refreshes (zero net revenue on `Cancelled,Returned`, `first + repeat == total`, `net_gross_margin <= net_revenue`, `0 <= return_rate <= 1`).
6. **Directory Creation When Uploading via `looker-cli`**:
   `looker-cli project file create` does **not** auto-create parent folders. Call `looker-cli project directory create <project> <dir>` first whenever adding files inside a new subdirectory.
