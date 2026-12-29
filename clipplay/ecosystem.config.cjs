// m4-mini pm2 설정. 변환 대기열과 요청 제한이 프로세스 안에 있으므로 인스턴스는 하나만 띄운다.
// 비밀값과 데이터 경로는 이 폴더의 .env(미추적)에서 읽는다.
const common = {
  cwd: __dirname, interpreter: '/opt/homebrew/bin/node', exec_mode: 'fork', instances: 1, autorestart: true, restart_delay: 3000, merge_logs: true,
  env: { NODE_ENV: 'production', NODE_NO_WARNINGS: '1', PORT: '5150', FFMPEG_PATH: '/opt/homebrew/bin/ffmpeg', FFPROBE_PATH: '/opt/homebrew/bin/ffprobe' },
};
module.exports = {
  apps: [
    { ...common, name: 'clip', script: 'server/index.ts', time: true },
    { ...common, name: 'clip-ops', script: 'ops/index.ts' },
  ],
};
