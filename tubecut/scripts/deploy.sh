#!/bin/zsh
# push된 main을 m4-mini에 pull하고 tubecut만 다시 시작한다. 자르는 중인 작업이 있으면 멈춘다.
set -euo pipefail
ssh -o BatchMode=yes "${1:-m4-mini}" 'set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH
if curl -s -m 5 http://127.0.0.1:5140/api/health | grep -q "\"idle\":false"; then echo "작업 중이라 배포하지 않습니다"; exit 1; fi
cd /Volumes/sn850x/git/crispy-web
git pull --ff-only
cd tubecut
npm ci --no-audit --no-fund
npm run setup
npm run build
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save
for i in {1..20}; do curl -fsS http://127.0.0.1:5140/api/health && exit 0; sleep 1; done
exit 1'
