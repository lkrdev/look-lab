#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { loadWorkspaceConfig, LookerClient } from './lib/looker-client.mjs';
import { normalizeHttpsBaseUrl } from './lib/oauth-pkce.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const args = new Set(process.argv.slice(2));
const isCheckOnly = args.has('--check');

function hasLookerCli() {
  try {
    const out = execFileSync('looker-cli', ['version'], { encoding: 'utf8', stdio: 'pipe' }).trim();
    return { installed: true, version: out };
  } catch {
    return { installed: false, version: null };
  }
}

async function runCheck() {
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const cli = hasLookerCli();
  const cfg = loadWorkspaceConfig(repoRoot);
  const client = new LookerClient({ workspaceRoot: repoRoot });
  const status = await client.getStatus();

  let canAdmin = false;
  let canDevelop = false;
  if (status.authenticated) {
    try {
      await client.request('GET', '/groups', { limit: '1' });
      canAdmin = true;
    } catch {
      canAdmin = false;
    }
    try {
      const sess = await client.request('GET', '/session');
      canDevelop = Boolean(sess?.can?.update);
    } catch {
      canDevelop = false;
    }
  }

  const report = {
    nodeVersion: process.versions.node,
    nodeOk: nodeMajor >= 20,
    lookerCli: cli,
    workspaceConfigPresent: Boolean(cfg),
    auth: status,
    privileges: { canDevelop, canAdmin },
  };
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.nodeOk && status.authenticated ? 0 : 1);
}

async function runInteractiveBootstrap() {
  const cli = hasLookerCli();
  console.log('=== LookLab Workspace Bootstrap ===\n');
  console.log(`Node.js: ${process.versions.node}`);
  console.log(`looker-cli: ${cli.installed ? cli.version : 'not found on PATH'}`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const modePrompt = cli.installed
      ? 'Select auth mode [1 = looker-cli OAuth PKCE (Recommended, zero Admin setup), 2 = Node OAuth PKCE (custom client), 3 = API3 key]: '
      : 'Select auth mode [1 = looker-cli (install first), 2 = Node OAuth PKCE (custom client), 3 = API3 key]: ';
    const choice = (await rl.question(modePrompt)).trim() || '1';

    const cfgPath = path.resolve(repoRoot, 'lab-studio-config.json');
    let nextCfg = {};

    if (choice === '1') {
      const profile = (await rl.question('looker-cli profile name [default]: ')).trim() || 'default';
      nextCfg = { authMode: 'looker-cli', lookerCliProfile: profile };
      fs.writeFileSync(cfgPath, JSON.stringify(nextCfg, null, 2) + '\n', { mode: 0o600 });
      console.log(`\nSaved ${cfgPath}.`);
      console.log(`If not yet logged in, run:\n  looker-cli profile add ${profile} --host <your-instance.looker.com> --port 443\n  looker-cli session login --oauth --profile ${profile}`);
    } else if (choice === '2') {
      const url = normalizeHttpsBaseUrl(await rl.question('Looker instance URL (https://...): '));
      const clientId = (await rl.question('Registered OAuth client_id: ')).trim();
      const redirectUri =
        (await rl.question('Redirect URI [http://127.0.0.1:8780/callback]: ')).trim() ||
        'http://127.0.0.1:8780/callback';
      nextCfg = { authMode: 'oauth_pkce', lookerUrl: url, oauthClientId: clientId, oauthRedirectUri: redirectUri };
      fs.writeFileSync(cfgPath, JSON.stringify(nextCfg, null, 2) + '\n', { mode: 0o600 });
      console.log(`\nSaved ${cfgPath}. Next run:\n  npm run auth:pkce`);
    } else {
      const url = normalizeHttpsBaseUrl(await rl.question('Looker instance URL (https://...): '));
      const clientId = (await rl.question('Looker API3 Client ID: ')).trim();
      const clientSecret = (await rl.question('Looker API3 Client Secret: ')).trim();
      nextCfg = { authMode: 'api3', lookerUrl: url, clientId, clientSecret };
      fs.writeFileSync(cfgPath, JSON.stringify(nextCfg, null, 2) + '\n', { mode: 0o600 });
      console.log(`\nSaved ${cfgPath} (chmod 0600, gitignored).`);
    }
  } finally {
    rl.close();
  }
}

if (isCheckOnly) {
  await runCheck();
} else {
  await runInteractiveBootstrap();
}
