# AGENTS.md — crispy-web (Layer 2)

이 문서는 `crispy-web` 모노레포의 Layer 2 작업 지침입니다.
상위 지침은 `../AGENTS.md`(L1, `$HOME/git/AGENTS.md`)를 따릅니다. 아직 읽지 않았다면 작업 전에 읽습니다. 하위 폴더에 더 구체적인 `AGENTS.md`가 있으면 그 지침을 우선합니다.

이 저장소는 공개해도 되는 웹 프로젝트를 한 곳에서 관리하는 **공개(PUBLIC)** 모노레포입니다. 커밋하는 모든 내용은 누구나 볼 수 있다는 전제로 작업합니다. 대부분의 앱은 Next.js App Router, TypeScript, Tailwind CSS를 기반으로 하고, 일부는 Vite + React나 Cloudflare Workers 단독 구성입니다. Cloudflare Pages/Workers, D1, R2, Supabase, Replicate, Firebase Remote Config, Google OAuth 같은 외부 서비스를 앱별로 조합합니다.

이 문서는 저장소 루트의 공통 작업 지침입니다. 하위 폴더에 별도의 `AGENTS.md`, README, docs, `.claude/skills`, `.codex/`가 있으면 해당 앱에서는 더 구체적인 하위 지침을 우선합니다.

## 계층과 상속

- Layer 1: `$HOME/git/AGENTS.md` — 사용자 전역 개발·안전·Git 정책.
- Layer 2: 이 파일 — `crispy-web` 모노레포 공통 운영 규칙.
- Layer 3: 모노레포의 직속 프로젝트·도메인 폴더에 있는 `AGENTS.md`.
- Layer 4: Layer 3 프로젝트 내부의 더 구체적인 앱·서비스·도구 폴더에 있는 `AGENTS.md`.
- 직속 폴더에 자체 `.git`이 있으면 이 모노레포의 Layer 3이 아니라 별도 Layer 2 저장소로 취급하고 Git 경계를 분리합니다.
- 각 `AGENTS.md`는 바로 위 계층의 `AGENTS.md`를 따르고, 충돌하면 더 가까운 하위 지침을 우선합니다. 로컬 `AGENTS.md`가 없는 폴더는 가장 가까운 상위 지침을 그대로 상속합니다.
- 표준 파일명은 `AGENTS.md`입니다. 단수형 `AGENT.md`는 사용하지 않습니다.
- 각 계층의 `CLAUDE.md`에는 중복 지침을 쓰지 않고 동일 폴더의 `AGENTS.md`를 불러오는 `@AGENTS.md` 한 줄만 둡니다.
- 사슬은 두 가지로 잇습니다. `AGENTS.md`를 둔 폴더에는 `CLAUDE.md`(`@AGENTS.md`)를 반드시 함께 두고(Claude Code용), L3 `AGENTS.md` 첫머리에는 "상위 Layer 2 지침은 `../AGENTS.md`를 따른다"를 적습니다(Codex용). Next.js가 자동으로 넣는 `nextjs-agent-rules` 블록만 있는 파일에도 이 한 줄을 블록 바깥에 추가합니다.
- 점검: `git ls-files '*AGENTS.md' | while read f; do d=$(dirname "$f"); grep -qs '@AGENTS.md' "$d/CLAUDE.md" || echo "끊김: $f"; done`

## 저장소 구조

