import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeHttpsBaseUrl, refreshPkceToken, saveTokenFile } from './oauth-pkce.mjs';

const ALLOWED_HTTP_METHODS = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);
const SAFE_API_PATH_RE = /^\/[a-zA-Z0-9_./:%-]+$/;

/**
 * Minimal YAML parser scoped strictly to ~/.config/looker-cli/config.yaml structure:
 *   default: <name>
 *   profiles:
 *     <name>:
 *       key: value
 */
export function parseLookerCliConfig(yamlText) {
  const result = { defaultProfile: '', profiles: {} };
  let inProfiles = false;
  let currentProfile = null;

  for (const rawLine of String(yamlText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+#.*$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;

    const topMatch = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (topMatch) {
      const [, key, val] = topMatch;
      if (key === 'default') {
        result.defaultProfile = val.trim().replace(/^['"]|['"]$/g, '');
        inProfiles = false;
      } else if (key === 'profiles') {
        inProfiles = true;
        currentProfile = null;
      } else {
        inProfiles = false;
      }
      continue;
    }

    if (!inProfiles) continue;

    const profMatch = line.match(/^  ([a-zA-Z0-9_.-]+):\s*$/);
    if (profMatch) {
      currentProfile = profMatch[1];
      result.profiles[currentProfile] = {};
      continue;
    }

    const kvMatch = line.match(/^    ([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (kvMatch && currentProfile) {
      const [, k, v] = kvMatch;
      result.profiles[currentProfile][k] = v.trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return result;
}

export function loadWorkspaceConfig(workspaceRoot) {
  const cfgPath = path.resolve(workspaceRoot, 'lab-studio-config.json');
  if (!fs.existsSync(cfgPath)) return null;
  return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
}

export function isTokenExpiringSoon(isoOrEpoch, bufferSeconds = 120) {
  if (!isoOrEpoch) return true;
  const ms = typeof isoOrEpoch === 'number' ? isoOrEpoch * 1000 : Date.parse(String(isoOrEpoch));
  if (Number.isNaN(ms)) return true;
  return Date.now() + bufferSeconds * 1000 >= ms;
}

export function validateApiPath(apiPath) {
  const clean = String(apiPath ?? '').trim();
  if (!clean.startsWith('/')) {
    throw new Error(`Looker API path must begin with '/': ${clean}`);
  }
  if (clean.includes('..') || clean.includes('//') || !SAFE_API_PATH_RE.test(clean)) {
    throw new Error(`Rejected unsafe Looker API path: ${clean}`);
  }
  return clean;
}

export class LookerClient {
  constructor(options = {}) {
    this.workspaceRoot = path.resolve(options.workspaceRoot || process.cwd());
    this.config = options.config || loadWorkspaceConfig(this.workspaceRoot) || {};
    this.authMode = options.authMode || this.config.authMode || 'looker-cli';
    this.profile = options.profile || process.env.LOOKER_PROFILE || this.config.lookerCliProfile || '';
    this.lookerCliConfigPath =
      options.lookerCliConfigPath || path.join(os.homedir(), '.config', 'looker-cli', 'config.yaml');
    this.tokenFilePath =
      options.tokenFilePath || path.resolve(this.workspaceRoot, '.lab-studio-auth.json');
    this.cachedApi3Token = null;
    this.cachedApi3Expiry = 0;
  }

  getBaseUrl() {
    if (this.authMode === 'looker-cli') {
      const prof = this._readLookerCliProfile();
      if (!prof?.host) {
        throw new Error(
          `looker-cli profile "${this.profile || '(default)'}" not found in ${this.lookerCliConfigPath}. Run "looker-cli profile add" and "looker-cli session login --oauth".`
        );
      }
      const port = prof.port && String(prof.port) !== '443' ? `:${prof.port}` : '';
      return normalizeHttpsBaseUrl(`https://${prof.host}${port}`);
    }
    if (this.authMode === 'oauth_pkce') {
      if (fs.existsSync(this.tokenFilePath)) {
        const rec = JSON.parse(fs.readFileSync(this.tokenFilePath, 'utf8'));
        if (rec.base_url) return normalizeHttpsBaseUrl(rec.base_url);
      }
      return normalizeHttpsBaseUrl(this.config.lookerUrl || process.env.LOOKER_BASE_URL || '');
    }
    return normalizeHttpsBaseUrl(this.config.lookerUrl || process.env.LOOKER_BASE_URL || '');
  }

  _readLookerCliProfile() {
    if (!fs.existsSync(this.lookerCliConfigPath)) return null;
    const parsed = parseLookerCliConfig(fs.readFileSync(this.lookerCliConfigPath, 'utf8'));
    const profName = this.profile || parsed.defaultProfile;
    if (!profName || !parsed.profiles[profName]) return null;
    return { name: profName, ...parsed.profiles[profName] };
  }

  async getAccessToken(forceRefresh = false) {
    if (this.authMode === 'looker-cli') {
      let prof = this._readLookerCliProfile();
      if (!prof) {
        throw new Error(`No looker-cli profile found. Run "looker-cli session login --oauth".`);
      }

      if (prof.access_token && !forceRefresh && !isTokenExpiringSoon(prof.expiration)) {
        return prof.access_token;
      }

      // If profile has client_id/client_secret and no OAuth refresh_token, authenticate via API3 login
      if (prof.client_id && prof.client_secret && !prof.refresh_token) {
        return this._loginApi3(this.getBaseUrl(), prof.client_id, prof.client_secret, forceRefresh);
      }

      // Trigger looker-cli to refresh OAuth token safely via execFileSync (no shell interpolation)
      try {
        execFileSync('looker-cli', ['user', 'me', '--profile', prof.name], {
          stdio: 'pipe',
          timeout: 15000,
        });
      } catch (err) {
        throw new Error(
          `looker-cli token refresh failed for profile "${prof.name}". Run "looker-cli session login --oauth --profile ${prof.name}".`
        );
      }

      prof = this._readLookerCliProfile();
      if (!prof?.access_token) {
        throw new Error(`looker-cli profile "${prof.name}" has no active access_token. Re-run "looker-cli session login --oauth".`);
      }
      return prof.access_token;
    }

    if (this.authMode === 'oauth_pkce') {
      if (!fs.existsSync(this.tokenFilePath)) {
        throw new Error('No OAuth PKCE session found (.lab-studio-auth.json). Run "npm run auth:pkce".');
      }
      const rec = JSON.parse(fs.readFileSync(this.tokenFilePath, 'utf8'));
      if (rec.access_token && !forceRefresh && !isTokenExpiringSoon(rec.expires_at)) {
        return rec.access_token;
      }
      if (!rec.refresh_token) {
        throw new Error('OAuth PKCE token expired with no refresh_token. Re-run "npm run auth:pkce".');
      }
      const refreshed = await refreshPkceToken({
        baseUrl: rec.base_url,
        clientId: rec.client_id,
        redirectUri: rec.redirect_uri,
        refreshToken: rec.refresh_token,
      });
      saveTokenFile(this.tokenFilePath, { ...rec, ...refreshed });
      return refreshed.access_token;
    }

    if (this.authMode === 'api3') {
      const clientId = this.config.clientId || process.env.LOOKER_CLIENT_ID;
      const clientSecret = this.config.clientSecret || process.env.LOOKER_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        throw new Error('API3 mode requires clientId and clientSecret in lab-studio-config.json or environment.');
      }
      return this._loginApi3(this.getBaseUrl(), clientId, clientSecret, forceRefresh);
    }

    throw new Error(`Unsupported authMode: ${this.authMode}`);
  }

  async _loginApi3(baseUrl, clientId, clientSecret, forceRefresh = false) {
    if (this.cachedApi3Token && !forceRefresh && Date.now() + 120000 < this.cachedApi3Expiry) {
      return this.cachedApi3Token;
    }
    const resp = await fetch(`${baseUrl}/api/4.0/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret }).toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.access_token) {
      throw new Error(`Looker API3 login failed (${resp.status}): ${data.message || 'Invalid credentials'}`);
    }
    this.cachedApi3Token = data.access_token;
    this.cachedApi3Expiry = Date.now() + Number(data.expires_in ?? 3600) * 1000;
    return this.cachedApi3Token;
  }

  async request(method, apiPath, queryParams, body, retryOn401 = true) {
    const upperMethod = String(method || 'GET').toUpperCase();
    if (!ALLOWED_HTTP_METHODS.has(upperMethod)) {
      throw new Error(`HTTP method not allowed: ${upperMethod}`);
    }
    const cleanPath = validateApiPath(apiPath);
    const baseUrl = this.getBaseUrl();
    const token = await this.getAccessToken(false);

    const url = new URL(`/api/4.0${cleanPath}`, baseUrl);
    if (queryParams && typeof queryParams === 'object') {
      for (const [k, v] of Object.entries(queryParams)) {
        if (v !== undefined && v !== null) {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/plain',
    };
    let serializedBody;
    if (body !== undefined && body !== null && upperMethod !== 'GET') {
      headers['Content-Type'] = 'application/json';
      serializedBody = typeof body === 'string' ? body : JSON.stringify(body);
    }

    const resp = await fetch(url.toString(), {
      method: upperMethod,
      headers,
      body: serializedBody,
    });

    if (resp.status === 401 && retryOn401) {
      await this.getAccessToken(true);
      return this.request(upperMethod, cleanPath, queryParams, body, false);
    }

    const text = await resp.text();
    let parsedBody = text;
    const trimmed = text.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        parsedBody = JSON.parse(trimmed);
      } catch {
        parsedBody = text;
      }
    }

    if (!resp.ok) {
      const detail =
        typeof parsedBody === 'object' && parsedBody !== null
          ? parsedBody.message || parsedBody.error || JSON.stringify(parsedBody).slice(0, 200)
          : String(parsedBody || resp.statusText).slice(0, 200);
      const err = new Error(`Looker API ${upperMethod} ${cleanPath} (${resp.status}): ${detail}`);
      err.status = resp.status;
      err.body = parsedBody;
      throw err;
    }

    return parsedBody;
  }

  getUiBaseUrl() {
    const apiBase = this.getBaseUrl();
    const u = new URL(apiBase);
    if (u.port === '19999' || u.port === '443') {
      u.port = '';
    }
    return `${u.protocol}//${u.host}`;
  }

  async getStatus() {
    try {
      const baseUrl = this.getBaseUrl();
      const uiBaseUrl = this.getUiBaseUrl();
      const me = await this.request('GET', '/user');
      return {
        authenticated: true,
        authMode: this.authMode,
        profile: this.profile || undefined,
        lookerBaseUrl: uiBaseUrl,
        lookerApiBaseUrl: baseUrl,
        userId: String(me?.id ?? ''),
        displayName: String(me?.display_name ?? ''),
        personalFolderId: String(me?.personal_folder_id ?? ''),
      };
    } catch (err) {
      return {
        authenticated: false,
        authMode: this.authMode,
        profile: this.profile || undefined,
        error: err instanceof Error ? err.message : 'Not authenticated',
      };
    }
  }
}
