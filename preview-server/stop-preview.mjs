#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const pidFile = path.resolve(repoRoot, '.preview-pid');
const portFile = path.resolve(repoRoot, '.preview-port');

if (!fs.existsSync(pidFile)) {
  console.log('LookLab preview server is not running.');
  process.exit(0);
}

const pid = Number(fs.readFileSync(pidFile, 'utf8').trim());
if (pid && !Number.isNaN(pid)) {
  try {
    process.kill(pid, 'SIGTERM');
    console.log(`Stopped LookLab preview server (PID ${pid}).`);
  } catch {
    console.log(`Preview server PID ${pid} had already exited.`);
  }
}

for (const f of [pidFile, portFile]) {
  try {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  } catch {
    // ignore
  }
}
