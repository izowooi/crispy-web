# AGENTS.md — live-2d (Layer 3)

상위 Layer 2 지침은 `../AGENTS.md`를 따릅니다. 충돌하면 이 문서를 우선합니다.

## 프로젝트 개요

- **앱 이름**: Nano2D Studio (`live-2d`)
- **역할**: Google **Nano Banana 3** (`gemini-nano-banana-3`)와 OpenAI **GPT-6.3 Astra** (`gpt-6.3-astra`)를 결합해 Live2D 캐릭터와 2D 본(Bone) 리깅 캐릭터를 생성·분해·리깅하고, 실시간 60FPS WebGL2 무대에서 인터랙티브 본 조작, 자연어 AI 모션 연출, 레이어 인스펙션, GIF/PSD/PNG/ZIP 내보내기를 제공하는 웹앱.
- **배포 주소**: `https://live2d.zowoo.uk` (Cloudflare Workers + Static Assets)

## 아키텍처와 규칙

- **프론트엔드 (`src/`)**: Vite 6 + React 19 + TypeScript + Tailwind CSS v4 + WebGL2 커스텀 Live2D/2D LBS 렌더러.
  - 라이트/다크 모드를 지원한다 (`theme` localStorage 키, `index.html` 인라인 FOUC 방지 스크립트, `src/index.css` `@variant dark`).
  - 기본 내장 데모 4종(`astra-star`, `re7-girl`, `re7-pro`, `emerald-dragon`)은 API 키 없이 즉시 체험 가능하다.
  - Live2D 파츠 후처리(`src/engine/partPostProcessor.ts`: 알파 노이즈 제거, 타이트 크롭, 눈 하이라이트/입/양팔 마이크로 분할)와 PSD/GIF/ZIP 내보내기는 브라우저에서 처리한다.
- **공유 AI 엔진 (`server/astra.ts`, `server/nanoBanana.ts`, `server/boneRigger.ts`, `server/promptEnhancer.ts`)**:
  - Web 표준 `fetch`만 사용해 로컬 Express(`server/index.ts`)와 Cloudflare Worker(`worker/index.ts`)가 동일한 로직을 공유한다.
  - **GPT-6.3 Astra (`gpt-6.3-astra`)**: OpenAI Responses API(`/v1/responses`)로 Live2D 아트 디렉팅(`/api/astra-plan`), 정밀 얼굴 랜드마크·헤어 토폴로지 분석(`/api/analyze-landmarks`), 2D 관절 본 리깅(`/api/rig-skeleton`), 실시간 자연어 키프레임 모션 연출(`/api/astra-choreograph`)을 수행한다.
  - **Nano Banana 3 (`gemini-nano-banana-3`)**: Google Gemini Interactions API(`/v1beta/interactions`)로 투명 RGBA 캐릭터 생성, 배경 제거, 4-레이어/개별 파츠 픽셀 정렬 분해(`/api/decompose-native4`, `/api/decompose-part`)를 수행한다.
  - Cloudflare Workers subrequest/timeout 제약을 피하기 위해 Live2D 분해는 클라이언트 오케스트레이션 기반 무상태 엔드포인트(`/api/analyze-landmarks` → `/api/decompose-native4` → 배치 `/api/decompose-part`)를 사용한다.
- **Cloudflare Worker (`worker/index.ts`, `wrangler.jsonc`)**:
  - `assets.run_worker_first: ["/api/*"]`로 정적 데모/프리셋은 CDN에서 즉시 서빙하고 `/api/*`만 Worker가 처리한다.
  - 한국 트래픽의 Gemini API 지역 제한 회피를 위해 `placement: { mode: "targeted", region: "aws:ap-northeast-2" }`를 유지한다.
  - 공개 배포에서는 데모 체험이 자유롭고, AI 생성/리깅/연출은 사용자 BYOK 헤더(`x-gemini-api-key`, `x-openai-api-key`)로 동작한다. 필요 시 서버 Secret(`GEMINI_API_KEY`, `OPENAI_API_KEY`)도 선택적으로 지원한다.
  - `.env.local`, `.dev.vars`, 실제 API 키는 절대 커밋하거나 출력하지 않는다.

## 명령어

```bash
npm install
npm run test       # Astra 6.3 키프레임·파서, 본 리거, Worker API 단위 테스트
npm run typecheck  # 프론트엔드 + Worker TypeScript 검사
npm run build      # typecheck + vite build
npm run dev        # 로컬 Express API(:3005) + Vite(:5175)
npm run deploy     # build + wrangler deploy (m4-mini에서 실행)
```
