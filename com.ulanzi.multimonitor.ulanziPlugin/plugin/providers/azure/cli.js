import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

// Non-intrusive Azure auth: we ONLY read tokens from the machine's existing
// `az login` cache (the shared MSAL cache). We never trigger `az login`, a
// device-code flow, or any interactive prompt. If the cache is empty/expired,
// `az account get-access-token` fails and we surface a "run az login" tile.

const isWin = process.platform === 'win32';
const TOKEN_TTL_MS = 50 * 60 * 1000;
export const ARM_RESOURCE = 'https://management.azure.com';

const quoteWin = (s) => `"${String(s).replace(/"/g, '""')}"`;

let cachedBin = null;
const tokenCache = new Map();

const tokenKey = (subscription) => subscription || '@default';
const subArgs = (subscription) => (subscription ? [`--subscription=${subscription}`] : []);

const candidatePaths = () => {
  const home = homedir();
  if (isWin) {
    const pf = process.env.ProgramFiles || 'C:/Program Files';
    const pfx86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
    return [
      path.join(pf, 'Microsoft SDKs/Azure/CLI2/wbin/az.cmd'),
      path.join(pfx86, 'Microsoft SDKs/Azure/CLI2/wbin/az.cmd'),
      path.join(pf, 'Microsoft SDKs/Azure/CLI2/wbin/az.bat'),
    ];
  }
  return [
    '/usr/local/bin/az',
    '/opt/homebrew/bin/az',
    '/usr/bin/az',
    '/opt/az/bin/az',
    path.join(home, 'bin/az'),
    path.join(home, '.local/bin/az'),
  ];
};

const run = (bin, args, { timeoutMs = 25000 } = {}) =>
  new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = isWin
      ? spawn([quoteWin(bin), ...args.map(quoteWin)].join(' '), { windowsHide: true, shell: true })
      : spawn(bin, args, { windowsHide: true });

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* noop */
      }
      finish(resolve, { code: null, signal: 'TIMEOUT', stdout, stderr });
    }, timeoutMs);

    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', (e) => finish(reject, e));
    child.on('close', (code, signal) => finish(resolve, { code, signal, stdout, stderr }));
  });

const resolveViaShell = async () => {
  try {
    if (isWin) {
      const { code, stdout } = await run('where', ['az']);
      const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      return code === 0 && first && existsSync(first) ? first : null;
    }
    const shell = process.env.SHELL || '/bin/bash';
    const { code, stdout } = await run(shell, ['-lc', 'command -v az']);
    const p = stdout.trim().split(/\r?\n/).pop();
    return code === 0 && p && existsSync(p) ? p : null;
  } catch {
    return null;
  }
};

const resolveAz = async (override) => {
  if (override && existsSync(override)) return override;
  const fromEnv = process.env.MULTI_MONITOR_AZ;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  if (cachedBin) return cachedBin;

  const found = candidatePaths().find((c) => existsSync(c));
  if (found) return (cachedBin = found);

  const viaShell = await resolveViaShell();
  if (viaShell) return (cachedBin = viaShell);

  return (cachedBin = isWin ? 'az.cmd' : 'az');
};

const az = async (args, { override } = {}) => {
  const bin = await resolveAz(override);
  let result;
  try {
    result = await run(bin, args);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      throw new Error('az CLI not found. Install the Azure CLI or set its path in the plugin settings.');
    }
    throw e;
  }
  if (result.code !== 0) {
    const msg = (result.stderr || result.stdout || '').trim();
    const err = new Error(msg || `az exited with code ${result.code}${result.signal ? ` (${result.signal})` : ''}`);
    err.exitCode = result.code;
    throw err;
  }
  return result.stdout;
};

export const invalidateToken = (subscription) => {
  if (subscription === undefined) tokenCache.clear();
  else tokenCache.delete(tokenKey(subscription));
};

// Get an ARM access token silently from the az cache. Never prompts.
export const getAccessToken = async ({ subscription, override } = {}) => {
  const key = tokenKey(subscription);
  const now = Date.now();
  const cached = tokenCache.get(key);
  if (cached && now < cached.exp) return cached.token;

  const out = await az(
    ['account', 'get-access-token', '--resource', ARM_RESOURCE, '--output', 'json', ...subArgs(subscription)],
    { override },
  );
  let parsed;
  try {
    parsed = JSON.parse(out);
  } catch {
    parsed = {};
  }
  const token = parsed.accessToken;
  if (!token) throw new Error('Empty access token. Run: az login');
  tokenCache.set(key, { token, exp: now + TOKEN_TTL_MS });
  return token;
};

// List subscriptions visible to the logged-in az account.
export const listSubscriptions = async ({ override } = {}) => {
  const out = await az(['account', 'list', '--output', 'json', '--all'], { override });
  const arr = JSON.parse(out || '[]');
  return arr
    .filter((s) => s && s.id)
    .map((s) => ({ id: s.id, name: s.name || s.id, isDefault: Boolean(s.isDefault), state: s.state || '' }));
};
