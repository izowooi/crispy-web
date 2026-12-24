# AGENTS.md — tubecut (Layer 3)

상위 Layer 2 지침은 `../AGENTS.md`를 따른다. 충돌하면 이 문서를 우선한다.

## 프로젝트 개요

TubeCut(`https://cut.zowoo.uk`)은 유튜브 주소와 시작·끝 시간을 받아 그 구간만 MP4·MP3·M4A로 내려 주는 웹앱이다. 시작만, 끝만, 둘 다 넣을 수 있다.

Worker가 아니라 `m4-mini`에서 돈다. yt-dlp와 ffmpeg를 실행해야 하고, 유튜브가 데이터센터 IP를 자주 막기 때문이다.

```text
React 19 + Vite + Tailwind v4 (dist/)
  → Cloudflare Access(집 IP 통과 + 소유자 Google 계정) → Tunnel `open`
  → Node(Hono) 127.0.0.1:5140, pm2 `tubecut`
  → yt-dlp(.venv)로 스트림 주소 조회 → ffmpeg가 필요한 구간만 받아 자름 → work/ (6시간 보관)
```

## 실행과 검증

```bash
npm install && npm run setup   # .venv에 yt-dlp 설치 (python3.12 필요)
npm run dev                    # API :5140 + Vite :5173
npm test                       # ffmpeg로 만든 영상을 실제로 잘라 첫 프레임까지 비교한다
npm run build
npm run start                  # dist/를 함께 서빙
```

- 서버는 Node 24 이상이 TypeScript를 직접 실행한다. `enum`, 생성자 매개변수 속성처럼 지워지지 않는 문법은 쓸 수 없고 import에 `.ts`를 붙인다.
- 환경변수는 모두 선택이다: `PORT`, `FFMPEG_PATH`, `TUBECUT_WORK_DIR`, `TUBECUT_CONCURRENCY`, `TUBECUT_MAX_CLIP_SECONDS`, `TUBECUT_FILE_TTL_HOURS`, `TUBECUT_MIN_FREE_GB`(기본 20). 비밀값은 없다.

## 주요 경로

- `shared/`: 서버와 화면이 함께 쓰는 시간 해석, 주소 해석, 타입.
- `server/youtube.ts`: yt-dlp 호출, 30분 캐시, 오류 문구, 자동 업데이트.
- `server/formats.ts`: 스트림 선택과 ffmpeg 인자. `server/jobs.ts`: 대기열·재시도·보관. `server/app.ts`: HTTP.
- `src/`: 화면. `Player.tsx`는 YouTube IFrame Player API를 쓴다.

## 바꾸기 전에 알아 둘 것

- **`-request_size`를 빼지 않는다.** ffmpeg가 끝이 열린 요청으로 받으면 유튜브가 0.8MB/s 수준으로 늦춘다. 10MB씩 나누면 40MB/s 이상이 나왔다(2026-12-24 실측). ffmpeg 8.1부터 있는 옵션이며, 없는 장비에서는 경고를 남기고 느리게 동작한다.
- **입력 주소를 yt-dlp에 그대로 넘기지 않는다.** 영상 ID만 꺼내 주소를 다시 만든다. 그러지 않으면 내부망 주소를 조회하게 만들 수 있다.
- "정확하게"는 libx264로 다시 인코딩한다. m4-mini에서 VideoToolbox보다 2배 이상 빠르고 SSIM도 높았다. "원본 그대로"는 앞 키프레임부터 담고 edit list로 가리므로 재생 앱에 따라 시작점이 앞당겨진다.
- HDR 스트림은 고르지 않는다. 톤매핑 없이 8비트로 바꾸면 색이 바랜다.
- 작업은 `POST /api/jobs` → 폴링 → `GET …/file`로 나눈다. 한 요청으로 묶으면 Cloudflare의 응답 시간 제한에 걸린다.
- 작업 목록은 메모리에만 있다. 재시작하면 `work/`를 비운다. pm2는 단일 인스턴스를 유지한다.
- 집 IP는 로그인 없이 통과하므로 상태를 바꾸는 요청에 `X-TubeCut` 헤더를 요구해 다른 사이트의 요청을 막는다.
- 스트림 주소에는 접속 IP가 들어 있다. 로그와 fixture에 남기지 않는다.

## 배포

커밋·push 뒤 `./scripts/deploy.sh`. m4-mini에서 pull, 설치, 빌드, `tubecut` 재시작까지 하고, 자르는 중인 작업이 있으면 멈춘다. 접근 범위는 Cloudflare Zero Trust의 Access 앱 `TubeCut`에서 바꾼다.

## 고장 났을 때

1. `pm2 logs tubecut --lines 50 --nostream`에서 `[yt-dlp]`, `[job …]` 줄을 본다.
2. 대부분 유튜브 변경 때문이다. 서버가 하루 한 번 작업이 없을 때 yt-dlp를 올린다. 바로 올리려면 m4-mini에서 `npm run setup`(재시작 불필요).
3. `/api/health`는 yt-dlp 버전, `requestSize`, `idle`을 돌려준다.
