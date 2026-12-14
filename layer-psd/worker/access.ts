export interface QuotaStatus {
  allowed: boolean;
  month: string;
  used: number;
  limit: number;
  remaining: number;
}

export const DEFAULT_MONTHLY_IP_LIMIT = 400;
export const SESSION_COOKIE_NAME = 'layer_psd_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const LOGIN_WINDOW_SECONDS = 60 * 15; // 15 minutes
export const LOGIN_MAX_FAILURES = 10;

const encoder = new TextEncoder();

export function normalizeIp(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return new Uint8Array(sig);
}

/**
 * Constant-time password check using HMAC digests so password length/prefix timing does not leak.
 */
export async function verifyPassword(candidate: string, expected: string): Promise<boolean> {
  if (!expected) return false;
  const domain = 'layer-psd:password-check:v1';
  const [a, b] = await Promise.all([
    hmacSha256(domain, candidate),
    hmacSha256(domain, expected),
  ]);
  return constantTimeEqual(a, b);
}

/**
 * Creates a stateless HMAC-SHA256 signed session token tied to the current ACCESS_PASSWORD.
 * Changing ACCESS_PASSWORD automatically invalidates all existing sessions.
 */
export async function createSessionToken(
  passwordSecret: string,
  nowMs: number = Date.now(),
  ttlSeconds: number = SESSION_TTL_SECONDS
): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + ttlSeconds;
  const payload = String(exp);
  const sig = await hmacSha256(`layer-psd:session:v1:${passwordSecret}`, payload);
  return `${payload}.${toBase64Url(sig)}`;
}

export async function verifySessionToken(
  token: string | null | undefined,
  passwordSecret: string,
  nowMs: number = Date.now()
): Promise<boolean> {
  if (!token || !passwordSecret) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return false;

  const payload = token.slice(0, dotIdx);
  const sigStr = token.slice(dotIdx + 1);
  if (!/^\d+$/.test(payload)) return false;

  const exp = Number(payload);
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(exp) || exp <= nowSec) return false;

  const providedSig = fromBase64Url(sigStr);
  if (!providedSig) return false;

  const expectedSig = await hmacSha256(`layer-psd:session:v1:${passwordSecret}`, payload);
  return constantTimeEqual(providedSig, expectedSig);
}

export function extractCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return part.slice(eqIdx + 1).trim();
    }
  }
  return null;
}

export function buildSessionCookie(token: string, isHttps: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildClearSessionCookie(isHttps: boolean): string {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) attrs.push('Secure');
  return attrs.join('; ');
}

export async function isLoginThrottled(
  db: D1Database,
  ip: string,
  now: Date = new Date()
): Promise<boolean> {
  const normalized = normalizeIp(ip);
  const windowStart = Math.floor(now.getTime() / 1000 / LOGIN_WINDOW_SECONDS) * LOGIN_WINDOW_SECONDS;
  const row = await db
    .prepare('SELECT count FROM auth_failures WHERE ip = ? AND window_start = ?')
    .bind(normalized, windowStart)
    .first<{ count: number }>();
  return Number(row?.count ?? 0) >= LOGIN_MAX_FAILURES;
}

export async function recordLoginFailure(
  db: D1Database,
  ip: string,
  now: Date = new Date()
): Promise<number> {
  const normalized = normalizeIp(ip);
  const windowStart = Math.floor(now.getTime() / 1000 / LOGIN_WINDOW_SECONDS) * LOGIN_WINDOW_SECONDS;
  const row = await db
    .prepare(
      'INSERT INTO auth_failures (ip, window_start, count) VALUES (?, ?, 1) ON CONFLICT(ip, window_start) DO UPDATE SET count = count + 1 RETURNING count'
    )
    .bind(normalized, windowStart)
    .first<{ count: number }>();
  return Number(row?.count ?? 1);
}

/**
 * Returns the current calendar month key in KST (UTC+9), e.g. "2026-12".
 */
export function getKstMonthKey(now: Date = new Date()): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const kst = new Date(kstMs);
  const year = kst.getUTCFullYear();
  const month = String(kst.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function resolveMonthlyLimit(rawLimit: string | undefined): number {
  const parsed = Number(rawLimit);
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.floor(parsed);
  }
  return DEFAULT_MONTHLY_IP_LIMIT;
}

export async function getMonthlyUsage(
  db: D1Database,
  ip: string,
  limit: number,
  now: Date = new Date()
): Promise<QuotaStatus> {
  const normalized = normalizeIp(ip);
  const month = getKstMonthKey(now);
  const row = await db
    .prepare('SELECT count FROM monthly_ip_usage WHERE ip = ? AND month = ?')
    .bind(normalized, month)
    .first<{ count: number }>();

  const used = Number(row?.count ?? 0);
  return {
    allowed: used < limit,
    month,
    used,
    limit,
    remaining: Math.max(0, limit - used),
  };
}

/**
 * Atomically checks and increments the monthly per-IP usage counter in D1.
 * Prevents race conditions when multiple layer extractions run concurrently.
 */
export async function checkAndConsumeMonthlyQuota(
  db: D1Database,
  ip: string,
  limit: number,
  now: Date = new Date()
): Promise<QuotaStatus> {
  const normalized = normalizeIp(ip);
  const month = getKstMonthKey(now);
  const nowSec = Math.floor(now.getTime() / 1000);

  await db
    .prepare(
      'INSERT INTO monthly_ip_usage (ip, month, count, updated_at) VALUES (?, ?, 0, ?) ON CONFLICT(ip, month) DO NOTHING'
    )
    .bind(normalized, month, nowSec)
    .run();

  const updated = await db
    .prepare(
      'UPDATE monthly_ip_usage SET count = count + 1, updated_at = ? WHERE ip = ? AND month = ? AND count < ? RETURNING count'
    )
    .bind(nowSec, normalized, month, limit)
    .first<{ count: number }>();

  if (updated && typeof updated.count === 'number') {
    const used = updated.count;
    return {
      allowed: true,
      month,
      used,
      limit,
      remaining: Math.max(0, limit - used),
    };
  }

  const current = await getMonthlyUsage(db, normalized, limit, now);
  return {
    ...current,
    allowed: false,
    remaining: 0,
  };
}

export function rateLimitHeaders(quota: QuotaStatus): Record<string, string> {
  return {
    'X-RateLimit-Limit': String(quota.limit),
    'X-RateLimit-Used': String(quota.used),
    'X-RateLimit-Remaining': String(quota.remaining),
    'X-RateLimit-Month': quota.month,
  };
}
