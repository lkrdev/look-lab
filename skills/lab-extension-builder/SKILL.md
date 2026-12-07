---
name: lab-extension-builder
description: Generates and validates declarative lab-spec.json files under labs/<name>/, syncs least-privilege manifest.lkml entitlements and external URL origins, compiles single-file classic IIFE Looker Extension bundles via esbuild, and runs the 4-stage verify-lab.mjs QA gate.
---

# Lab Extension Builder

Build self-contained, single-file Looker Extension bundles (`extensions/lab_companion.bundle.js`) driven declaratively by `labs/<lab-name>/lab-spec.json`.

## Workspace Layout

Every customer lab lives in its own isolated folder under `labs/<lab-name>/`:

```text
labs/<lab-name>/
├── lab-spec.json               # Declarative branding, role tracks, content blocks & checkpoints
├── customVerifiers.ts          # Optional (~10% escape hatch; omit when 14 primitives suffice)
├── provision-manifest.json     # Cohort RBAC, landing_page & optional Reference Agent spec
├── manifest.lkml               # Auto-generated least-privilege Looker Extension manifest
└── dist/
    └── lab_companion.bundle.js # Minified classic IIFE compiled by esbuild
```

Never modify `templates/lab-companion-core/` for a single customer lab.

## Build & Sync Commands

1. **Sync Least-Privilege `manifest.lkml`** (auto-computes exact `core_api_methods` from active verifier primitives AND exact `new_window_external_urls` from all `external: true` links):
   ```bash
   # Dedicated project (writes a complete manifest.lkml)
   node scripts/sync-manifest.mjs \
     --spec labs/<lab-name>/lab-spec.json \
     --out labs/<lab-name>/manifest.lkml

   # Existing LookML project (non-destructively upserts ONLY the application: <appName> block)
   node scripts/sync-manifest.mjs \
     --spec labs/<lab-name>/lab-spec.json \
     --merge path/to/existing/manifest.lkml \
     --out path/to/existing/manifest.lkml

   # Or emit only the application: block snippet for manual PR merge
   node scripts/sync-manifest.mjs --spec labs/<lab-name>/lab-spec.json --snippet
   ```
   When `looker.applicationName` is customized (e.g. `claims_onboarding_lab`), `sync-manifest.mjs` automatically uses a collision-free bundle path `extensions/<applicationName>.bundle.js` (or explicit `looker.bundleFile`).

2. **Compile Single-File Classic IIFE Bundle** (base64-encodes checkpoint specs at build time):
   ```bash
   LAB_SPEC="$(pwd)/labs/<lab-name>/lab-spec.json" \
   LAB_BUNDLE_OUT="$(pwd)/labs/<lab-name>/dist/lab_companion.bundle.js" \
   npm --prefix templates/lab-companion-core run build
   ```
   *(If registering into an existing project with a custom `applicationName`, match `LAB_BUNDLE_OUT` to `extensions/<applicationName>.bundle.js`.)*
   Optional: pass `LAB_CUSTOM_VERIFIERS="$(pwd)/labs/<lab-name>/customVerifiers.ts"` if the lab registers custom verifiers.

3. **Run 4-Stage Progressive QA (`verify-lab.mjs`)**:
   ```bash
   node scripts/verify-lab.mjs labs/<lab-name>/lab-spec.json
   ```
   - Pass `--no-browser` when running in headless CI without Chromium, or `--json` for structured agent self-healing.
   - Fix every reported error across Stages 1–4 until exit code is `0`.

## Inline Links, Cloud Skills Boost Steps & Copy Checklist

- Place action links inline on `steps.items[].links`, `callout.links`, or `challenge.links` (avoid top-of-lab `links` farms on Developer and Bonus tracks).
- Use `**bold**` for UI buttons/menu labels and balanced single-backtick `` `inline code` `` chips for LookML/file identifiers (rendered safely by `RichText.tsx`). Never include triple-backtick code fences (` ``` `) or unbalanced backticks inside prose, step details, or callouts.
- Keep `steps.items[]` crisp and atomic (`1, 2, 3`), using `substeps`, `fields`, and `expectedOutcome` instead of multi-click paragraphs.
- Use `fill_code` (`{{blank:id}}` placeholders + `blanks[]`), `quiz` (`questions[]` with `options`, `correctIndex`, `hint`, `explanation`, `sourceUrl`), `video_cards`, `glossary`, `official_source`, `refresherTaskId`, and optional `branding.defaultLayoutMode: "stepped"` (or per-lab `layoutMode`) to match focused step-by-step onboarding flows.
- Add `showMeWhere` (and optional `showMeHref`) on checkpoint checks so learners can inspect pre-rendered checkpoint criteria and expand `"Show me where"` micro-hints before or after checking.
- **1 Copy Card = 1 Paste Location**: Never combine LookML meant for two separate files or two separate locations in the same file inside a single `kind: "code"` or `kind: "fill_code"` block.
- Keep Core tasks (`tier !== "stretch"`) summing to `100` pts per lab, and set `tier: "stretch", points: 0` on optional decoupled Stretch Challenges.
- Never start `steps.items[].lead` with `"1. "` or `"Step 1"` (the UI renders circular numbered step badges automatically).
- Keep `lab-spec.json` human-readable in Git; `scripts/build.mjs` handles base64 encoding into the compiled bundle automatically.
