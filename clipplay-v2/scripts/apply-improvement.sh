#!/bin/zsh
# 주간 개선 작업이 만든 수정안을 가져와 이 폴더에 적용하고 검사한다. 커밋과 배포는 하지 않는다.
#   ./scripts/apply-improvement.sh 2027-01-05
set -euo pipefail
cd "${0:A:h}/.."
export PATH=/opt/homebrew/bin:$PATH
date="${1:?날짜를 넣으세요 (YYYY-MM-DD)}"
[[ "$date" =~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' ]] || { echo "날짜 형식이 잘못됐습니다"; exit 1; }
[[ -z "$(git status --porcelain -- .)" ]] || { echo "커밋하지 않은 변경이 있습니다"; exit 1; }
dir="${CLIP_REMOTE_DATA:-/Volumes/sn850x/clipplay-v2-data}/insights/$date"
patch=$(mktemp)
trap 'rm -f "$patch"' EXIT
ssh -o BatchMode=yes m4-mini "cat '$dir/report.md'"
if ! ssh -o BatchMode=yes m4-mini "test -s '$dir/patch.diff'"; then echo; echo "이번에는 수정안이 없습니다. 보고서만 있습니다."; exit 0; fi
ssh -o BatchMode=yes m4-mini "cat '$dir/patch.diff'" > "$patch"
git apply --check "$patch"
echo; echo "---- 바뀌는 파일 ----"; git apply --stat "$patch"
read -q "?수정안을 적용할까요? 코드를 먼저 읽어 보세요: ssh m4-mini cat $dir/patch.diff (y/N) " || { echo; exit 0; }
echo
git apply "$patch"
npm run typecheck && npm test
git status --short -- .
echo "확인한 뒤 커밋·push하고 ./scripts/deploy.sh 를 실행하세요. 되돌리려면 git restore . 을 하고 새로 생긴 파일은 지우세요."