- 각 직속 폴더는 독립 앱 또는 도메인입니다. 전체 목록은 아래 "프로젝트 목록"이 원본입니다.
- 루트에 공통 `package.json`이나 통합 workspace 스크립트가 없습니다. 작업 전 반드시 대상 앱 디렉터리로 이동해서 그 앱의 `package.json` 스크립트를 사용합니다.
- 각 앱은 자체 `package-lock.json`을 가지고 있으므로 기본 패키지 매니저는 `npm`입니다. 다른 lockfile이 있는 앱이 아니라면 `npm install`, `npm run ...`을 사용합니다.
- `.next`, `out`, `.vercel`, `.wrangler`, `.open-next`, `.pages-out`, 로그, 로컬 worktree, `.playwright-mcp` 등 생성물은 작업 맥락 확인 외에는 수정 대상으로 보지 않습니다.
- 숨김 폴더의 `.claude/`, `.codex/`, `docs/`, `_workspace/`에는 기획, 테스트 기록, 하네스, 운영 결정사항이 들어있는 경우가 많습니다. 구현 전 관련 문서를 먼저 읽습니다. `HANDOFF.md`가 있는 앱(`chess`, `five-in-row`, `dream-girl` 등)은 그것부터 읽습니다.
- 루트 `.github/workflows/`에는 앱 전용 워크플로가 있습니다(현재 `toprest-slack-recommend.yml` — `mama/toprest`). 해당 앱의 스크립트나 경로를 바꾸면 함께 확인합니다.

## 프로젝트 목록

L3 열이 `O`인 폴더는 자체 `AGENTS.md`가 있으니 그것을 먼저 읽습니다. `-`인 폴더는 이 문서와 그 앱의 README·`package.json`을 따릅니다. 주소 열은 공개 서비스 주소만 적습니다.

### AI 이미지·영상 생성

| 폴더 | 무엇 | 스택·배포 | 주소 | L3 |
|---|---|---|---|---|
| `snapmany` | SnapMany — 사진 한 장을 여러 스타일로 변환 | Next.js 15, Pages(next-on-pages) | `snapmany.pages.dev` | O |
| `ductcanvas` | DuctCanvas — GPT Image 이미지 편집 스튜디오 | Next.js 15, Pages(next-on-pages) | `ducttape.pages.dev` | O |
| `curry-shot` | Curry Shot — 게임 일러스트 실사 변환 | Next.js 16, Workers(OpenNext) | - | O |
| `anime-game-real` | Another Take — 애니·게임 이미지 실사화 비교 | Next.js 16, Pages(정적 `out` + `functions/`) | - | - |
| `mojipop` | MojiPop — AI 이모티콘 생성기 | Next.js 15, Pages(next-on-pages) | `mojipop.pages.dev` | - |
| `seedance-studio` | Seedance Studio — AI 비디오 생성 | Next.js 15, Pages(next-on-pages) | `seedkeep.pages.dev` | - |
| `awesome-cut` | awesome-cut — AI 3×3 시네마틱 시퀀스 생성 | Next.js, Pages | `cinecut.pages.dev` | - |
| `redraw` | Redraw — AI 이미지 스타일 변형 | Next.js 16, Pages | `idraw.pages.dev` | - |
| `imgblend` | ImgBlend — Qwen AI 이미지 편집 | Next.js 15, Pages(next-on-pages) | `imgblend.pages.dev` | - |
| `gen-nai` | NovelAI 이미지 생성 체험 (`web`, `queue-worker`, `char-collector`) | Next.js, Pages + Worker | `gennai.pages.dev` | O |
| `gen-nai-s2` | 태그 기반 NovelAI 로컬 이미지 생성기 (`web`, `queue-worker`) | Next.js, 로컬 실행 | - | - |
| `layer-psd` | LayerD Studio — AI 깊이 레이어 분리 & PSD 내보내기 (암호 게이트 보호, D1 월 400회 제한) | Vite + Worker + D1 | `layer.zowoo.uk` | O |
| `live-2d` | Nano2D Studio — Nano Banana 3 × GPT-6.3 Astra AI Live2D & 2D 본 리깅 스튜디오 | Vite + Worker | `live2d.zowoo.uk` | O |
| `localize-cover` | Coverloc — 커버 이미지 텍스트 현지화 (웹 + CLI) | Python | - | - |

### 가족·개인 미디어와 기록

