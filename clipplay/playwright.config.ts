import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results/pw',
  fullyParallel: true,
  workers: 4,
  timeout: 90_000,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5199', serviceWorkers: 'block' },
  webServer: { command: 'node e2e/fixture.ts', url: 'http://127.0.0.1:5199/api/health', reuseExistingServer: true, timeout: 60_000, env: { NODE_NO_WARNINGS: '1' } },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 13'] } },
    // Playwright의 Chromium에는 H.264 디코더가 없어 설치된 Chrome을 쓴다.
    { name: 'galaxy', use: { ...devices['Galaxy S9+'], channel: 'chrome', launchOptions: { args: ['--enable-precise-memory-info'] } } },
  ],
});
