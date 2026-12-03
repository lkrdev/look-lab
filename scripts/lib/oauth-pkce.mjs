import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function normalizeHttpsBaseUrl(rawUrl) {
  let candidate = String(rawUrl ?? '').trim();
  if (!candidate) throw new Error('Looker host URL is required.');
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Looker URL must use HTTPS (received ${parsed.protocol}).`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export function createPkcePair() {
  const verifier = base64Url(crypto.randomBytes(48));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64Url(crypto.randomBytes(24));
  return { verifier, challenge, state };
}

export function buildAuthorizeUrl({ baseUrl, clientId, redirectUri, challenge, state }) {
  const normalized = normalizeHttpsBaseUrl(baseUrl);
  const url = new URL('/auth', normalized);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', 'cors_api');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('code_challenge', challenge);
  return url.toString();
}

export async function exchangeCodeForToken({ baseUrl, clientId, redirectUri, code, verifier }) {
  const normalized = normalizeHttpsBaseUrl(baseUrl);
  const tokenUrl = `${normalized}/api/token`;
  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (${resp.status}): ${data.error_description || data.message || 'Unknown error'}`);
  }
  const expiresIn = Number(data.expires_in ?? 3600);
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || null,
    token_type: data.token_type || 'Bearer',
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

export async function refreshPkceToken({ baseUrl, clientId, redirectUri, refreshToken }) {
  const normalized = normalizeHttpsBaseUrl(baseUrl);
  const tokenUrl = `${normalized}/api/token`;
  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: clientId,
      redirect_uri: redirectUri,
      refresh_token: refreshToken,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(`OAuth token refresh failed (${resp.status}): ${data.error_description || data.message || 'Re-run auth:pkce'}`);
  }
  const expiresIn = Number(data.expires_in ?? 3600);
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || refreshToken,
    token_type: data.token_type || 'Bearer',
    expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
  };
}

export function saveTokenFile(tokenPath, record) {
  const resolved = path.resolve(tokenPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 });
  try {
    fs.chmodSync(resolved, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
}

export async function runInteractivePkceLogin({ baseUrl, clientId, redirectUri, tokenPath, timeoutMs = 180000 }) {
  const normalized = normalizeHttpsBaseUrl(baseUrl);
  const parsedRedirect = new URL(redirectUri);
  if (parsedRedirect.hostname !== '127.0.0.1' && parsedRedirect.hostname !== 'localhost') {
    throw new Error('PKCE redirect_uri must target 127.0.0.1 or localhost.');
  }
  const port = Number(parsedRedirect.port || 8780);
  const expectedPath = parsedRedirect.pathname || '/callback';
  const { verifier, challenge, state } = createPkcePair();
  const authUrl = buildAuthorizeUrl({ baseUrl: normalized, clientId, redirectUri, challenge, state });

  let resolveCode;
  let rejectCode;
  const codePromise = new Promise((resolve, reject) => {
    resolveCode = resolve;
    rejectCode = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (reqUrl.pathname !== expectedPath && !reqUrl.searchParams.has('code') && !reqUrl.searchParams.has('error')) {
      res.writeHead(404, { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }

    const returnedState = reqUrl.searchParams.get('state');
    if (returnedState && returnedState !== state) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end('OAuth state mismatch. Please retry authentication.');
      rejectCode(new Error('OAuth state parameter mismatch.'));
      return;
    }

    const err = reqUrl.searchParams.get('error');
    const code = reqUrl.searchParams.get('code');
    if (err || !code) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
      res.end(`Authentication failed: ${err || 'missing authorization code'}`);
      rejectCode(new Error(`OAuth authorization failed: ${err || 'missing code'}`));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.end('LookLab authenticated with Looker OAuth PKCE! You may close this browser tab.');
    resolveCode(code);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  console.log('\nOpen this URL in your browser to authorize LookLab via Looker OAuth 2.0 PKCE:\n');
  console.log(`  ${authUrl}\n`);
  console.log(`Listening on http://127.0.0.1:${port}${expectedPath}`);
  console.log('(Remote/SSH fallback: if your browser cannot reach localhost, paste the full redirected URL below and press Enter.)\n');

  const rl = process.stdin.isTTY
    ? readline.createInterface({ input: process.stdin, output: process.stdout })
    : null;
  if (rl) {
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const pasted = new URL(trimmed);
        const pastedState = pasted.searchParams.get('state');
        const pastedCode = pasted.searchParams.get('code');
        if (pastedState && pastedState !== state) {
          rejectCode(new Error('Pasted URL OAuth state mismatch.'));
          return;
        }
        if (pastedCode) resolveCode(pastedCode);
      } catch {
        // ignore non-URL input
      }
    });
  }

  const timer = setTimeout(() => rejectCode(new Error('Timed out waiting for OAuth callback.')), timeoutMs);
  let code;
  try {
    code = await codePromise;
  } finally {
    clearTimeout(timer);
    rl?.close();
    server.close();
  }

  const token = await exchangeCodeForToken({ baseUrl: normalized, clientId, redirectUri, code, verifier });
  saveTokenFile(tokenPath, {
    base_url: normalized,
    client_id: clientId,
    redirect_uri: redirectUri,
    ...token,
  });
  return token;
}
