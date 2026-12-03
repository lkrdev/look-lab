# Changelog

All notable changes to **LookLab** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and Semantic Versioning.

## [1.0.0] - 2026-12-03

### Added
- **LookLab Agent Plugin & Skill Bundle**: 8 progressive-disclosure skills, 8 composable curriculum recipes, `AGENT.md` 6-phase orchestrator, and `rules/lab-authoring-rules.md` packaged for 7 AI coding harnesses (`native`/Antigravity, `claude-code`, `gemini-cli`, `codex`, `cursor`, `copilot`, `windsurf`).
- **Role-Aware Extension Engine (`templates/lab-companion-core/`)**: Generalized React 18 + TypeScript + `esbuild` Looker Extension driven declaratively by `lab-spec.json`, with `canDevelop`/`canSeeLookml` role-gating, Trainer Consumer Preview toggle, inline Concept Diagrams (built-in presets + declarative `flow_diagram`), `hands_on` vs. `code` Challenge Cards, inline action links, high-water mark `CheckpointCard` retention, and wide-screen responsive layout.
- **14 Composable Declarative Verifier Primitives + `customVerifiers.ts` Escape Hatch**: Zero-`eval` JSON assertion engine covering Dev Branch, LookML Validate, LookML Data Tests, Explore Fields, Explore Guardrails (`conditionally_filter`/`always_filter`), SQL Pattern / Aggregate Awareness, Live Query Invariants, User-Owned Dashboard Alerts/Schedules, Personal Board Custom-Filtered Pins (`/boards/search`), Scratch Dashboards, Personal Looks, Conversational Analytics Agents, Self-Service API3 Keys, and Published Data Apps.
- **Single Unified Looker API 4.0 Auth (`scripts/lib/looker-client.mjs`)**: Primary `looker-cli` OAuth PKCE (`com.looker.cli`, zero Day-0 Admin setup), optional pure-Node OAuth PKCE (`lkr-auth` pattern, server-proxied with zero CORS), and API3 key fallback.
- **Local Lab Preview Server & Gallery (`preview-server/`)**: Live local preview on `127.0.0.1:8780` with `LocalLookerBridge` BFF proxy (`/api/looker-proxy`), Floating Preview Dock (Laptop/Desktop/Ultrawide/Mobile presets, Consumer/Developer role simulator, Live vs. Mock checkpoint mode, API Request Inspector), and idempotent daemon start/stop scripts.
- **4-Stage Progressive QA Verifier (`scripts/verify-lab.mjs`)**: Schema/compile check, static pedagogy/route/entitlement/security audit, live Looker API grounding & starter dashboard tile error check, and optional headless browser inspection.
- **Least-Privilege Manifest Sync & 2-Cohort Provisioning (`scripts/sync-manifest.mjs`, `scripts/provision-looker.mjs`)**: Auto-generates minimal `core_api_methods` + `new_window_external_urls`, plus idempotent `plan`/`apply`/`deploy`/`api-keys`/`runbook` ops supporting separate Consumer and Developer roles (strictly excluding `admin_agents` and `deploy`).
- **Reference Dogfooding Examples**: Full declarative 3-lab, 10-checkpoint e-commerce enablement workshop (`examples/ecommerce-workshop/`) with 0 lines of custom verifier code, plus a Mode A Consumer-only onboarding example (`examples/coe-analyst-onboarding/`).
