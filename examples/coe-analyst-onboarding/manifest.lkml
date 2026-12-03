project_name: "acme_finance_analytics"

application: finance_onboarding_lab {
  label: "Acme Finance Looker Onboarding"
  file: "extensions/lab_companion.bundle.js"
  mount_points: {
    standalone: yes
  }
  entitlements: {
    local_storage: yes
    navigation: yes
    new_window: yes

    use_clipboard: yes
    use_form_submit: yes
    raw_api_request: yes
    core_api_methods: [
      "artifact",
      "board",
      "folder_looks",
      "look",
      "lookml_model_explore",
      "me",
      "search_alerts",
      "search_boards",
      "search_scheduled_plans",
      "session",
      "update_artifacts"
    ]
  }
}
