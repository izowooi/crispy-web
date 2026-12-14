import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LOGIN_MAX_FAILURES,
  SESSION_COOKIE_NAME,
  checkAndConsumeMonthlyQuota,
  createSessionToken,
  extractCookie,
  getKstMonthKey,
  getMonthlyUsage,
  verifyPassword,
  verifySessionToken,
} from '../worker/access';
import worker, { type Env } from '../worker/index';

class FakeD1Database {
  private usage = new Map<string, number>();
  private failures = new Map<string, number>();

  prepare(query: string) {
    const db = this;
    return {
      bind(...args: unknown[]) {
        return {
          async run() {
            if (query.includes('INSERT INTO monthly_ip_usage')) {
              const [ip, month] = args as [string, string];
              const key = `${ip}|${month}`;
              if (!db.usage.has(key)) {
                db.usage.set(key, 0);
              }
            }
            return { success: true };
          },
          async first<T>() {
            if (query.includes('SELECT count FROM monthly_ip_usage')) {
              const [ip, month] = args as [string, string];
              const key = `${ip}|${month}`;
              if (!db.usage.has(key)) return null;
              return { count: db.usage.get(key)! } as T;
            }
            if (query.includes('UPDATE monthly_ip_usage SET count = count + 1')) {
              const [, ip, month, limit] = args as [number, string, string, number];
              const key = `${ip}|${month}`;
              const current = db.usage.get(key) ?? 0;
              if (current < limit) {
                const next = current + 1;
                db.usage.set(key, next);
                return { count: next } as T;
              }
              return null;
            }
            if (query.includes('SELECT count FROM auth_failures')) {
              const [ip, windowStart] = args as [string, number];
              const key = `${ip}|${windowStart}`;
              if (!db.failures.has(key)) return null;
              return { count: db.failures.get(key)! } as T;
            }
            if (query.includes('INSERT INTO auth_failures')) {
              const [ip, windowStart] = args as [string, number];
              const key = `${ip}|${windowStart}`;
              const next = (db.failures.get(key) ?? 0) + 1;
              db.failures.set(key, next);
              return { count: next } as T;
            }
            return null;
          },
        };
      },
    };
  }
}

test('verifyPassword matches exact secret and rejects mismatches or empty secret', async () => {
  assert.equal(await verifyPassword('demo-secret', 'demo-secret'), true);
  assert.equal(await verifyPassword('demo-secre', 'demo-secret'), false);
  assert.equal(await verifyPassword('demo-secret ', 'demo-secret'), false);
  assert.equal(await verifyPassword('', ''), false);
});

test('signed session tokens verify valid tokens and reject tampered, expired, or rotated secrets', async () => {
  const now = Date.UTC(2026, 11, 14, 2, 0, 0);
  const token = await createSessionToken('secret-v1', now, 3600);

  assert.equal(await verifySessionToken(token, 'secret-v1', now + 1000), true);
  // Expired
  assert.equal(await verifySessionToken(token, 'secret-v1', now + 3600 * 1000), false);
  // Password rotated -> old cookie immediately rejected
  assert.equal(await verifySessionToken(token, 'secret-v2', now + 1000), false);
  // Tampered payload
  const [, sig] = token.split('.');
  assert.equal(await verifySessionToken(`9999999999.${sig}`, 'secret-v1', now + 1000), false);
  // Tampered signature
  assert.equal(await verifySessionToken(`${token.slice(0, -1)}A`, 'secret-v1', now + 1000), false);
});

test('extractCookie parses cookie header values cleanly', () => {
  const header = `foo=bar; ${SESSION_COOKIE_NAME}=123.abc-def; other=1`;
  assert.equal(extractCookie(header, SESSION_COOKIE_NAME), '123.abc-def');
  assert.equal(extractCookie(header, 'missing'), null);
});

test('getKstMonthKey uses UTC+9 month boundaries', () => {
  assert.equal(getKstMonthKey(new Date('2026-12-31T14:59:59Z')), '2026-12');
  assert.equal(getKstMonthKey(new Date('2026-12-31T15:00:00Z')), '2027-01');
});

test('checkAndConsumeMonthlyQuota enforces per-IP monthly cap for IPv4 and IPv6 and resets next month', async () => {
  const db = new FakeD1Database() as unknown as D1Database;
  const dec = new Date('2026-12-12T06:00:00Z');
  const jan = new Date('2027-01-01T00:00:00Z');

  for (let i = 1; i <= 3; i++) {
    const q = await checkAndConsumeMonthlyQuota(db, '2001:db8::1', 3, dec);
    assert.equal(q.allowed, true);
    assert.equal(q.used, i);
    assert.equal(q.remaining, 3 - i);
  }

  const blocked = await checkAndConsumeMonthlyQuota(db, '2001:DB8::1', 3, dec);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.used, 3);
  assert.equal(blocked.remaining, 0);

  const otherIp = await checkAndConsumeMonthlyQuota(db, '203.0.113.10', 3, dec);
  assert.equal(otherIp.allowed, true);
  assert.equal(otherIp.used, 1);

  const nextMonth = await checkAndConsumeMonthlyQuota(db, '2001:db8::1', 3, jan);
  assert.equal(nextMonth.allowed, true);
  assert.equal(nextMonth.month, '2027-01');
  assert.equal(nextMonth.used, 1);

  const peek = await getMonthlyUsage(db, '2001:db8::1', 3, jan);
  assert.equal(peek.used, 1);
});

