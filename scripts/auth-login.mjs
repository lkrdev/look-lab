#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadWorkspaceConfig, LookerClient } from './lib/looker-client.mjs';
import { normalizeHttpsBaseUrl, runInteractivePkceLogin } from './lib/oauth-pkce.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) out.url = argv[++i];
    else if (a === '--client-id' && argv[i + 1]) out.clientId = argv[++i];
    else if (a === '--redirect-uri' && argv[i + 1]) out.redirectUri = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const existing = loadWorkspaceConfig(repoRoot) || {};
const baseUrl = normalizeHttpsBaseUrl(args.url || existing.lookerUrl || process.env.LOOKER_BASE_URL || '');
const clientId = args.clientId || existing.oauthClientId || process.env.LOOKER_OAUTH_CLIENT_ID || '';
const redirectUri = args.redirectUri || existing.oauthRedirectUri || 'http://127.0.0.1:8780/callback';

if (!clientId) {
  console.error('Error: --client-id <REGISTERED_OAUTH_CLIENT_ID> is required for custom Node OAuth PKCE login.');
  console.error('Tip: For zero Admin setup, use "looker-cli session login --oauth" (built-in com.looker.cli) instead.');
  process.exit(1);
}

const tokenPath = path.resolve(repoRoot, '.lab-studio-auth.json');
await runInteractivePkceLogin({ baseUrl, clientId, redirectUri, tokenPath });

const cfgPath = path.resolve(repoRoot, 'lab-studio-config.json');
const nextCfg = {
  ...existing,
  authMode: 'oauth_pkce',
  lookerUrl: baseUrl,
  oauthClientId: clientId,
  oauthRedirectUri: redirectUri,
};
fs.writeFileSync(cfgPath, JSON.stringify(nextCfg, null, 2) + '\n', { mode: 0o600 });

const client = new LookerClient({ workspaceRoot: repoRoot, config: nextCfg });
const me = await client.request('GET', '/user');
console.log(`Verified Looker OAuth PKCE session as ${me.display_name || me.email} (user_id=${me.id}).`);
