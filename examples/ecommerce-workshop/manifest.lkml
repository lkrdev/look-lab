project_name: "ecommerce_lab"

application: lab_companion {
  label: "TheLook Retail Enablement Lab Portal"
  file: "extensions/lab_companion.bundle.js"
  mount_points: {
    standalone: yes
  }
  entitlements: {
    local_storage: yes
    navigation: yes
    new_window: yes
    new_window_external_urls: [
      "https://antigravity.google",
      "https://github.com"
    ]
    use_clipboard: yes
    use_form_submit: yes
    raw_api_request: yes
    core_api_methods: [
      "all_conversation_messages",
      "artifact",
      "board",
      "dashboard",
      "folder_dashboards",
      "folder_looks",
      "git_branch",
      "look",
      "lookml_model_explore",
      "me",
      "run_inline_query",
      "search_agents",
      "search_alerts",
      "search_boards",
      "search_conversations",
      "search_scheduled_plans",
      "session",
      "update_artifacts",
      "update_session",
      "user_credentials_api3",
      "validate_project"
    ]
  }
}
