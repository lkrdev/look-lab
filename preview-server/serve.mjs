#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LookerClient } from '../scripts/lib/looker-client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 8780);
const host = '127.0.0.1';
const runtimeBundlePath = path.resolve(__dirname, 'looklab-preview-runtime.bundle.js');
const adminRuntimeBundlePath = path.resolve(__dirname, 'looklab-admin-preview-runtime.bundle.js');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB limit on proxy POST bodies

function ensurePreviewRuntimeBuilt() {
  if (fs.existsSync(runtimeBundlePath)) return;
  const buildScript = path.resolve(repoRoot, 'templates/lab-companion-core/scripts/build.mjs');
  execFileSync(process.execPath, [buildScript, '--preview-runtime'], {
    cwd: path.resolve(repoRoot, 'templates/lab-companion-core'),
    stdio: 'inherit',
  });
}

function ensureAdminPreviewRuntimeBuilt() {
  if (fs.existsSync(adminRuntimeBundlePath)) return;
  const buildScript = path.resolve(repoRoot, 'templates/lab-companion-core/scripts/build-admin.mjs');
  execFileSync(process.execPath, [buildScript, '--preview-runtime'], {
    cwd: path.resolve(repoRoot, 'templates/lab-companion-core'),
    stdio: 'inherit',
  });
}

function resolveSafeSpecPath(relSpec) {
  const cleaned = String(relSpec ?? '').trim();
  if (!cleaned || cleaned.includes('\0')) {
    throw new Error('Invalid spec path');
  }
  const normalized = path.normalize(cleaned);
  if (path.isAbsolute(normalized) || normalized.startsWith('..')) {
    throw new Error('Path traversal rejected');
  }
  const resolved = path.resolve(repoRoot, normalized);
  const allowedRoots = [
    path.resolve(repoRoot, 'labs') + path.sep,
    path.resolve(repoRoot, 'examples') + path.sep,
  ];
  const insideAllowed = allowedRoots.some((prefix) => resolved.startsWith(prefix));
  if (!insideAllowed || !resolved.endsWith('.json')) {
    throw new Error('Spec path must reside inside labs/ or examples/ and end with .json');
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    throw new Error(`Spec file not found: ${cleaned}`);
  }
  return resolved;
}

function discoverLabs() {
  const entries = [];
  for (const group of ['labs', 'examples']) {
    const dir = path.resolve(repoRoot, group);
    if (!fs.existsSync(dir)) continue;
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue;
      const specFile = path.resolve(dir, dirent.name, 'lab-spec.json');
      if (!fs.existsSync(specFile)) continue;
      try {
        const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
        const labCount = Array.isArray(spec.labs) ? spec.labs.length : 0;
        const checkpointCount = (spec.labs ?? []).reduce(
          (sum, l) => sum + (Array.isArray(l.tasks) ? l.tasks.length : 0),
          0
        );
        entries.push({
          group,
          slug: dirent.name,
          specPath: `${group}/${dirent.name}/lab-spec.json`,
          portalTitle: spec.branding?.portalTitle || dirent.name,
          orgName: spec.branding?.orgName || '',
          portalSubtitle: spec.branding?.portalSubtitle || '',
          projectId: spec.looker?.projectId || '',
          modelName: spec.looker?.modelName || '',
          exploreName: spec.looker?.exploreName || '',
          labCount,
          checkpointCount,
        });
      } catch {
        // skip invalid JSON
      }
    }
  }
  return entries;
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function sendFile(res, filePath, contentType) {
  const content = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'self'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  res.end(content);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON request body'));
      }
    });
    req.on('error', reject);
  });
}

ensurePreviewRuntimeBuilt();
const lookerClient = new LookerClient({ workspaceRoot: repoRoot });

const server = http.createServer(async (req, res) => {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
  const pathname = reqUrl.pathname;

  try {
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      sendFile(res, path.resolve(__dirname, 'index.html'), 'text/html; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/preview-host.js') {
      sendFile(res, path.resolve(__dirname, 'preview-host.js'), 'application/javascript; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/preview-host.css') {
      sendFile(res, path.resolve(__dirname, 'preview-host.css'), 'text/css; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/looklab-preview-runtime.bundle.js') {
      ensurePreviewRuntimeBuilt();
      sendFile(res, runtimeBundlePath, 'application/javascript; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/looklab-admin-preview-runtime.bundle.js') {
      ensureAdminPreviewRuntimeBuilt();
      sendFile(res, adminRuntimeBundlePath, 'application/javascript; charset=utf-8');
      return;
    }
    if (method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, { ok: true, workspaceRoot: repoRoot, port });
      return;
    }
    if (method === 'GET' && pathname === '/api/labs') {
      sendJson(res, 200, { ok: true, labs: discoverLabs() });
      return;
    }
    if (method === 'GET' && pathname === '/api/status') {
      const status = await lookerClient.getStatus();
      sendJson(res, 200, { ok: true, status });
      return;
    }
    if (method === 'GET' && pathname === '/api/spec') {
      const rel = reqUrl.searchParams.get('path') || '';
      const resolved = resolveSafeSpecPath(rel);
      const spec = JSON.parse(fs.readFileSync(resolved, 'utf8'));
      sendJson(res, 200, { ok: true, specPath: rel, spec });
      return;
    }
    if (method === 'POST' && pathname === '/api/looker-proxy') {
      const payload = await readJsonBody(req);
      const apiMethod = String(payload.method || 'GET').toUpperCase();
      const apiPath = String(payload.path || '');
      const queryParams = payload.queryParams && typeof payload.queryParams === 'object' ? payload.queryParams : undefined;
      const body = payload.body;

      // In offline/unauthenticated preview, return a clean mock learner profile on /user and /session so UI renders
      try {
        const result = await lookerClient.request(apiMethod, apiPath, queryParams, body);
        sendJson(res, 200, { ok: true, status: 200, body: result });
      } catch (err) {
        const status = Number(err.status || 502);
        if (apiPath === '/user' && status === 502) {
          sendJson(res, 200, {
            ok: true,
            status: 200,
            body: {
              id: 'preview-user',
              display_name: 'Preview Learner (Offline)',
              first_name: 'Preview',
              last_name: 'Learner',
              personal_folder_id: '1000',
              can_manage_api3_creds: true,
            },
          });
          return;
        }
        if (apiPath === '/session' && status === 502) {
          sendJson(res, 200, {
            ok: true,
            status: 200,
            body: { workspace_id: 'production', can: { update: true, view: true } },
          });
          return;
        }
        if (apiPath.includes('/explores/') && status === 502) {
          sendJson(res, 200, {
            ok: true,
            status: 200,
            body: { can_develop: true, can_see_lookml: true },
          });
          return;
        }
        sendJson(res, 200, {
          ok: false,
          status,
          error: err instanceof Error ? err.message : 'Looker API proxy error',
        });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Bad request',
    });
  }
});

server.listen(port, host, () => {
  console.log(`LookLab Local Preview Server running at http://${host}:${port}/`);
});
