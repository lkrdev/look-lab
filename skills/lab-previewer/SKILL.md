---
name: lab-previewer
description: Launches, inspects, and manages the LookLab Local Preview Server (127.0.0.1:8780) with Lab Gallery, Floating Preview Dock (Laptop/Ultrawide viewports, Developer vs. Consumer role simulator, Live vs. Mock checkpoint execution, API Request Inspector), and server-side Looker API 4.0 proxying with zero CORS configuration.
---

# Lab Previewer

Preview, iterate, and verify any LookLab extension locally in the browser **before** pushing or deploying to Looker.

## 1. Start the Local Preview Server (Detached Daemon)

```bash
node preview-server/start-preview.mjs labs/<lab-name>/lab-spec.json
```

- Idempotent: reuses an already-running preview server for this workspace, or reclaims a stale port cleanly.
- Binds strictly to `127.0.0.1:8780` (never `0.0.0.0`). On remote/Cloudtop hosts, forward via:
  ```bash
  ssh -L 8780:127.0.0.1:8780 <remote-host>
  ```
- Serves:
  - **Lab Gallery**: `http://127.0.0.1:8780/` (lists all `labs/*` and `examples/*`)
  - **Direct Lab Preview**: `http://127.0.0.1:8780/?lab=labs/<lab-name>/lab-spec.json`
  - **Optional Admin Console Preview**: `http://127.0.0.1:8780/?admin=labs/<lab-name>/lab-spec.json` (sample cohort roster, funnel & score preview — only provision to Looker if explicitly requested)

## 2. How Local Preview Works Without Looker CORS

- Inside Looker, `initLookerBridge()` connects via `connectExtensionHost()`.
- Inside Local Preview (`window.__LAB_STUDIO_PREVIEW__ === true`), `initLookerBridge()` automatically switches to `createLocalPreviewBridge()`, routing every `rawRequest()` call to `POST /api/looker-proxy` on `127.0.0.1:8780`.
- `preview-server/serve.mjs` injects the authenticated Looker Bearer token server-side from `LookerClient` (`looker-cli` OAuth PKCE, Node PKCE, or API3) — **zero Looker CORS allowlist changes and zero tokens in browser JS**.
- Relative Looker links (`/dashboards/201`, `/explore/...`) automatically open against `https://<looker_host>/...` in a new tab.

## 3. Floating Preview Dock Controls

Verify every lab across all four dock controls before publishing:
1. **Viewport Presets**: `Laptop (1280px)`, `Desktop (1600px)`, `Ultrawide (100%)`, `Mobile (420px)` — confirm responsive spacing with zero horizontal overflow.
2. **Role Simulator**: Switch `Developer` vs. `Consumer` — confirm Data Modelers, Dev Mode pills, and Git branch cards completely disappear in Consumer view, while `consumerTitle`/`consumerSubtitle` overrides appear cleanly.
3. **Checkpoint Mode**:
   - **Live API**: Runs real `Check My Progress` calls against your authenticated Looker instance.
   - **Mock Simulator**: Toggle `All Pass` / `All Fail` / `Recheck Warning` to inspect every `CheckpointCard` visual state (including amber retained-points warning) without mutating Looker.
4. **API Request Inspector**: Open the dock drawer to inspect exact Looker 4.0 endpoints, HTTP status codes, and latency fired by every checkpoint.

## 4. Stop the Preview Server

```bash
node preview-server/stop-preview.mjs
```
