# LayerD Studio (`layer-psd`)

사진이나 이미지를 **Gemini Vision (`gemini-4-hydrogen`) + Nano Banana 3 (`gemini-nano-banana-3`)**로 깊이별 순수 투명(RGBA) 레이어로 분리하고, 인터랙티브 3D 깊이 뷰어에서 확인한 뒤 **Photoshop `.psd`** 또는 PNG ZIP으로 내보내는 웹 스튜디오입니다.

- 배포 주소: `https://layer.zowoo.uk` (암호 게이트 보호)

## 주요 기능

- **자동 / 수동 레이어 분리**: 장면 내 객체를 자동 감지하거나 원하는 개수(2~20개)로 개별 RGBA 레이어를 추출합니다.
- **브라우저 Canvas 2D 전·후처리**: 업로드 리사이즈, `boxSum2d` 알파 노이즈 제거, 타이트 알파 크롭을 브라우저에서 처리합니다.
- **3D 깊이 뷰어 & PSD 내보내기**: 3D 깊이 분해, 2.5D 패럴랙스, 원본 비교 및 `ag-psd` 기반 표준 `.psd` 내보내기/불러오기를 지원합니다.
- **Cloudflare Worker 보안**:
  - 모든 요청(화면 + 정적 자산 + `/api/*`)에 대해 `ACCESS_PASSWORD` Secret 기반 암호 게이트 + HMAC-SHA256 서명 `HttpOnly` 쿠키 인증 적용 (IPv4/IPv6 전체 허용, 브루트포스 방지 D1 15분 10회 제한)
  - Cloudflare D1 기반 IP당 월 400회(KST 월간 리셋) Gemini API 호출 한도 적용

## 로컬 실행

1. 의존성 설치 (Node 22+ 권장):
   ```bash
   npm install
   ```
2. `.env.example`을 참고해 `.dev.vars` 생성 (`GEMINI_API_KEY`, `ACCESS_PASSWORD`).
3. 로컬 D1 마이그레이션 및 실행:
   ```bash
   npm run db:migrate:local
   npm run dev
   ```
   - 프론트엔드: `http://localhost:5173`
   - 로컬 Worker API: `http://127.0.0.1:8787`

## 테스트 및 배포

```bash
npm run test
npm run build
npm run db:migrate
npm run deploy
```

운영 시크릿 등록/변경:
```bash
wrangler secret put GEMINI_API_KEY
wrangler secret put ACCESS_PASSWORD
```