| 폴더 | 무엇 | 스택·배포 | 주소 | L3 |
|---|---|---|---|---|
| `photokeep` | PhotoKeep — 가족 사진 비공개 갤러리 | Next.js 16, Pages + R2 | `photokeep.pages.dev` | O |
| `clipplay` | ClipPlay — 가족용 세로형 동영상 스트리밍 | Next.js 16, Pages + R2 | `clipplay.pages.dev` | O |
| `clipplay-v2` | ClipPlay v2 — 가족용 세로 동영상 피드, 이용 통계로 스스로 개선. 확인 뒤 `clipplay`를 대신한다 | Vite + Node(Hono) + SQLite·ffmpeg, m4-mini(Tunnel) | `clip.zowoo.uk` | O |
| `tubecut` | TubeCut — 유튜브 구간 다운로드 | Vite + Node(Hono) + yt-dlp·ffmpeg, m4-mini(Tunnel) | `cut.zowoo.uk` | O |
| `podplay` | Podplay — AI 기술 문서 팟캐스트 | Next.js 16, Pages + R2 | `podplay.pages.dev` | - |
| `page-share` | PageKeep — 웹 페이지 아카이브 뷰어 | Next.js 15, Pages(next-on-pages) + R2 | `page.zowoo.uk` | O |
| `page-share-ext` | page-share 브라우저 익스텐션 (Chrome·Edge·Opera·Safari) | 익스텐션, Xcode(Safari) | - | O |
| `bookmark` | ZKeep — 나중에 읽을 링크 보관함 (`web`, `android`) | Vite + Worker + D1, Android | `keep.zowoo.uk` | - |
| `menu` | baby-menu — 어린이집 식단 | Next.js 16, Workers(OpenNext) | `bm.zowoo.uk` | - |
| `timenuts` | TimeNuts — 가족 공유 캘린더 | Next.js 16, Supabase | - | - |
| `place-keep` | My Places — 다녀온 장소 지도 기록 (`my-places`) | Next.js, Supabase | - | - |
| `mama` | 판교 맛집 추천 (`toprest`) + Slack 추천 워크플로 | Next.js, Supabase | - | - |
| `mailbox-viewer` | 쿠팡 메일 구매 데이터 소비 통계 대시보드 | Next.js 15, Pages(next-on-pages), Supabase | - | - |
| `co-memo` | Co-memo — 포스트잇 협업 메모 보드 | Next.js 15, Pages(next-on-pages), Supabase | - | - |
| `hero-showcase` | Hero Showcase — 판타지 영웅 카드 갤러리 | Next.js 16, Pages(OpenNext 빌드를 `.pages-out`으로 조립), Supabase | `heroarchive.pages.dev` | O |

### 게임

| 폴더 | 무엇 | 스택·배포 | 주소 | L3 |
|---|---|---|---|---|
| `chess` | 온라인 체스 (사람·AI 대국) | Vite + Worker | `chess.zowoo.uk` | O |
| `five-in-row` | 온라인 오목 (사람·AI 대국), `chess`의 자매 앱 | Vite + Worker | `five.zowoo.uk` | O |
| `infinite-merge` | 인피니티 머지 — 원소 조합 게임 | Next.js 16, Workers(OpenNext) + D1 | `merge.zowoo.uk` | O |
| `dream-girl` | MUSE CUP — 이상형 월드컵 | Vite + React + Worker(`cf deploy`) | `dg.zowoo.uk` | O |
| `snowcraft` | Snowcraft 플래시 게임 복원 (눈싸움) | Vite, Pages | `snowcraft.zowoo.uk` | O |
| `volley-ball` | 피카츄 배구 웹 이식 | JS, Pages | `volley.zowoo.uk` | O |
| `nonogram` | 노노그램 문제지 | Next.js 15, Pages | `nonoi.pages.dev` | - |
| `s5` | 삼국지 5 브라우저 Win32 에뮬레이터의 공개 가능한 부분 (`deploy`, `mac-bundle`) | Node | - | - |

### 유틸리티·기타

