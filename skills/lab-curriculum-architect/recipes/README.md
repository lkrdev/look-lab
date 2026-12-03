# LookLab Curriculum Recipes

Composable JSON task templates for `lab-spec.json#labs[].tasks[]`. Replace placeholder tokens (`<MODEL>`, `<EXPLORE>`, `<DASHBOARD_ID>`, `<BOARD_ID>`, `<PROJECT_ID>`) with live values discovered via `lab-model-discovery`.

| Recipe | Track | Points (suggested) | Verifier Primitives |
| :--- | :--- | --: | :--- |
| `01-dashboard-and-agent.json` | Consumer | 20 | `dashboard_activity` |
| `02-filtered-board-pin.json` | Consumer | 20 | `personal_board_pin` |
| `03-explore-next-insight-assistant.json` | Consumer | 20 | `personal_look` |
| `04-scratch-dashboard.json` | Consumer | 20 | `scratch_dashboard` |
| `05-conversational-analytics-agent.json` | Consumer | 20 | `ca_agent` |
| `06-lookml-perf-aggregate-awareness.json` | Developer | 35 | `dev_branch`, `lookml_validate`, `explore_guardrails`, `sql_pattern_check` |
| `07-lookml-cross-view-semantics.json` | Developer | 35–65 | `explore_fields`, `lookml_validate`, `query_invariant` |
| `08-governed-data-apps-3turn.json` | Challenge (All) | 40 + 60 | `api3_creds`, `published_data_app` |