test('worker enforces password gate for all IPs, throttles brute-force, allows authenticated IPv4/IPv6, and enforces monthly 429', async () => {
  const db = new FakeD1Database() as unknown as D1Database;
  let assetsCalls = 0;
  const env: Env = {
    DB: db,
    ASSETS: {
      async fetch() {
        assetsCalls++;
        return new Response('<html>app</html>', { headers: { 'Content-Type': 'text/html' } });
      },
    } as unknown as Fetcher,
    ACCESS_PASSWORD: 'test-gate-password',
    GEMINI_API_KEY: 'test-key-not-real',
    MONTHLY_IP_LIMIT: '2',
  };

  // Fail-closed when ACCESS_PASSWORD is missing
  const misconfigured = await worker.fetch(
    new Request('https://layer.zowoo.uk/'),
    { ...env, ACCESS_PASSWORD: '' }
  );
  assert.equal(misconfigured.status, 503);

  // Unauthenticated HTML navigation -> 200 Password Gate HTML without calling ASSETS
  const gatePage = await worker.fetch(
    new Request('https://layer.zowoo.uk/', {
      headers: { 'CF-Connecting-IP': '2001:db8::99', Accept: 'text/html' },
    }),
    env
  );
  assert.equal(gatePage.status, 200);
  assert.match(await gatePage.text(), /접근 암호 입력/);
  assert.equal(assetsCalls, 0);

  // Unauthenticated static asset -> 401 without calling ASSETS
  const deniedAsset = await worker.fetch(
    new Request('https://layer.zowoo.uk/assets/index.js', {
      headers: { 'CF-Connecting-IP': '2001:db8::99' },
    }),
    env
  );
  assert.equal(deniedAsset.status, 401);
  assert.equal(assetsCalls, 0);

  // Unauthenticated API -> 401 JSON
  const deniedApi = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/health', {
      headers: { 'CF-Connecting-IP': '2001:db8::99' },
    }),
    env
  );
  assert.equal(deniedApi.status, 401);

  // Brute-force login failures get throttled after LOGIN_MAX_FAILURES
  for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
    const wrong = await worker.fetch(
      new Request('https://layer.zowoo.uk/api/auth/login', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '198.51.100.50', 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      }),
      env
    );
    assert.equal(wrong.status, 401);
  }
  const throttled = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/auth/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '198.51.100.50', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-gate-password' }),
    }),
    env
  );
  assert.equal(throttled.status, 429);

  // Valid login from any IP (including IPv6) sets HttpOnly Secure cookie
  const loginRes = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/auth/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '2001:db8::42', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'test-gate-password' }),
    }),
    env
  );
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie') || '';
  assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=`));
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  const cookiePair = setCookie.split(';')[0];

  // Authenticated page -> delegates to ASSETS
  const allowedPage = await worker.fetch(
    new Request('https://layer.zowoo.uk/', {
      headers: { 'CF-Connecting-IP': '2001:db8::42', Cookie: cookiePair },
    }),
    env
  );
  assert.equal(allowedPage.status, 200);
  assert.equal(assetsCalls, 1);

  // Authenticated /api/health -> 200, does not consume quota
  const healthRes = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/health', {
      headers: { 'CF-Connecting-IP': '2001:db8::42', Cookie: cookiePair },
    }),
    env
  );
  assert.equal(healthRes.status, 200);
  const healthData = (await healthRes.json()) as {
    ok: boolean;
    hasServerKey: boolean;
    quota: { used: number; limit: number };
  };
  assert.equal(healthData.ok, true);
  assert.equal(healthData.hasServerKey, true);
  assert.equal(healthData.quota.used, 0);
  assert.equal(healthData.quota.limit, 2);

  // Mock fetch for Gemini /api/test-connection
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ output_text: 'OK' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    for (let i = 1; i <= 2; i++) {
      const res = await worker.fetch(
        new Request('https://layer.zowoo.uk/api/test-connection', {
          method: 'POST',
          headers: {
            'CF-Connecting-IP': '2001:db8::42',
            Cookie: cookiePair,
            'Content-Type': 'application/json',
          },
          body: '{}',
        }),
        env
      );
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('X-RateLimit-Used'), String(i));
    }

    const limited = await worker.fetch(
      new Request('https://layer.zowoo.uk/api/test-connection', {
        method: 'POST',
        headers: {
          'CF-Connecting-IP': '2001:db8::42',
          Cookie: cookiePair,
          'Content-Type': 'application/json',
        },
        body: '{}',
      }),
      env
    );
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('X-RateLimit-Remaining'), '0');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Logout clears cookie
  const logoutRes = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookiePair },
    }),
    env
  );
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get('Set-Cookie') || '', /Max-Age=0/);
});