| 폴더 | 무엇 | 스택·배포 | 주소 | L3 |
|---|---|---|---|---|
| `landing` | izowooi 랜딩 페이지 (약관·개인정보 처리방침 포함) | Next.js 16, Pages | `izowooi.pages.dev` | - |
| `gen-password` | GenPassword — 암호 생성기 | Next.js 16, Pages | `pw.zowoo.uk` | O |
| `big-five` | Big Five 성격 검사 | Next.js 16, Pages | `big5.zowoo.uk` | O |
| `poll` | 모두의 투표 (익명 투표) | Worker | `poll.zowoo.uk` | - |
| `colorpick` | ColorPick — 이미지 색상 비율 분석 | Next.js 16, Pages | `colorpick.pages.dev` | - |
| `qrcode` | WiFi QR 코드 생성기 (`workers/r2-uploader` 포함) | Next.js 15 | - | - |
| `cooklink` | 기획 문서와 API 점검 스크립트 단계 | Node 스크립트 | - | - |
| `tayo`, `food-keep`, `html-archive` | 기획·조사 문서만 있는 폴더 (코드 없음) | 문서 | - | - |

### 프로젝트를 추가·변경할 때

- 새 프로젝트는 새 저장소가 아니라 이 저장소의 새 직속 폴더로 둡니다. 공개하기 곤란한 것은 이 저장소에 두지 않습니다(L1 "새 작업을 어느 저장소에 둘지").
- 새 폴더에는 `AGENTS.md`(첫머리에 `../AGENTS.md` 참조)와 `CLAUDE.md`(`@AGENTS.md`)를 두고, 위 표에 한 줄을 넣고 L3 열을 `O`로 적습니다.
- 프로젝트 추가·삭제·이름 변경, 배포 주소 변경은 위 표와 워크스페이스의 `../PROJECTS.md`(Git 밖, 커밋하지 않음)를 같은 작업에서 고칩니다.
- 실행·검증·배포 방법이 바뀌면 그 프로젝트의 `AGENTS.md`를 같은 작업에서 고칩니다.

## 기본 작업 방식

1. 먼저 대상 앱을 특정합니다. 사용자가 앱 이름을 말하지 않으면 변경 파일, README, 최근 커밋, 요청 도메인으로 추론하고, 위험하면 짧게 확인합니다.
2. 대상 앱의 `README.md`, `README_EN.md`, `AGENTS.md`, `docs/`, `package.json`을 읽고 로컬 규칙을 파악합니다.
3. 기존 구조와 컴포넌트 패턴을 따릅니다. 불필요한 공통화, 대규모 리팩터링, 앱 간 코드 이동은 피합니다.
4. TDD를 선호합니다. 가능하면 실패하는 테스트를 먼저 추가하거나 기존 테스트로 결함을 재현한 뒤 구현합니다.
5. 변경 후에는 해당 앱의 검증 스크립트를 작은 것부터 실행합니다. 일반적인 순서는 `npm run lint`, `npm run test`, `npm run build`이며, 앱에 있으면 `npm run typecheck`, `npm run pages:build`, `npm run test:e2e`도 실행합니다.
6. UI 변경은 가능하면 로컬 dev server를 띄우고 브라우저/Playwright MCP로 실제 화면을 확인합니다. 반응형, 로딩/에러 상태, 텍스트 오버플로, 주요 사용자 플로우를 봅니다.
7. 검증이 끝나면 결과를 요약하고, 실패한 검증이 있으면 원인과 남은 리스크를 명확히 남깁니다.

## TDD와 검증 기준

- 테스트 프레임워크는 앱마다 다릅니다. `package.json`에 `test` 스크립트가 있는 앱: `snapmany`, `curry-shot`, `anime-game-real`, `redraw`, `photokeep`, `clipplay`, `podplay`, `page-share`, `page-share-ext`, `mailbox-viewer`, `menu`, `big-five`, `poll`, `chess`, `five-in-row`, `infinite-merge`, `dream-girl`, `snowcraft`, `volley-ball`, `tubecut`, `clipplay-v2`. 대부분 Vitest입니다.
- 테스트가 없는 앱이라도 위험한 로직은 테스트 가능한 단위로 분리하고, 가능하면 Vitest/Testing Library 패턴을 도입합니다.
- 단순 UI 문구나 README 수정만으로 전체 빌드가 과도하면 최소 검증을 선택할 수 있지만, 코드 변경에는 빌드를 기본 게이트로 봅니다.
- Cloudflare 배포 대상 앱은 `npm run build`만으로 충분하지 않을 수 있습니다. `pages:build`, `preview`, `deploy` 스크립트가 있으면 Cloudflare 변환 빌드까지 확인하는 것을 선호합니다.
- 실제 외부 API 호출이 필요한 테스트는 비용과 토큰 사용을 고려합니다. 기본은 mock/MSW/fake를 사용하고, live smoke는 사용자가 원했거나 기존 하네스가 요구할 때만 수행합니다.

