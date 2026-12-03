# 힐링 "따라 걷기" 설계서 (healing_first_person_plan.md)

작성 2026-11-11 · 설계 Fable(읽기 전용) · 대상: DH Teams 정비실 힐링

## 0. 요구 정리
- 사장 피드백: 아래 버튼 줄에서 골라 누르는 방식이 재미없다. 아무 생각 없이 걷는 느낌을 원함.
- 정정: 꼭 1인칭은 아님. 내 캐릭터가 걷고 낚시하는 걸 보되 그 안에 들어가 있는 느낌 → 3인칭 근접 시점 + 깊이감 + 메뉴 제거.
- 제약: DB 변경 없음, 외부 자산 없음, 새 의존성 지양, 실메모리 1GB PC, 입구·탭·카드 추가 금지, office.tsx·world-art.tsx 수정 금지, 상태메시지 로직 유지.

## 1. 접근 추천
**캐릭터 뒤따라가는 카메라 + 캔버스 2D 의사3D 산책길.** 길이 소실점으로 굽이치며 펼쳐지고 길가 나무·바위가 다가오며 커져 "풍경 속으로 걸어 들어가는" 깊이가 가장 싸게 나온다. 내 캐릭터는 화면 아래 가운데 뒷모습.
- 풍경: `<canvas>` 2D 한 장(하늘 그라데이션, 원경 2겹 패럴랙스, 길 띠 ~40줄, 길가 소품 ~30개).
- 캐릭터: 캔버스 위 SVG(기존 그림체), CSS 애니메이션만.
- 새 npm 의존성 0(three 없음, 추가 안 함).

버린 안: 1인칭 전용(캐릭터 안 보임) / 옆 다층 패럴랙스(지금 2D 와 인상 비슷, 깊이 약함) / three.js 저폴리(gzip 150KB+, WebGL 메모리) / 기존 SVG 확대(평면이라 깊이 없음) / 실사 파노라마·영상(과거 로딩 실패·이질감).

## 2. 체험 정의
### 2.1 기본: 조작 없이 걷기
- 열면 0.6초 페이드 후 바로 걷기. 속도 1.2 m/s, 보폭에 맞춰 카메라 2~3px 흔들림. 길은 완만히 굽고 원경은 굽이 따라 밀림.
- 구도: 발 화면 78%, 지평선 42%, 캐릭터 키 화면 30%.

### 2.2 선택 조작
| 입력 | 동작 |
|---|---|
| 탭/클릭, Space | 멈춤 ↔ 걷기 |
| ← → (좌우 드래그) | 둘러보기 ±25도, 손 떼면 2초 복귀 |
| ↑ ↓ | 속도 0.7 / 1.2 / 3.6 m/s |
| Esc | 닫기(넓게 보기면 먼저 작은 창) |
- 키는 힐링 영역 포커스일 때만, event.code, 입력칸 무시(현 healing-world.tsx 141~165 규칙).
- 안내는 처음 3초 한 줄 흐리게. 상시 버튼 없음.

### 2.3 장소와 전환
- 고리 길: 바닷가 → 낚시터 → 쉼터 마당 → 캠핑장 → 산길 → 눈 숲 → 옥상 → 바닷가. 구간 150m(~2분), 한 바퀴 ~14.5분.
- 경계 ±30m 에서 소품 종류 확률 섞임, 땅·하늘·안개 색 보간. 옥상은 "계단 터널" 6m 로 이음(위험 3).
- 장소 id 는 SceneArtId 그대로. HEALING_SCENES·sceneForWeather·저장 설정 불변.
- 시작 장소: "지금 날씨대로"면 sceneForWeather 구간 시작점, 아니면 고른 장소. 날씨 응답 늦으면 20m 미만 걸었을 때만 부드럽게 이동(soft 규칙 승계).

