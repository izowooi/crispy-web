#!/bin/zsh
# push된 커밋을 m4-mini에 올린다. 화면은 여기서 만들어 소스맵을 Crashlytics에 올린 뒤 지우고 보낸다.
set -euo pipefail
cd "${0:A:h}/.."
host="${1:-m4-mini}"
export PATH=/opt/homebrew/bin:$PATH
remote_dir="/Volumes/sn850x/git/crispy-web/${PWD:t}"

[[ -z "$(git status --porcelain -- .)" ]] || { echo "커밋하지 않은 변경이 있습니다"; exit 1; }
git fetch -q origin main
[[ -z "$(git log --oneline origin/main..HEAD)" ]] || { echo "push하지 않은 커밋이 있습니다"; exit 1; }

npm run build
if [[ -f .env ]] && grep -q '^FIREBASE_APP_ID=.' .env; then
  app=$(sed -n 's/^FIREBASE_APP_ID=//p' .env); project=$(sed -n 's/^FIREBASE_PROJECT=//p' .env)
  npx -y firebase-tools@latest crashlytics:sourcemap:upload --project "$project" --app "$app" --app-version "$(git rev-parse --short HEAD)" dist \
    || echo "경고: 소스맵을 올리지 못했습니다. Crashlytics 스택이 압축된 채로 보입니다."
fi
find dist -name '*.map' -delete

ssh -o BatchMode=yes "$host" "set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH
if curl -s -m 5 http://127.0.0.1:5150/api/health | grep -q '\"idle\":false'; then echo '영상을 변환하는 중이라 배포하지 않습니다'; exit 1; fi
cd /Volumes/sn850x/git/crispy-web && git pull --ff-only
cd '$remote_dir' && npm ci --no-audit --no-fund"
# 열려 있던 화면이 예전 조각 파일을 찾을 수 있으므로 지우지 않고 덮어쓴다.
rsync -a dist/ "$host:$remote_dir/dist/"
ssh -o BatchMode=yes "$host" "set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:\$PATH
cd '$remote_dir'
pm2 startOrRestart ecosystem.config.cjs --update-env >/dev/null
pm2 save >/dev/null
for i in {1..20}; do curl -fsS http://127.0.0.1:5150/api/health && exit 0; sleep 1; done
exit 1"