## Next.js와 Tailwind 규칙

- 대부분 Next.js 15/16, React 19, TypeScript, Tailwind CSS v4입니다. `chess`, `five-in-row`, `dream-girl`, `snowcraft`, `bookmark/web`, `clipplay-v2`는 Next.js가 아니라 Vite 기반이므로 아래 Next.js 규칙 대신 각 앱의 구조를 따릅니다. 일부 오래된 앱은 Tailwind v3, React 18, ESLint 8을 사용합니다. 버전 차이를 가정하지 말고 앱별 `package.json`과 설정을 확인합니다.
- Next.js 최신 버전은 학습된 지식과 다를 수 있습니다. API나 파일 규칙이 애매하면 해당 앱의 `node_modules/next/dist/docs/` 또는 공식 문서를 확인한 뒤 작성합니다.
- App Router를 기본으로 보고, `src/app` 또는 `app` 구조를 따릅니다.
- UI는 Tailwind utility와 기존 컴포넌트 스타일을 우선합니다. 새 디자인 시스템을 만들기보다 앱 안의 버튼, 카드, 탭, 폼, 토큰을 재사용합니다.
- 모바일 화면을 중요하게 봅니다. sticky action, 큰 터치 영역, 텍스트 줄바꿈, 이미지/비디오 비율, loading/error/empty 상태를 확인합니다.

## UI 표준

### 라이트/다크 모드 (필수)

새 웹앱을 만들거나 기존 앱에 UI를 추가할 때는 라이트/다크 모드를 기본으로 포함합니다.

- **기본값: 라이트.** 사용자가 명시적으로 다크 우선이나 시스템 따름을 요청하지 않는 한 라이트가 기본.
- **저장소: localStorage** (`theme` 키, `"light"` 또는 `"dark"`).
- **FOUC 방지**: `layout.tsx`의 `<head>`에 인라인 `<script>`를 넣어 첫 렌더 전에 `dark` 클래스를 적용.
- **Tailwind v4**: `globals.css`에 `@variant dark (&:where(.dark, .dark *));` 선언.
- **Tailwind v3**: `tailwind.config`에 `darkMode: 'class'` 설정.
- **토글 컴포넌트**: `"use client"` 컴포넌트로 `document.documentElement.classList.toggle('dark')` + localStorage 저장.
- 기존 앱에 다크 모드가 없으면 추가를 제안하되, 명시적 요청 없이 단독으로 수정하지는 않는다.

### 색상 토큰 패턴 (Tailwind v4 기준)

| 역할 | 라이트 | 다크 |
|------|--------|------|
| 배경 | `bg-white` | `dark:bg-gray-950` |
| 본문 텍스트 | `text-gray-900` | `dark:text-gray-100` |
| 보조 텍스트 | `text-gray-500` | `dark:text-gray-400` |
| 테두리 | `border-gray-200` | `dark:border-gray-800` |
| 헤더 배경 | (투명/white) | — |
| 테이블 헤더 | `bg-gray-50` | `dark:bg-gray-900` |
| 호버 배경 | `hover:bg-gray-100` | `dark:hover:bg-gray-800` |
| 링크 | `text-blue-600` | `dark:text-blue-400` |

앱별 컬러 팔레트가 있으면 그쪽을 우선합니다.

## Cloudflare, Edge, 배포

