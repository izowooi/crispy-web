import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SESSION_MS = 90 * 24 * 3_600_000;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt.${salt.toString('base64url')}.${scryptSync(password, salt, 32).toString('base64url')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split('.');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export interface AuthOptions { passwordHash: string; sessionSecret: string }

/** 비밀번호 해시도 서명 키에 넣어, 비밀번호를 바꾸면 기존 로그인이 모두 풀린다. */
export function createAuth({ passwordHash, sessionSecret }: AuthOptions) {
  const enabled = passwordHash !== '' && sessionSecret.length >= 32;
  const sign = (body: string) => createHmac('sha256', `${sessionSecret}.${passwordHash}`).update(body).digest('base64url');
  return {
    enabled,
    maxAge: SESSION_MS / 1000,
    issue: (now = Date.now()) => {
      const body = String(now + SESSION_MS);
      return `${body}.${sign(body)}`;
    },
    check: (token: string | undefined, now = Date.now()) => {
      if (!enabled || !token) return false;
      const [body = '', mac = ''] = token.split('.');
      const expected = Buffer.from(sign(body));
      const actual = Buffer.from(mac);
      return expected.length === actual.length && timingSafeEqual(expected, actual) && Number(body) > now;
    },
    verify: (password: string) => enabled && verifyPassword(password, passwordHash),
  };
}
export type Auth = ReturnType<typeof createAuth>;

/** 고정 구간 카운터. 한 프로세스만 뜨므로 메모리로 충분하다. */
export function createLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; until: number }>();
  const live = (key: string, now: number) => {
    const entry = hits.get(key);
    return entry && entry.until > now ? entry : undefined;
  };
  return {
    blocked: (key: string, now = Date.now()) => (live(key, now)?.count ?? 0) >= limit,
    hit: (key: string, now = Date.now()) => {
      if (hits.size > 5000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
      const entry = live(key, now) ?? { count: 0, until: now + windowMs };
      entry.count += 1;
      hits.set(key, entry);
      return entry.count <= limit;
    },
    clear: (key: string) => hits.delete(key),
  };
}
