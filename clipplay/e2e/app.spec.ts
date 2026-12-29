import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const videoStats = (page: Page) => page.evaluate(() => {
  const all = [...document.querySelectorAll('video')];
  const centre = all.find((v) => Math.abs(v.getBoundingClientRect().top) < 5);
  return {
    count: all.length, loaded: all.filter((v) => v.getAttribute('src')).length, playing: all.filter((v) => !v.paused).length,
    time: centre?.currentTime ?? -1, src: centre?.getAttribute('src') ?? '', muted: centre?.muted, nodes: document.querySelectorAll('*').length,
  };
});
const isPlaying = (page: Page, id: string) => expect.poll(async () => { const s = await videoStats(page); return s.src.includes(id) && s.time > 0.05; }, { timeout: 15_000 }).toBe(true);

/** 손가락으로 끄는 것과 같은 순서의 이벤트를 보낸다. */
async function swipe(page: Page, dir: 1 | -1 = 1) {
  await page.evaluate(async (d) => {
    const el = document.querySelector('.feed-touch')!;
    const x = 150, from = d === 1 ? 500 : 200;
    const fire = (type: string, y: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: x, clientY: y, button: 0 }));
    (el as HTMLElement).setPointerCapture = () => {};
    fire('pointerdown', from);
    for (let i = 1; i <= 4; i++) { fire('pointermove', from - d * i * 50); await new Promise((r) => requestAnimationFrame(r)); }
    fire('pointerup', from - d * 200);
  }, dir);
}

test('첫 영상이 바로 나오고 위로 넘기면 다음 영상이 나온다', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await page.goto('/');
  await isPlaying(page, 'clip-0000');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-feed.png` });
  await swipe(page);
  await isPlaying(page, 'clip-0001');
  await swipe(page);
  await isPlaying(page, 'clip-0002');
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-wide.png` });
  await swipe(page, -1);
  await isPlaying(page, 'clip-0001');
  expect((await videoStats(page)).playing).toBe(1);
  expect(problems).toEqual([]);
});