- 많은 앱이 Cloudflare Pages 또는 Workers Edge Runtime에 배포됩니다.
- Next.js 앱의 Cloudflare 어댑터는 두 가지가 섞여 있습니다. Next.js 15 계열은 주로 `@cloudflare/next-on-pages`(Pages), Next.js 16 계열의 신규 앱은 `@opennextjs/cloudflare`입니다(`curry-shot`·`infinite-merge`·`menu`는 Workers, `hero-showcase`는 OpenNext 빌드를 Pages로 조립). `out`을 그대로 올리는 정적 Pages 앱(`big-five`, `gen-password`, `anime-game-real` 등)과 Next.js 없이 `wrangler deploy`하는 Worker(`poll`, `chess`, `five-in-row`, `bookmark/web`)도 있고, `dream-girl`은 `cloudflare.config.ts`와 `cf deploy`를 씁니다. 대상 앱의 `package.json`과 `wrangler.*`로 확인하고 다른 쪽의 규칙을 가져오지 않습니다.
- OpenNext 앱은 Next.js 버전 고정 같은 호환성 제약이 있을 수 있습니다. 업그레이드 전 그 앱의 `AGENTS.md`를 확인합니다.
- `wrangler`·`cf` 같은 Cloudflare CLI를 어느 장비에서 실행하는지와 로그인 상태는 L1의 `TOOLING.md`·`MACHINES.md`를 따릅니다. 운영 배포는 L1의 승인 규칙을 따릅니다.
- `@cloudflare/next-on-pages`를 쓰는 앱에서 `src/app/api/**/route.ts`를 만들거나 수정할 때는 보통 다음 선언이 필요합니다.

```ts
export const runtime = "edge";
```

- 단, 앱별 이력이 우선입니다. 예를 들어 특정 앱에서 Next/Cloudflare 호환성 때문에 runtime 선언을 제거한 커밋이 있으면 README, AGENTS, git log를 확인하고 따릅니다.
- Cloudflare Workers 런타임은 Node API, stream lifecycle, `RequestInit.cache`, 파일 시스템 접근에서 제약이 있습니다. Replicate SDK나 fetch wrapper를 수정할 때는 기존 sibling app의 workaround를 먼저 찾습니다.
- `pages:build` 출력 경로는 앱마다 다릅니다. `.vercel/output/static`, `.open-next`, `.pages-out`, `out` 등을 README와 wrangler 설정에서 확인합니다.

## 외부 서비스와 비밀값

- 비밀값은 절대 커밋하지 않습니다. `.env.local`, API token, service role key, OAuth secret, R2 secret, Replicate token, NovelAI token은 서버 전용이어야 합니다.
- 클라이언트에 노출되는 값은 반드시 `NEXT_PUBLIC_*`가 필요한 값인지 확인합니다. `REPLICATE_API_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY`, `GOOGLE_CLIENT_SECRET`, `JWT_SECRET`, R2 secret은 `NEXT_PUBLIC_*`로 만들지 않습니다.
- 예시 환경 파일은 `.env.example` 또는 `.env.local.example`로만 관리합니다. 실제 값이 들어간 파일을 만들거나 수정하지 않습니다.
- 커밋되는 문서와 예제에는 개인 홈 절대경로, 계정 ID, 이메일, Supabase 프로젝트 URL/ref, DB URL, 비공개 엔드포인트(내부 API·터널·관리용 주소)를 넣지 않습니다. 누구나 접속하는 공개 서비스 주소(`chess.zowoo.uk`, `*.pages.dev` 등)는 적어도 됩니다. 로컬 경로는 `$HOME`, `~`, 저장소 상대 경로, `<PLACEHOLDER>`를 사용하고, 서비스 엔드포인트와 토큰은 `"..."` 또는 `<PROJECT_REF>`처럼 가립니다.
- Supabase schema 변경은 코드만 바꾸면 끝나지 않습니다. 필요한 SQL을 명시하고, 배포 전 Supabase Dashboard SQL Editor에서 실행해야 함을 사용자에게 알립니다. 가능하면 migration 미적용 상태에서도 앱이 치명적으로 깨지지 않게 fallback을 둡니다.
- R2 업로드/서빙은 presigned URL, CORS, public URL, metadata JSON 동기화가 자주 얽힙니다. 저장 경로와 metadata 업데이트를 함께 검증합니다.

## AI 생성 앱 패턴

