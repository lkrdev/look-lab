#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const pidFile = path.resolve(repoRoot, '.preview-pid');
const portFile = path.resolve(repoRoot, '.preview-port');
const logFile = path.resolve(repoRoot, '.preview-server.log');
const port = Number(process.env.PORT || 8780);

const args = process.argv.slice(2);
const labArg = args.find((a) => !a.startsWith('-')) || '';

async function checkHealth(targetPort) {
  try {
    const resp = await fetch(`http://127.0.0.1:${targetPort}/api/health`);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

function stopExistingPid() {
  if (!fs.existsSync(pidFile)) return;
  const oldPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  if (oldPid && !Number.isNaN(oldPid)) {
    try {
      process.kill(oldPid, 'SIGTERM');
    } catch {
      // already exited
    }
  }
  try {
    fs.unlinkSync(pidFile);
  } catch {
    // ignore
  }
}

const existing = await checkHealth(port);
if (existing && existing.workspaceRoot === repoRoot) {
  const url = labArg ? `http://127.0.0.1:${port}/?lab=${encodeURIComponent(labArg)}` : `http://127.0.0.1:${port}/`;
  console.log(`LookLab Local Preview Server already running: ${url}`);
  console.log(`SSH tunnel (if remote): ssh -L ${port}:127.0.0.1:${port} ${os.hostname()}`);
  process.exit(0);
}

stopExistingPid();

const outFd = fs.openSync(logFile, 'a');
const child = spawn(process.execPath, [path.resolve(__dirname, 'serve.mjs')], {
  cwd: repoRoot,
  env: { ...process.env, PORT: String(port) },
  detached: true,
  stdio: ['ignore', outFd, outFd],
});
child.unref();

fs.writeFileSync(pidFile, `${child.pid}\n`);
fs.writeFileSync(portFile, `${port}\n`);

for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 250));
  const health = await checkHealth(port);
  if (health && health.ok) {
    const url = labArg ? `http://127.0.0.1:${port}/?lab=${encodeURIComponent(labArg)}` : `http://127.0.0.1:${port}/`;
    console.log(`LookLab Local Preview Server started (PID ${child.pid}):`);
    console.log(`  Gallery: ${`http://127.0.0.1:${port}/`}`);
    if (labArg) console.log(`  Lab URL: ${url}`);
    console.log(`  SSH tunnel (if remote): ssh -L ${port}:127.0.0.1:${port} ${os.hostname()}`);
    process.exit(0);
  }
}

console.error(`Failed to start LookLab preview server on 127.0.0.1:${port}. See ${logFile}`);
process.exit(1);