### 2.4 활동을 메뉴 없이
| 구간 | 자리 | 활동 id |
|---|---|---|
| 낚시터 | 잔교 끝 낚싯대 | fishing |
| 캠핑장 | 모닥불 | campfire |
| 눈 숲 | 눈사람 | snowman |
| 산길 | 쉼터 깃발, 정상 전망대 | hike |
| 옥상 | 난간, 책상, 망원경(밤) | smoke / laptop / stargaze |
| 모든 구간 | 벤치·통나무 | rest |
- 8m 전 감속 → 길가로 비켜 자세. 낚시: 앉아 낚싯대, 찌 까딱. 불멍: 앉음, 불빛 일렁·주황 테. 벤치: 앉아 숨쉬기. 별보기: 고개 듦.
- 활동 중 카메라 1.15배, 느린 좌우 흐름. 45초(산 쉼터 15초) 뒤 다시 걷기.
- 탭/Space: 활동 중 → 일어나 걷기, 걷는 중 → 멈춤, 멈춘 채면 계속 머묾.
- 첫 자리는 구간 시작 18m 뒤 → 장소 골라도 15초 안에 대표 활동.
- 캡션 한 줄만("🎣 낚시 중", 걷기 "🚶 산책"). 정상 배지는 산길 세 번째 자리(전망대). hikeProgress 불필요.

### 2.5 시간·날씨
- weather.isDay·effect 그대로. 밤: 별·달·불빛 번짐. 흐림: 채도↓. 안개: 안개색 진하게·그리는 거리↓.
- 비·눈: 기존 WeatherEffects(healing-effect-rain) 겹침 + 젖은 길 반사·쌓인 눈 색. 선택: 17~19시 노을 duskTint.

### 2.6 소리
- 1차 없음(사무실 도구, 자산 금지). 나중 WebAudio 잡음 "소리 켜기" 토글 자리만.

## 3. UI
### 3.1 없앰
- healing-place.tsx ActivityBar·CompactActivityBar, healing-overlay.tsx sceneChips(209~216), PropLayer, 포털, 상시 안내 문구.
### 3.2 남김/옮김
- 제목줄(장소·날씨·남은 시간·닫기) 그대로.
- 접힌 "설정" 에 도시·쉬는 시간·**시작 장소** select(지금 날씨대로 + 6곳).
- 그림 위: 왼쪽 아래 캡션(data-testid=healing-avatar, data-activity), 오른쪽 아래 "넓게 보기" 아이콘 하나.
### 3.3 compact
- 제목줄 → 16:9 그림 → 설정 접힘. 그림 높이 ≤220px 유지. 캔버스 해상도 표시×min(DPR,1.5), 상한 640×360.
### 3.4 넓게 보기
- 같은 창을 fixed inset-0 로. 새 입구 없음.
- **같은 인스턴스 유지**: 현 healing-overlay.tsx compact/일반 JSX 가지 분리(233~256 vs 258~291) → 한 나무로 합치고 클래스만 변경.
- Esc: 넓게 → 작은 창 → 닫기. 포커스 가두기는 넓게·사무실 모달에서만.
- office.tsx 모달 HealingOverlay(596줄)는 수정 없이 전체 화면 산책.
### 3.5 폰
- compact 폭 맞춤(가로 스크롤 없음). 탭=멈춤, 좌우 드래그=둘러보기, touch-action: pan-y. 닫기 40px.

## 4. 작업 분해
순수 로직은 tests/healing.cjs 방식(transpile+vm, 타입 import 만), npm run test:data 포함.

### U1. 산책길 데이터·상태기계 — 순수 TDD
- src/lib/team/healing-trail.ts: TRAIL, TRAIL_LENGTH, trailStart(sceneId), biomeAt(distance)→{id,next,blend}, TRAIL_SPOTS, nextSpot, stepTrail(state,input,dt)(walking→approaching→activity→leaving→walking, paused), input {toggle, speed:-1|0|1, look:-1|0|1}, state {distance, phase, spotId, phaseTime, speedLevel, look, side} 불변, activityOf(state).
- 시험: 입력 없이 60초 ≈72m / 낚시터 시작 20초 안 fishing / 활동 45초 뒤 walking, 활동 중 toggle → leaving / paused 거리 불변 / biomeAt 149m beach(blend>0,next fishing), 한 바퀴 순환 / 모든 HealingSceneId trailStart, 자리 활동 id ⊂ HEALING_ACTIVITIES / dt 0·음수·큰 값 안전, 자리 안 건너뜀.