test('300편을 끝까지 넘겨도 영상 요소와 메모리가 늘지 않는다', async ({ page }) => {
  await page.goto('/');
  await isPlaying(page, 'clip-0000');
  const heap = () => page.evaluate(() => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
  const start = { ...(await videoStats(page)), heap: await heap() };
  let maxLoaded = 0;
  for (let i = 1; i < 300; i++) {
    await swipe(page);
    // 대부분은 휙휙 넘기고, 가끔 멈춰 본다.
    await page.waitForTimeout(i % 25 === 0 ? 700 : 40);
    if (i % 25 === 0) {
      const s = await videoStats(page);
      maxLoaded = Math.max(maxLoaded, s.loaded);
      expect(s.count).toBe(3);
      expect(s.playing).toBeLessThanOrEqual(1);
      expect(Math.abs(s.nodes - start.nodes)).toBeLessThan(40);
    }
  }
  await isPlaying(page, 'clip-0299');
  expect(maxLoaded).toBeLessThanOrEqual(3);
  const end = await heap();
  if (start.heap) expect(end - start.heap).toBeLessThan(15 * 1024 * 1024);
  await swipe(page);
  await expect(page.getByRole('status').filter({ hasText: '마지막' })).toBeVisible();
});

test('두 번 누르면 좋아요, 한 번 누르면 멈춤', async ({ page }) => {
  await page.goto('/c/clip-0004');
  await isPlaying(page, 'clip-0004');
  const muted = (await videoStats(page)).muted;
  if (await page.getByText('눌러서 소리 켜기').isVisible()) {
    await page.locator('.feed-touch').tap({ position: { x: 120, y: 260 } });
    await expect(page.getByText('눌러서 소리 켜기')).toBeHidden();
    expect((await videoStats(page)).muted).toBe(false);
    expect(muted).toBe(true);
  }
  await swipe(page);
  await isPlaying(page, 'clip-0005');
  expect((await videoStats(page)).muted, '켠 소리가 다음 영상에도 이어진다').toBe(false);
  await page.locator('.feed-touch').tap({ position: { x: 120, y: 260 } });
  await page.locator('.feed-touch').tap({ position: { x: 120, y: 260 } });
  await expect(page.getByRole('button', { name: '좋아요' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(500);
  expect((await videoStats(page)).playing).toBe(1);
  await page.locator('.feed-touch').tap({ position: { x: 120, y: 260 } });
  await expect.poll(async () => (await videoStats(page)).playing).toBe(0);
});

test('720p가 멈추면 스스로 480p로 바꾸고, 다 막히면 알려 준다', async ({ page }) => {
  await page.route('**/hi.mp4*', (route) => route.abort());
  await page.goto('/');
  await isPlaying(page, 'lo.mp4');
  await page.unroute('**/hi.mp4*');
  await page.route('**/*.mp4*', (route) => route.abort());
  await page.goto('/c/clip-0010');
  await expect(page.getByText('영상을 불러오지 못했어요.')).toBeVisible({ timeout: 40_000 });
  await page.unroute('**/*.mp4*');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await isPlaying(page, 'clip-0010');
});

test('앨범에서 열고 돌아오면 보던 자리다', async ({ page }) => {
  await page.goto('/grid');
  await expect(page.locator('.thumb').first()).toBeVisible();
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-album.png` });
  await page.evaluate(() => window.scrollTo(0, 6000));
  await page.waitForTimeout(300);
  expect(await page.locator('.thumb').count()).toBeLessThan(80);
  const y = await page.evaluate(() => scrollY);
  const thumb = page.locator('.thumb').nth(20);
  await thumb.click();
  await expect(page).toHaveURL(/\/c\/clip-/);
  await expect.poll(async () => (await videoStats(page)).time).toBeGreaterThan(0);
  await swipe(page);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '뒤로' }).click();
  await expect(page).toHaveURL(/\/grid$/);
  await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThan(400);
  await page.getByPlaceholder('제목, 설명, 날짜로 찾기').fill('영상 299');
  await expect(page.locator('.thumb')).toHaveCount(1);
});

test('추억과 더보기, 어두운 화면', async ({ page }) => {
  await page.goto('/memories');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-memories.png` });
  await page.getByRole('button', { name: /한 달에 한 편/ }).click();
  await expect(page.getByRole('heading', { name: /한 달에 한 편/ })).toBeVisible();
  await page.goto('/more');
  await page.getByRole('switch', { name: /어두운 화면/ }).check();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-more-dark.png` });
});

test('암호로 들어가 올리고, 고치고, 지웠다 되돌린다', async ({ page }) => {
  const name = `새 영상 ${test.info().project.name}-${test.info().repeatEachIndex}-${Date.now()}`;
  await page.goto('/admin');
  await page.getByLabel('암호').fill('wrong-pass');
  await page.getByRole('button', { name: '들어가기' }).click();
  await expect(page.getByRole('alert')).toContainText('맞지 않습니다');
  await page.getByLabel('암호').fill('family-test');
  await page.getByRole('button', { name: '들어가기' }).click();
  await page.locator('input[type=file]').setInputFiles(join(import.meta.dirname, '..', 'test-results', 'data', 'sample.mp4'));
  await page.getByLabel('제목').fill(name);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-upload.png` });
  // 비공개로 올려 함께 도는 다른 테스트의 목록을 바꾸지 않는다.
  await page.getByRole('switch', { name: /누구나 볼 수 있게/ }).uncheck();
  await page.getByRole('button', { name: '1편 올리기' }).click();
  await expect(page.getByText('다 올렸어요')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: '편집' }).click();
  await page.getByPlaceholder('제목, 날짜로 찾기').fill(name);
  await expect.poll(async () => { await page.reload(); await page.getByPlaceholder('제목, 날짜로 찾기').fill(name); return page.locator('.clip-row img').count(); }, { timeout: 30_000 }).toBe(1);
  await page.locator('.clip-row').click();
  await page.getByLabel('제목').fill(`${name} 수정`);
  await page.getByRole('button', { name: '저장' }).click();
  await page.getByPlaceholder('제목, 날짜로 찾기').fill(`${name} 수정`);
  await page.locator('.clip-row').click();
  await page.getByRole('button', { name: '지우기' }).click();
  await page.getByRole('button', { name: '되돌리기' }).click();
  await page.getByPlaceholder('제목, 날짜로 찾기').fill(`${name} 수정`);
  await expect(page.locator('.clip-row')).toHaveCount(1);
  await page.getByRole('tab', { name: '통계' }).click();
  await expect(page.getByText('기기별 재생')).toBeVisible();
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-insights.png`, fullPage: true });
});

test('비공개 영상은 암호 없이 볼 수 없다', async ({ request }) => {
  const boot = (await (await request.get('/api/boot')).json()) as { clips: { isPublic: boolean }[]; admin: boolean };
  expect(boot.admin).toBe(false);
  expect(boot.clips.every((c) => c.isPublic)).toBe(true);
});

test('탭이 죽은 뒤 다시 열면 비정상 종료로 기록한다', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      sessionStorage.setItem('clip.live', JSON.stringify({ session: 'dead', at: Date.now() - 1000, started: Date.now() - 61_000, index: 42, swipes: 40, clipId: 'clip-0042' }));
    }
  });
  const sent: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('/api/t')) sent.push(r.postData() ?? ''); });
  await page.addInitScript(() => { navigator.sendBeacon = () => false; });
  await page.goto('/');
  await expect.poll(() => sent.join(''), { timeout: 20_000 }).toContain('suspected_crash');
  expect(sent.join('')).toContain('"swipes":40');
  expect(sent.join('')).toContain('"step":"first_frame"');
});
