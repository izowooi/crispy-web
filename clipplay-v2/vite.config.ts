import { execFileSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const build = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
})();

export default defineConfig({
  plugins: [react(), { name: 'build-id', transformIndexHtml: (html) => html.replaceAll('%BUILD%', build) }],
  // 가족이 쓰는 구형 아이폰·갤럭시까지 맞춘다.
  build: { target: ['es2020', 'safari14', 'chrome87'], cssTarget: ['safari14', 'chrome87'], sourcemap: 'hidden' },
  server: { proxy: { '/api': 'http://127.0.0.1:5150', '/m': 'http://127.0.0.1:5150' } },
});
