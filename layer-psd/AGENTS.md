# AGENTS.md — layer-psd (Layer 3)

상위 Layer 2 지침은 `../AGENTS.md`를 따릅니다. 충돌하면 이 문서를 우선합니다.

## 프로젝트 개요

- **앱 이름**: LayerD Studio (`layer-psd`)
- **역할**: 이미지를 Gemini Vision(`gemini-4-hydrogen`) + Nano Banana 3(`gemini-nano-banana-3`)로 깊이별 순수 투명(RGBA) 레이어로 분리하고, 3D 깊이 뷰어에서 확인한 뒤 Photoshop `.psd` / PNG ZIP으로 내보내는 웹앱.
- **배포 주소**: `https://layer.zowoo.uk` (Cloudflare Workers + Static Assets + D1)

## 아키텍처와 보안 규칙

- **프론트엔드 (`src/`)**: Vite 6 + React 19 + TypeScript + Tailwind CSS v4.
  - 업로드 이미지 리사이즈(`normalizeSourceImage`)와 추출 레이어 후처리(`processExtractedLayerClient`: `boxSum2d` 알파 노이즈 제거 + 타이트 크롭)는 브라우저 Canvas 2D(`src/utils/imageProcessing.ts`)에서 수행한다. (`sharp` 등 네이티브 Node 모듈을 Worker에 넣지 않는다.)
  - PSD 생성/가져오기는 브라우저에서 `ag-psd`로 처리한다.
- **Cloudflare Worker (`worker/`)**:
  - `wrangler.jsonc`에 `assets.run_worker_first: true`를 설정해 **모든 경로(페이지·정적 파일·`/api/*`)**가 Worker의 패스워드 게이트 세션 검사를 먼저 통과하게 한다.
  - 모든 IP(IPv4/IPv6)에서 접근할 수 있으며, `ACCESS_PASSWORD` Secret을 통과한 사용자에게 HMAC-SHA256 서명된 `HttpOnly; Secure; SameSite=Lax` 쿠키(30일)를 발급한다. `ACCESS_PASSWORD`를 바꾸면 기존 세션은 즉시 무효화된다.
  - `ACCESS_PASSWORD`와 `GEMINI_API_KEY`는 공개 저장소에 절대 커밋하지 않고 Cloudflare Worker Secret으로만 관리한다(로컬 개발은 gitignore된 `.dev.vars`).
  - `ACCESS_PASSWORD`가 비어 있으면 fail-closed(503)로 동작한다.
  - 로그인 브루트포스 방지를 위해 D1 `auth_failures` 테이블로 IP당 15분 10회 실패 시 `429`를 반환한다.
  - 월간 IP별 API 호출 한도(기본 400회, KST `YYYY-MM` 기준)는 Cloudflare D1(`layer-psd`, `monthly_ip_usage` 테이블)에서 원자적으로 증가/차단한다. 카운트 대상은 Gemini 호출 엔드포인트(`/api/analyze`, `/api/extract-layer`, `/api/test-connection`)다.
  - 한국 트래픽의 Gemini API 지역 제한 회피를 위해 `wrangler.jsonc`에 `placement: { mode: "targeted", region: "aws:ap-northeast-2" }`를 유지한다.

## 명령어

```bash
npm install
npm run test          # worker 패스워드 게이트/월간 D1 쿼터 + imageProcessing 단위 테스트
npm run typecheck     # 프론트/워커/테스트 TypeScript 검사
npm run build         # typecheck + vite build
npm run dev           # wrangler dev(:8787) + vite(:5173)
npm run db:migrate    # 원격 D1 마이그레이션 적용
npm run deploy        # build + wrangler deploy
```

## 시크릿 갱신

```bash
wrangler secret put GEMINI_API_KEY
wrangler secret put ACCESS_PASSWORD
```
