# AGENTS.md — clipplay-v2 (Layer 3)

상위 Layer 2 지침은 `../AGENTS.md`를 따른다. 충돌하면 이 문서를 우선한다.

## 프로젝트 개요

ClipPlay(`https://clip.zowoo.uk`)는 가족용 세로 동영상 피드다. 누구나 볼 수 있고, 올리기와 편집은 암호를 아는 사람만 한다. `clipplay`를 다시 쓴 것이며, 확인이 끝나면 그 폴더를 대신한다.

```text
React 19 + Vite (dist/, 순수 CSS)
  → Cloudflare 엣지(미디어 캐시) → Tunnel `open`
  → Node(Hono) 127.0.0.1:5150, pm2 `clip`
  → CLIP_DATA_DIR: clip.db(SQLite), originals/, renditions/<id>/{hi,lo}.mp4·{poster,thumb}.jpg, insights/
pm2 `clip-ops`: 매일 06:40 통계·재생 설정 조정, 매주 화요일 09:00 AI 개선(codex exec)
```

## 실행과 검증

```bash
npm install
npm run set-password     # .env에 암호 해시를 쓴다. 없으면 보기만 된다
npm run dev              # API :5150 + Vite :5173
npm run typecheck
npm test                 # 서버·통계·화면 계산. ffmpeg로 만든 영상을 실제로 변환한다
npm run build && npm run test:e2e   # WebKit(아이폰)과 설치된 Chrome(갤럭시). 300편을 끝까지 넘긴다
```

- 서버는 Node 24 이상이 TypeScript를 직접 실행한다. `enum`, 생성자 매개변수 속성은 쓸 수 없고 import에 `.ts`를 붙인다.
- 화면을 고친 뒤 e2e를 돌릴 때는 먼저 `npm run build`를 한다. e2e는 `dist/`를 본다.

## 바꾸기 전에 알아 둘 것

- **`<video>`는 3개뿐이고 새로 만들지 않는다**(`src/feed/engine.ts`). v1은 원본(최대 18Mbps HEVC)을 여러 개 띄워 구형 폰에서 탭이 죽었다. 요소를 돌려쓰면 디코더가 쌓이지 않고 iOS에서 한 번 켠 소리도 이어진다. 비울 때는 `removeAttribute('src')` 뒤에 `load()`까지 부른다.
- **원본을 그대로 내보내지 않는다.** 모두 H.264 720p(`hi`)와 480p(`lo`)로 바꾼다. HEVC는 안드로이드 일부에서 재생되지 않는다.
- Tailwind를 쓰지 않는다. v4는 iOS 16.4 이상이 필요한데 이 앱은 iOS 14부터 맞춘다. `src/`에서 `.at()`, `structuredClone`, `Object.hasOwn`처럼 새 API를 쓰지 않는다.
- 미디어 주소의 `?v=`는 `clips.rev`다. 내용이나 공개 여부가 바뀌면 `rev`를 올린다. 공개 → 비공개로 바꿔도 이미 퍼진 옛 주소는 엣지에 최대 하루 남을 수 있다.
- 비공개 영상은 목록, 파일, 공유 화면, 좋아요에서 모두 404다. 새 경로를 만들면 `is_public` 확인과 테스트를 함께 넣는다.
- 지우기는 목록에서만 뺀다(`deleted_at`). 원본 파일을 지우는 코드는 없다.
- 터널 본문 제한(100MB) 때문에 16MB 조각으로 올린다. 받은 양은 `incoming/` 파일 크기가 원본이라 끊겨도 이어진다.
- 서비스 워커는 `/m/`에 손대지 않는다. Range 요청을 가로채면 Safari 재생이 깨진다.
- 검색 노출을 막아 둔다(`X-Robots-Tag: noindex`). 아이들이 나오는 영상이다.

## 관찰과 자가 개선

- 화면은 같은 내용을 두 곳에 보낸다. Firebase Crashlytics·Performance는 사람이 콘솔에서 보는 용도, `/api/t` → SQLite `events`는 자동 분석용이다. m4-mini에는 Firebase 인증을 두지 않는다.
- 메모리 부족으로 탭이 죽으면 아무 이벤트도 오지 않는다. 화면이 켜진 동안 저장소에 표시를 남기고 다음 방문에서 남은 표시를 `suspected_crash`로 보고한다(`src/lib/telemetry.ts`).
- 자동으로 바뀌는 것은 `shared/tuning.ts`의 네 값뿐이다. 기기군마다 시청 30회·방문 5회가 쌓여야 판단하고, 한 번에 하나만 바꾸고, 나빠지면 되돌린다(`ops/tune.ts`).
- **AI가 만든 코드는 자동으로 배포하지 않는다.** `/api/t`는 누구나 쓸 수 있어 오류 문구에 지시문을 심을 수 있다. codex는 네트워크를 끈 샌드박스에서 소스 사본만 고치고(개인 설정의 MCP·플러그인은 샌드박스 밖에서 돌므로 `codexArgs()`에서 모두 끈다) `insights/<날짜>/{report.md,patch.diff}`를 남긴다. 사람이 읽고 `./scripts/apply-improvement.sh <날짜>`로 적용한다.
- 결과는 화면의 더보기 → 올리기와 편집 → 통계에서 본다. 지금 돌리려면 m4-mini에서 `node ops/index.ts daily` 또는 `weekly`.

## 배포

커밋·push 뒤 `./scripts/deploy.sh`. 화면은 맥북에서 만들어 소스맵을 Crashlytics에 올린 뒤 지우고 보낸다. 변환 중이면 멈춘다. m4-mini의 `.env`가 비밀값의 원본이고, 맥북 `.env`에는 `FIREBASE_PROJECT`·`FIREBASE_APP_ID`만 둔다.

v1에서 새로 올린 영상을 가져오려면 m4-mini에서 `npm run import`. 예전 폴더는 읽기만 하고, 이미 가져온 것은 건너뛴다.

## 고장 났을 때

1. `curl https://clip.zowoo.uk/api/health`, `pm2 logs clip --lines 50 --nostream`.
2. 변환 실패는 편집 화면의 "다시 변환하기". 원인은 `clips.error`에 있다.
3. 암호를 잊었으면 m4-mini에서 `npm run set-password` 뒤 `pm2 restart clip`. 기존 로그인은 모두 풀린다.

## v1(`clipplay`)을 대신하기

사용자가 실제 폰에서 확인하고 말한 뒤에만 한다. 순서를 지킨다.

1. m4-mini에서 `npm run import`를 한 번 더 돌려 그동안 v1에 올라온 영상을 가져온다. 끝에 실패 0을 확인한다.
2. 터널에서 `clipplay.zowoo.uk`를 `http://127.0.0.1:5150`으로 바꾼다. 영상 번호가 같고 `/clip/<id>`를 `/c/<id>`로 넘기므로 예전 공유 주소가 그대로 열린다.
3. m4-mini에서 `pm2 delete clipplay && pm2 save`. 5분마다 되살리려는 LaunchAgent `dev.clipplay.pm2`도 함께 내린다.
4. 저장소에서 `git rm -r clipplay` 뒤 `git mv clipplay-v2 clipplay`. m4-mini에서는 pull한 뒤 Git에 없는 `.env`를 새 폴더로 옮기고 `pm2 delete clip clip-ops`, 이어서 맥북에서 `./scripts/deploy.sh`.
5. L2 표, `PROJECTS.md`, `MACHINES.md`, `routines.json`을 고친다. 예전 미디어 폴더와 R2·Pages 프로젝트는 백업을 확인하고 따로 정한다.