### U2. 투영·굽이·팔레트·소품 — 순수 TDD
- src/lib/team/healing-view.ts: project(worldX,z,cam,viewport), curveAt, roadStrips, scatter(chunk,biome)(시드 결정적, 길 위 0), palette(biome,isDay,effect), mixPalette, lerpColor, duskTint(선택), characterLook(avatar,name)(character.tsx 20~22 규칙과 같은 결과).
- 시험: z 가까울수록 y 아래·scale 큼, 지평선 위 안 감 / scatter 결정성·길 위 0·상한 / mixPalette 0·1 끝값, #rrggbb / 구간×낮밤×날씨 5종 정의.

### U3. 캔버스 화가 — trail-painter.ts
- drawTrail(ctx, frame): 하늘 → 원경 2겹 → 길 띠 → 소품(먼 것부터) → 자리 소품 → 안개. 소품은 오프스크린 캐시(종류+팔레트, 상한 24) drawImage. 블록 그림체, 색은 scenes/*.tsx tone() 값 이전.
- 확인: 스샷 구간별 낮 6장 + 밤 캠핑장 + 안개 낚시터. **낚시터 낮/밤 1구간 먼저 사장 확인.**

### U4. 힐링 캐릭터 — healing-character.tsx
- WalkingCharacter 직접 재사용 안 함(이름표·링·상태 점·말풍선, 앉는 자세 없음, office-player testid, 사무실·팀 방 회귀 범위). characterLook 로 같은 사람처럼.
- 자세: walk-back, stand-back, sit-back(손 소품만 다름), walk-side. healing.module.css 키프레임, reduced-motion 끔.

### U5. 산책 컴포넌트 — healing-trail.tsx (HealingWorld 대체)
- props: startScene, jump(nonce,soft), member, isDay, effect, focusRoot, onScene, onActivity.
- <div data-testid=healing-scene role=application tabIndex=0 data-scene data-x data-y data-activity data-paused> 안 canvas + 캐릭터 svg.
- rAF 하나 30fps, 상태 ref, React state 는 구간·활동·멈춤 바뀔 때만. data-x=걸은 거리(m), data-y=0, 0.25초마다 setAttribute.
- 쉼: document.hidden, IntersectionObserver 화면 밖, 멈춤, reduced-motion → rAF 없음. ResizeObserver 로 해상도만.
- 완료: 열자마자 걷고 20초 안 낚시 자세, 탭 멈춤.

### U6. 겉틀 정리 + 브라우저 시험
- healing-overlay.tsx: HealingWorld→HealingTrail, walkRequest/walkTo 삭제, Context {sceneId, activity}, sceneChips 삭제, 설정에 select aria-label="시작 장소", 한 나무 + wide 상태. 상태메시지 effect(170~187)·날씨·타이머·Esc 불변.
- healing-place.tsx: 활동 바 삭제 → 캡션. props 불변(page.tsx 254 수정 없음).
- tests/game-world.cjs:
| 줄 | 지금 | 바꿀 내용 |
|---|---|---|
| 211 | 그림 높이 ≤220 | 유지 |
| 217~222 | 비 → rooftop | 유지 |
| 224~225 | "낚시터" 칩 클릭 | 설정 펼침 → getByLabel("시작 장소").selectOption("fishing") → data-scene fishing |
| 226~227 | healing-activity-fishing 클릭 | 클릭 없이 avatar data-activity=fishing 대기(25초) |
| 228~230 | 스샷 30KB 초과 | 유지 |
| 231~236 | ← 로 beach, 떼면 rest | 삭제 → Space 로 walk, 입력 없이 data-x 증가, Space → data-paused=true 이고 0.5초 data-x 불변 |
| 261~274 | 폰 탭 → data-x 변화 | 탭 → data-paused 토글, 다시 탭 → data-x 증가 |
| 297 | PASS 문구 | 새 흐름 |
- 추가: 넓게 보기 → healing-place 화면 채움 → Esc 작은 창, 상태메시지 유지(재마운트 없음).
- healing-activity-<id> 는 game-world.cjs 만 사용. phone-garage.cjs 는 healing-open 만.

### U7. 옛 2D 세계 삭제 — 사장 확인 뒤
- healing-world.tsx, src/lib/team/healing-world.ts, scenes/* + index.ts. WorldActivityId·SceneArtId 타입 먼저 healing-trail.ts 로. tests/healing.cjs 123줄~끝 삭제, 48줄 주석. module.css .avatar·.prop 정리.
- 완료: grep "healing-world\|scenes/" src tests 0, 빌드·시험 통과.

순서: U1 → U2 → (U3, U4) → U5 → U6 → 사장 시연 → U7.

## 5. 성능·접근성·끄기
| 항목 | 목표 |
|---|---|
| 프레임 | 30fps, 그리기 6ms(노트북)/12ms(폰) 이하 |
| 자동 낮춤 | 2초 평균 40ms 초과 → 소품 절반·거리 축소, 그래도면 20fps |
| 캔버스 | compact 640×360, 넓게 1280×720, DPR 1.5 상한 |
| 메모리 | 캔버스+캐시 8MB, 힙 증가 15MB 이하, WebGL 없음 |
| DOM | 프레임당 React 렌더 0 |
| 번들 | 의존성 0, +800~1000줄, U7 에서 -1,270줄 |
- reduced-motion: 루프 없음, 정지 그림 + 서 있는 캐릭터, 탭 시 15m 앞 0.4초 교차 페이드.
- role=application, aria-label="힐링 산책 (탭하면 멈춤)", 캡션 aria-live off, 포커스 링.
- 끄기: 탭/Space, 탭 숨김·화면 밖 자동 쉼, 닫기·타이머·팀 탭 이동 종료(상태메시지 복원 동일).

## 6. 버릴/남길 코드
- 2D 세계는 U7 에서 삭제(재미없다는 대상, 평면 그림 재사용 불가, 참조만 끊어 되돌리기 쉽게).
- 무수정: healing.ts, character.tsx, office.tsx, world-art.tsx, page.tsx.
- 수정: healing-overlay.tsx, healing-place.tsx, healing.module.css.
- 새로: healing-trail.ts, healing-view.ts, trail-painter.ts, healing-character.tsx, healing-trail.tsx.

## 7. 위험
1. 코드 블록 그림이 밋밋할 수 있음 → U3 낚시터 1구간 먼저 사장 스샷 확인. 나쁘면 옆 패럴랙스로 바꿔도 U1·U4 재사용.
2. 넓게 보기 전환 재마운트 → 위치 초기화·상태메시지 세션 재시작. 한 나무 구조 + U6 단언.
3. 옥상 구간 어색함(비 오면 시작이 옥상, tests/healing.cjs 25줄) → 계단 터널 / 옥상 정원 길 / 비 시작 장소 변경(healing.ts·시험 수정). **사장 결정 필요.**

## 8. 사장 추가 결정 (11-11, 위 2.1·2.2·2.4·3장보다 우선)
- 정비실 탭에 들어가면 힐링 화면이 **처음부터 열려 있음**("힐링 타임" 클릭 불필요). 입구 늘리기 아님 — 기존 힐링 카드 자리를 산책 화면이 차지(U6).
- 조작 기본 = **방향키로 직접 걷기**. 자동 걷기 기본 꺼짐(입력 없으면 서서 풍경).
  - ↑ 앞으로, ↓ 뒤로, ← → 길 위 좌우 이동. 손 떼면 멈춤. 폰은 탭=걷기/멈춤(방향은 탭 위치).
- 장소 들어가기: 길가 갈림길·표지판(🎣 낚시터, 🔥 캠핑장 …) 앞에서 ←/→ 로 걸어 들어가면 자리 도착 → 앉아 활동. ↑/↓ 누르면 일어나 길로 복귀. 아래 장소 칩·활동 버튼 없음.
- stepTrail 입력 {forward, side, tap}, 상태 standing/walking/entering/activity/leaving.
- 옥상: 옥상 정원 길로 그림(비 오면 옥상 시작 유지).
- **상태메시지 주의(U6)**: 화면이 항상 열려 있으므로, 열려 있다는 것만으로 "힐링 중" 상태로 바꾸면 안 됨. 실제 활동 자리에 앉았을 때만 상태 적용, 떠나면 복구(기본값, 사장 이의 시 변경). 타이머(5/10/15분)도 앉은 활동 기준으로 재검토.
- 키 입력은 정비실 화면에 달력·메모 입력칸이 같이 있으므로, 산책 영역에 포커스가 있을 때만 받음(기존 규칙 유지).
