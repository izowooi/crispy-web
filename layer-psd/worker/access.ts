export interface QuotaStatus {
  allowed: boolean;
  month: string;
  used: number;
  limit: number;
  remaining: number;
}

export const DEFAULT_MONTHLY_IP_LIMIT = 400;

export function normalizeIp(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

export function parseAllowedIps(raw: string | undefined): string[] {
  if (!raw) return [];
  const entries: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const withoutComment = line.replace(/#.*$/, '').trim();
    if (!withoutComment) continue;
    for (const part of withoutComment.split(/[,\s]+/)) {
      const normalized = normalizeIp(part);
      if (normalized) entries.push(normalized);
    }
  }
  return entries;
}

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = ((result << 8) | num) >>> 0;
  }
  return result;
}

function matchesIpv4Cidr(clientIp: string, cidrEntry: string): boolean {
  const slashIdx = cidrEntry.indexOf('/');
  if (slashIdx === -1) return false;
  const networkStr = cidrEntry.slice(0, slashIdx);
  const prefixStr = cidrEntry.slice(slashIdx + 1);
  if (!/^\d{1,2}$/.test(prefixStr)) return false;

  const prefix = Number(prefixStr);
  if (prefix < 0 || prefix > 32) return false;

  const clientVal = parseIpv4ToUint32(clientIp);
  const networkVal = parseIpv4ToUint32(networkStr);
  if (clientVal === null || networkVal === null) return false;

  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (clientVal & mask) === (networkVal & mask);
}

/**
 * Fail-closed IP allowlist check supporting exact IPv4, IPv6, and IPv4 CIDR rules.
 */
export function isIpAllowed(
  clientIp: string | null | undefined,
  allowedEntries: string[]
): boolean {
  if (!clientIp || allowedEntries.length === 0) return false;
  const normalized = normalizeIp(clientIp);
  if (!normalized) return false;

  for (const entry of allowedEntries) {
    if (entry.includes('/')) {
      if (matchesIpv4Cidr(normalized, entry)) return true;
    } else if (normalized === entry) {
      return true;
    }
  }
  return false;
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