- Replicate/OpenAI/Gemini/NovelAI 관련 토큰은 edge/server route에서만 사용합니다.
- 클라이언트에는 prompt의 민감한 세부나 토큰을 노출하지 않습니다. 스타일 메타데이터와 서버 전용 prompt 파일을 분리하는 패턴을 선호합니다.
- Replicate 기반 앱에서는 `FileOutput` 직렬화, `predictions.create` + polling, 429 `retry_after`, timeout, Cloudflare subrequest 한도를 기존 구현에서 확인합니다.
- 다중 생성 UX는 실패를 전체 실패로 만들지 말고 카드별로 격리하고 재시도할 수 있게 만드는 패턴을 선호합니다.
- 이미지/영상 생성은 비용이 들 수 있으므로 테스트에서는 mock을 우선하고, live smoke 결과는 짧게 기록합니다.

## 커밋과 푸시

- 커밋 메시지는 한국어를 선호합니다. 기술 용어, 라이브러리명, 에러명은 영어를 그대로 써도 됩니다.
- 기존 커밋 스타일은 대체로 `앱이름: 변경 요약`입니다.

```bash
git commit -m "snapmany: 결과 갤러리 재시도 상태 테스트 추가"
git commit -m "gen-nai: 큐 Worker timeout 처리 보강"
```

- 한 작업은 가능하면 작은 단위로 커밋합니다. 스캐폴딩, 기능 구현, 테스트/QA, 배포 수정은 분리하는 것을 선호합니다.
- 코드 변경을 맡았고 사용자가 금지하지 않았다면, 검증 통과 후 커밋과 푸시까지 진행하는 흐름을 선호합니다. 단, 워크트리가 지저분하거나 사용자 변경과 섞여 있으면 먼저 어떤 파일을 포함할지 확인합니다.
- `task-summaries/`(L1 "작업 기록 보관")는 local-only입니다. 공개 저장소이므로 stage·커밋하지 않습니다.
- 커밋 전 `git status --short`를 확인하고, 내가 만든 변경만 stage합니다. 사용자가 만든 미추적/수정 파일을 임의로 되돌리거나 함께 커밋하지 않습니다.

## 워크트리 안전

- 이 저장소에는 작업 중인 폴더와 미추적 파일이 많을 수 있습니다. `git reset --hard`, `git checkout --`, 대량 삭제는 사용자가 명시적으로 요청하지 않는 한 사용하지 않습니다.
- 이미 변경된 파일을 수정해야 하면 먼저 내용을 읽고 사용자 변경을 보존합니다.
- 빌드 산출물, 로그, 디버그 파일, `.next`, `.wrangler`, `.vercel`, `out`은 필요한 경우에도 커밋 대상에서 제외하는 것을 기본으로 합니다.
- 중첩 git 저장소가 있는 폴더가 있을 수 있습니다. 예: 일부 앱 폴더에 `.git`이 보이면 그 앱의 git 경계를 확인한 뒤 작업합니다.

## 문서화

- 새 앱이나 큰 기능을 만들면 README의 로컬 실행, 환경 변수, 배포, 테스트 명령을 같이 갱신합니다.
- 한국어 README를 우선하고, 이미 `README_EN.md`가 있으면 영어 문서도 맞춰 갱신합니다.
- 운영상 중요한 우회책은 코드 주석보다 README, `AGENTS.md`, docs의 결정 기록에 남기는 것을 선호합니다.
- Mermaid 다이어그램과 표를 자주 사용하지만, 문서가 과해져 실제 유지보수 정보를 가리지 않게 합니다.

## 자주 쓰는 명령 패턴

대상 앱에서 실행합니다.

```bash
npm install
npm run dev
npm run lint
npm run test
npm run build
npm run pages:build
npm run preview
```

루트에서 탐색할 때는 빠른 검색을 사용합니다.

```bash
rg "검색어" 앱이름
rg --files 앱이름
git log --oneline -- 앱이름
git status --short
```

## 작업 완료 보고

- 변경한 파일, 실행한 검증, 실패/스킵한 검증과 이유를 짧게 보고합니다.
- UI를 확인했다면 어떤 화면과 주요 플로우를 봤는지 적습니다.
- 배포나 live smoke를 수행했다면 URL, 명령, 결과를 남깁니다.
