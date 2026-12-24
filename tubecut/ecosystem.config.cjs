// m4-mini pm2 설정. 작업 목록이 메모리에 있으므로 인스턴스는 하나만 띄운다.
module.exports = {
  apps: [
    {
      name: 'tubecut',
      cwd: __dirname,
      script: 'server/index.ts',
      interpreter: '/opt/homebrew/bin/node',
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      restart_delay: 3000,
      time: true,
      env: { NODE_ENV: 'production', PORT: '5140', FFMPEG_PATH: '/opt/homebrew/bin/ffmpeg' },
    },
  ],
};
