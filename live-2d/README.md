# Nano2D Studio — Nano Banana 3 × GPT-6.3 Astra Live2D 스튜디오

**Google Nano Banana 3**(`gemini-nano-banana-3`)와 **OpenAI GPT-6.3 Astra**(`gpt-6.3-astra`)를 결합해 누구나 프롬프트 몇 줄 또는 이미지 업로드만으로 **Live2D 캐릭터**와 **2D 본(Bone) 리깅 캐릭터**를 만들고, 실시간 60FPS WebGL2 무대에서 AI 모션 연출과 관절 조작을 체험한 뒤 **GIF / PSD / PNG / ZIP**으로 내보낼 수 있는 웹앱입니다.

- 공개 데모: `https://live2d.zowoo.uk` (API 키 없이 4종 데모 즉시 체험 가능)

## 듀얼 AI 파이프라인 (Nano Banana 3 × GPT-6.3 Astra)

| 역할 | 담당 모델 | 수행 기능 |
|---|---|---|
| **아트 디렉팅 & 시그니처 모션 설계** | **GPT-6.3 Astra** (`gpt-6.3-astra`) | 한국어 아이디어를 Live2D 최적화 영문 프롬프트로 확장하고 캐릭터 성격에 맞는 키프레임 모션 3종을 자동 작성 |
| **투명 RGBA 생성 & 파츠 분해** | **Nano Banana 3** (`gemini-nano-banana-3`) | 순수 투명 배경 일러스트 생성, 배경 제거, 30+ Live2D 레이어(얼굴·속눈썹·동공·트윈테일·양팔 등) 픽셀 정렬 분해 |
| **정밀 비전 랜드마크 & 2D 본 배치** | **GPT-6.3 Astra** (Gemini Vision 폴백) | 눈·입·눈썹·헤어 루트 좌표 정밀 측정, 캐릭터별 파츠 분리 큐 생성, 크리처/전신 2D 관절 본 자동 배치 |
| **실시간 자연어 AI 모션 연출** | **GPT-6.3 Astra** (`gpt-6.3-astra`) | 스튜디오에서 한국어 문장 한 줄로 Live2D 키프레임 연기를 즉시 생성해 60FPS 재생 및 GIF 녹화 |

## 내장 인터랙티브 데모 (키 없이 즉시 체험)

1. **아스트라 스타라이트 (`astra-star`)** — GPT-6.3 Astra 아트 디렉팅·비전 랜드마크·시그니처 모션 + Nano Banana 3 정밀 RGBA 분해로 제작한 최신 Live2D 쇼케이스
2. **미소녀 Live2D (`re7-girl`)** — 34+ 레이어 Live2D 캐릭터 데모
3. **프로 Live2D (`re7-pro`)** — 페인터리 일러스트 기반 Live2D 데모
4. **에메랄드 드래곤 (`emerald-dragon`)** — 2D WebGL2 선형 블렌드 스키닝(LBS) 본 드래그 & IK 데모

## 주요 기능

- **실시간 60FPS WebGL2 Live2D / 2D 본 무대**: 4×4 큐빅 베지어 메쉬 변형, 스텐실 눈동자 클리핑, 다단 진자 머리카락·양팔 물리, 마우스 시선 추적, 본 드래그/보정
- **GPT-6.3 Astra AI 모션 연출**: 스튜디오 오른쪽 패널에서 자연어로 새 표정·연기를 생성해 즉시 재생
- **Live2D 레이어 인스펙터**: 분리된 모든 RGBA 파츠를 목록에서 호버 강조·표시 토글하며 메시 와이어프레임 확인
- **내보내기**: 움직이는 루프 `.gif`, 포토샵/Live2D Cubism 호환 레이어 `.psd`, 투명 `.png`, 프로젝트 `.zip`
- **라이트 / 다크 모드**: 헤더 토글 및 `localStorage` 저장

## 로컬 실행 & 검증

```bash
npm install
npm run dev        # Express API(:3005) + Vite(:5175)
npm run test       # 단위 테스트
npm run typecheck  # 프론트 + Worker TypeScript 검사
npm run build      # 프로덕션 빌드
```

- 로컬 개발 시 `.env.local`(gitignored)의 `GEMINI_API_KEY`, `OPENAI_API_KEY`(또는 `OPEN_AI_API_KEY`)를 자동 로드하며, 웹 UI 오른쪽 위 **API 키** 버튼(BYOK)에서도 직접 입력·테스트할 수 있습니다.

## Cloudflare Workers 배포

`wrangler.jsonc`로 `https://live2d.zowoo.uk`에 Cloudflare Workers + Static Assets로 배포합니다.

```bash
npm run deploy
```
