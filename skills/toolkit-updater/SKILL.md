---
name: toolkit-updater
description: Checks for LookLab engine and plugin updates, narrates human-facing CHANGELOG highlights, creates rollback snapshots before modifying files, and upgrades individual customer lab-spec.json files cleanly on edit without touching published Looker extensions.
---

# Toolkit Updater

Safely check for and apply LookLab runtime upgrades while keeping customer `labs/<name>/` directories completely protected.

## Universal Safety Invariants

1. **Snapshot Before Mutating**: Always copy `templates/lab-companion-core/`, `scripts/`, `preview-server/`, and `skills/` into `backups/toolkit-v<old>-<timestamp>/` before replacing runtime files.
2. **Never Relocate or Overwrite `labs/`**: Customer labs under `labs/<name>/` remain untouched during toolkit upgrades.
3. **Human Confirmation Required**: Report available version and human-facing `CHANGELOG.md` highlights first; never run an upgrade in the same turn without explicit user confirmation.
4. **Published Looker Extensions Stay Frozen**: Upgrading LookLab locally never changes already-deployed `lab_companion.bundle.js` bundles inside Looker until an author explicitly rebuilds and redeploys a lab.

## Upgrading a Lab on Edit

When editing `labs/<name>/lab-spec.json` whose `toolkitVersion` is older than `VERSION`:
1. Copy `labs/<name>/lab-spec.json` to `backups/labs/<name>-v<old>-<timestamp>/lab-spec.json`.
2. Review breaking schema entries in `CHANGELOG.md` between `(toolkitVersion, VERSION]` and apply migrations in a single pass.
3. Update `toolkitVersion` to match `VERSION`, re-run `node scripts/sync-manifest.mjs` and `node scripts/verify-lab.mjs`, and inspect the upgraded lab in the Local Preview Server before redeploying.
