import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkAndConsumeMonthlyQuota,
  getKstMonthKey,
  getMonthlyUsage,
  isIpAllowed,
  parseAllowedIps,
} from '../worker/access';
import worker, { type Env } from '../worker/index';

class FakeD1Database {
  private rows = new Map<string, number>();

  prepare(query: string) {
    const db = this;
    return {
      bind(...args: unknown[]) {
        return {
          async run() {
            if (query.includes('INSERT INTO monthly_ip_usage')) {
              const [ip, month] = args as [string, string];
              const key = `${ip}|${month}`;
              if (!db.rows.has(key)) {
                db.rows.set(key, 0);
              }
            }
            return { success: true };
          },
          async first<T>() {
            if (query.includes('SELECT count FROM monthly_ip_usage')) {
              const [ip, month] = args as [string, string];
              const key = `${ip}|${month}`;
              if (!db.rows.has(key)) return null;
              return { count: db.rows.get(key)! } as T;
            }
            if (query.includes('UPDATE monthly_ip_usage SET count = count + 1')) {
              const [, ip, month, limit] = args as [number, string, string, number];
              const key = `${ip}|${month}`;
              const current = db.rows.get(key) ?? 0;
              if (current < limit) {
                const next = current + 1;
                db.rows.set(key, next);
                return { count: next } as T;
              }
              return null;
            }
            return null;
          },
        };
      },
    };
  }
}

test('parseAllowedIps parses comma/newline lists and ignores comments', () => {
  const list = parseAllowedIps(`
    # home
    203.0.113.10,
    ::ffff:198.51.100.20
    192.0.2.0/24
  `);
  assert.deepEqual(list, ['203.0.113.10', '198.51.100.20', '192.0.2.0/24']);
});

test('isIpAllowed enforces fail-closed exact and CIDR matching', () => {
  const allow = parseAllowedIps('203.0.113.10, 192.0.2.0/24, 2001:db8::1');
  assert.equal(isIpAllowed('203.0.113.10', allow), true);
  assert.equal(isIpAllowed('::ffff:203.0.113.10', allow), true);
  assert.equal(isIpAllowed('192.0.2.42', allow), true);
  assert.equal(isIpAllowed('2001:DB8::1', allow), true);

  assert.equal(isIpAllowed('203.0.113.11', allow), false);
  assert.equal(isIpAllowed('192.0.3.1', allow), false);
  assert.equal(isIpAllowed('', allow), false);
  assert.equal(isIpAllowed(null, allow), false);
  assert.equal(isIpAllowed('203.0.113.10', []), false);
});

test('getKstMonthKey uses UTC+9 month boundaries', () => {
  assert.equal(getKstMonthKey(new Date('2026-12-31T14:59:59Z')), '2026-12');
  assert.equal(getKstMonthKey(new Date('2026-12-31T15:00:00Z')), '2027-01');
});

test('checkAndConsumeMonthlyQuota enforces per-IP monthly cap and resets next month', async () => {
  const db = new FakeD1Database() as unknown as D1Database;
  const dec = new Date('2026-12-12T06:00:00Z');
  const jan = new Date('2027-01-01T00:00:00Z');

  for (let i = 1; i <= 3; i++) {
    const q = await checkAndConsumeMonthlyQuota(db, '203.0.113.10', 3, dec);
    assert.equal(q.allowed, true);
    assert.equal(q.used, i);
    assert.equal(q.remaining, 3 - i);
  }

  const blocked = await checkAndConsumeMonthlyQuota(db, '203.0.113.10', 3, dec);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.used, 3);
  assert.equal(blocked.remaining, 0);

  // Another IP is unaffected
  const otherIp = await checkAndConsumeMonthlyQuota(db, '198.51.100.7', 3, dec);
  assert.equal(otherIp.allowed, true);
  assert.equal(otherIp.used, 1);

  // Next month resets quota
  const nextMonth = await checkAndConsumeMonthlyQuota(db, '203.0.113.10', 3, jan);
  assert.equal(nextMonth.allowed, true);
  assert.equal(nextMonth.month, '2027-01');
  assert.equal(nextMonth.used, 1);

  const peek = await getMonthlyUsage(db, '203.0.113.10', 3, jan);
  assert.equal(peek.used, 1);
});

test('worker blocks disallowed IPs on both pages and API, allows allowlisted IPs, and enforces 429', async () => {
  const db = new FakeD1Database() as unknown as D1Database;
  let assetsCalls = 0;
  const env: Env = {
    DB: db,
    ASSETS: {
      async fetch() {
        assetsCalls++;
        return new Response('<html>ok</html>', { headers: { 'Content-Type': 'text/html' } });
      },
    } as unknown as Fetcher,
    ALLOWED_IPS: '203.0.113.10',
    GEMINI_API_KEY: 'test-key-not-real',
    MONTHLY_IP_LIMIT: '2',
  };

  // Disallowed IP -> 403 HTML without calling ASSETS
  const deniedPage = await worker.fetch(
    new Request('https://layer.zowoo.uk/', { headers: { 'CF-Connecting-IP': '198.51.100.99' } }),
    env
  );
  assert.equal(deniedPage.status, 403);
  assert.equal(assetsCalls, 0);

  // Disallowed IP on API -> 403 JSON
  const deniedApi = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/health', {
      headers: { 'CF-Connecting-IP': '198.51.100.99' },
    }),
    env
  );
  assert.equal(deniedApi.status, 403);
  const deniedJson = (await deniedApi.json()) as { ok: boolean };
  assert.equal(deniedJson.ok, false);

  // Allowed IP on page -> serves ASSETS
  const allowedPage = await worker.fetch(
    new Request('https://layer.zowoo.uk/', { headers: { 'CF-Connecting-IP': '203.0.113.10' } }),
    env
  );
  assert.equal(allowedPage.status, 200);
  assert.equal(assetsCalls, 1);

  // Allowed IP on /api/health -> 200, does not consume quota
  const healthRes = await worker.fetch(
    new Request('https://layer.zowoo.uk/api/health', {
      headers: { 'CF-Connecting-IP': '203.0.113.10' },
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
          headers: { 'CF-Connecting-IP': '203.0.113.10', 'Content-Type': 'application/json' },
          body: '{}',
        }),
        env
      );
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('X-RateLimit-Used'), String(i));
    }

    // 3rd call hits monthly limit (2)
    const limited = await worker.fetch(
      new Request('https://layer.zowoo.uk/api/test-connection', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '203.0.113.10', 'Content-Type': 'application/json' },
        body: '{}',
      }),
      env
    );
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('X-RateLimit-Remaining'), '0');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
