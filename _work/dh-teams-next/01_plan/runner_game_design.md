# 정비실 "방파제 달리기" 미니게임 설계서 (runner_game_design.md)

작성 2026-11-12 · 설계 Fable(읽기 전용, 코드 변경 없음) · 대상: DH Teams 내 정비실 힐링 카드

표시: [확인함] 코드를 직접 읽었거나 계산을 돌려 봄 / [추정] 근거는 있으나 미검증

## 0. 요구 정리
- 쉬는 시간 1~3분용 혼자 하는 끝없는 달리기. 캐릭터가 오른쪽으로 자동 달리고, 틈을 뛰어넘고, 떨어지면 끝. 동전 줍기. 점수 = 거리 + 동전.
- 장르만 참고한 **자체 창작**: 다른 게임의 이름·캐릭터·그림·음악·맵은 쓰지 않는다. 우리 픽셀 캐릭터, 우리 주제(바닷가 → 방파제 → 교각 → 둑마루), 맵은 난수 생성.
- 입구 추가 금지(새 탭·페이지·상시 버튼 없음). 1단계는 DB 없음. office.tsx·world-art.tsx 수정 금지. 게임은 새 파일.

## 1. 결론 (5줄)
1. 힐링 카드 **"설정" 접힘 안에 `산책 / 달리기` 두 칸 토글** 하나만 추가한다. 달리기를 고르면 같은 그림 칸이 게임 화면으로 바뀐다. 넓게 보기는 기존 단추 그대로.
2. 조작은 **하나**: Space 또는 탭. 짧게 = 낮은 점프, 길게 = 높은 점프. 시작·다시 하기·이어 하기도 같은 입력.
3. 게임 규칙은 **순수 모듈 `src/lib/team/runner.ts`**(import 0개, node 시험), 화면은 **얇은 캔버스 컴포넌트** 2개 파일. 기존 파일 수정은 `healing-overlay.tsx` 약 25줄뿐.
4. 맵은 **날짜 시드로 결정적 생성**(오늘은 팀 전원 같은 코스). 생성기와 물리가 같은 계산을 써서 "모든 틈은 그 속도에서 뛰어넘을 수 있다"를 시험으로 고정한다.
5. 최고 기록은 localStorage(1단계). 팀 최고 한 줄(2단계)·와이어(3단계)는 **자리만 마련**하고 나중에.

## 2. 사용자 입장 걸어보기
1. 정비실에 들어온다. 힐링 카드는 지금과 똑같이 산책 화면이다. 새 단추는 보이지 않는다.
2. 카드 아래 "설정"을 편다 → 맨 앞에 `산책 | 달리기`. "달리기"를 누른다.
3. 그림 칸이 방파제 그림으로 바뀌고 내 캐릭터가 출발선에 서 있다. 가운데 흐린 글씨 "탭 또는 Space 로 출발 · 길게 누르면 높이 점프". 아직 아무것도 움직이지 않는다(대기 중엔 그리기 루프도 멈춤).
4. 화면을 탭한다 → 달리기 시작. 처음 150 m 는 평평하고 틈이 좁다(연습 구간). 왼쪽 위에 `거리 132 m · 🪙 3`.
5. 블록 끝에서 탭 → 점프. 조금 늦게 눌러도(0.1초) 뛰어지고, 착지 직전에 미리 눌러도(0.12초) 착지하자마자 뛴다.
6. 300 m 부터 교각, 800 m 부터 둑마루. 점점 빨라지고 틈이 넓어진다. 약 3분이면 최고 속도.
7. 틈에 빠진다 → 물 튀는 그림 0.4초 → `412 m · 🪙 7 · 482점 / 내 최고 655점` + "탭하면 다시". 0.5초 동안은 입력을 안 받아 실수로 바로 재시작되지 않는다.
8. 전화가 와서 다른 탭으로 간다 → 자동 멈춤. 돌아오면 "멈춤 · 탭하면 계속". 저절로 다시 달리지 않는다.
9. 크게 하고 싶으면 기존 넓게 보기 단추(오른쪽 아래). 단추를 누르면 포커스가 옮겨져 자동 멈춤 → 큰 화면에서 탭하면 계속. Esc 는 기존대로 작은 창으로.
10. 설정에서 "산책"을 누르면 걷던 자리 그대로 산책으로 돌아온다(산책은 숨겨 두기만 함).
11. 메모 입력칸에 글을 쓰다가 Space 를 눌러도 게임은 반응하지 않는다(게임 칸에 포커스가 있을 때만 키를 받음).

## 3. 화면·입구
### 3.1 입구 (추천안)
- 위치: `healing-overlay.tsx` 의 `<details>설정</details>` 안 첫 줄. `role="group" aria-label="모드"`, 두 단추 `aria-pressed`. `data-testid="healing-mode-walk" / "healing-mode-run"`.
- 접힘 안이라 상시 노출 아님. 기존 "쉬는 시간 5/10/15분" 단추 묶음과 같은 모양(새 스타일 없음). [확인함: overlay 276~297줄 구조]
- 모드는 **저장하지 않는다**. 정비실은 항상 산책으로 열린다(11-11 사장 결정 "처음부터 산책 화면" 유지). 한 세션 안에서만 유지.
- 설정 안 안내 문구는 모드별로: 달리기일 때 "Space/탭 = 점프 · 길게 = 높이".
- 사무실 모달(office.tsx 가 여는 HealingOverlay)에도 같은 토글이 자동으로 생긴다. office.tsx 는 건드리지 않는다. [확인함: office.tsx 596줄이 HealingOverlay 를 그대로 씀]
- 버린 안: 산책길 표지판으로 들어가기(healing-trail.ts·시험을 건드려야 하고 걸어가야 해서 느림) / 그림 위 상시 칩(상시 버튼 금지에 걸림).

### 3.2 게임 화면 구성
- 그림 칸은 기존 그대로(작은 창 `aspect-video`, 넓게 보기 `fixed inset-0`). 게임은 그 안 `absolute inset-0`.
- 캔버스 1장(배경·발판·동전·물) + 그 위 내 캐릭터 SVG(`HealingCharacter pose="walk-side" facing=1`, 산책과 같은 방식으로 transform 으로만 이동). 캐릭터 그림 파일은 수정 없음.
- 글자는 캔버스가 아니라 DOM: 왼쪽 위 점수 줄(초당 4번 `textContent` 만 갱신, React 재렌더 없음), 가운데 안내/결과 패널(`pointer-events-none`, 결과는 `aria-live="polite"`).
- 기존 날씨 효과(비·눈)·비네트·넓게 보기 단추는 그대로 위에 얹힌다. 왼쪽 아래 캡션은 달리기 중엔 "🏃 달리기 · 이름".
- 상태메시지: 달리기는 **건드리지 않는다**(앉아서 쉬는 활동만 "힐링 중" — 기존 규칙 유지).
- 소리 없음(업무 중, 기존 힐링도 무음).

### 3.3 카메라·크기 (390px 폰 기준)
- 폰 작은 창 = 약 358×201 px [추정: 좌우 여백 16px]. 세로로 보이는 높이 9 m(느릴 때) → 11 m(최고 속도)로 살짝 멀어짐. 캐릭터 키 1.7 m = 38 → 31 px.
- 캐릭터는 화면 왼쪽 22% 고정. 16:9 에서 앞쪽으로 12.5 m(느림, 2.1초 거리) ~ 15.3 m(최고 속도, 1.27초 거리)가 보인다. **"앞이 항상 1초 이상 보인다"를 순수 함수 시험으로 고정**.
- 화면 크기는 보기만 바꾼다. 물리·맵은 화면과 무관(폰과 PC 가 같은 게임 → 나중 팀 기록 공정).
- 캔버스 해상도는 기존 `canvasSize()` 재사용(작은 창 최대 640×360, 넓게 1280×720, DPR 1.5 상한). [확인함: healing-trail.ts 240~251줄]

### 3.4 구역(그림만 다름, 규칙은 같음)
| 거리 | 구역 | 발판 그림 | 발판 길이(초 단위) |
|---|---|---|---|
| 0~300 m | 방파제 | 콘크리트 블록·테트라포드 | 0.9~1.4 |
| 300~800 m | 교각 | 교각 위 상판 조각 | 1.0~1.8 |
| 800 m~ | 둑마루 | 제방 위 길, 틈은 수문·배수구 | 1.4~2.2 |
- 800 m 이후는 500 m 마다 하늘색만 바뀜(낮 → 노을 → 밤 → 낮). 실제 날씨의 낮/밤·비는 기존 효과 그대로.

## 4. 게임 규칙 수치
단위는 m, 초. 고정 간격 STEP = 1/60초. 적분은 `vy -= g·dt; y += vy·dt` 순서.

### 4.1 점프
| 항목 | 값 | 비고 |
|---|---|---|
| 중력 g | 40 m/s² | |
| 점프 초속 v0 | 13 m/s | |
| 길게 누름(끝까지) | 최고 높이 2.01 m, 체공 0.65초(평지) | [확인함: 60Hz 계산] |
| 짧게 탭(1스텝) | 최고 높이 0.48 m, 체공 0.30초 | [확인함] |
| 높이 조절 | 오르는 중 손을 떼면 vy 를 5 m/s 로 깎음(vy>5 일 때만) | 가변 점프 |
| 코요테 타임 | 0.10초 | 발판을 벗어난 뒤에도 점프 인정 |
| 점프 버퍼 | 0.12초 | 착지 전에 누른 입력 기억 |
| 1단 높은 곳(+1.0 m) 착지 체공 | 0.55초 | [확인함] |
| 낮은 곳(−1.5 m) 착지 체공 | 0.75초 | [확인함] |
| 발 폭 | ±0.25 m | 발판 끝에서 조금 관대 |
| 턱 보정 | 발판 윗면보다 0.35 m 이내로 낮으면 올려 줌 | 억울한 벽 충돌 방지 |
- 2단 점프 없음(1단계). 공중에서는 방향 조작 없음.

### 4.2 속도 곡선
- `speedAt(d) = 6 + 6·min(1, d/1500)` m/s → 출발 6, 최고 12(1500 m 부터 고정).
- 죽지 않으면 60초 407 m, 120초 924 m, 180초 1580 m. 최고 속도 도달 173초. [확인함: 계산]
- 난이도 `diff(d) = min(1, d/1500)`.

### 4.3 발판·틈 생성
- `reach(d, dh) = speedAt(d) × airTime(dh)` — 발판 끝에서 길게 뛰었을 때 닿는 수평 거리. `airTime` 은 **물리와 같은 스텝 계산**으로 구한다(공식 따로 쓰지 않음 → 생성기와 물리가 어긋날 수 없음).
- 틈 너비 = `reach × rand(0.30, 0.45 + 0.25·diff)` → 최대 비율 0.45(처음) ~ 0.70(최고 난이도).
  - 예: 출발(6 m/s, 평지 reach 3.9 m) 틈 1.2~1.8 m / 최고(12 m/s, reach 7.8 m) 틈 2.3~5.5 m.
  - 여유 = 최소 30% → 점프를 눌러야 하는 시간 창이 속도와 무관하게 약 0.17~0.36초 + 코요테 0.1초.
  - 최소 틈(0.30×reach ≈ 0.195초 거리)은 탭 점프(0.30초)로도 넘어간다.
- 발판 길이 = `speedAt(d) × rand(구역 최소, 구역 최대)` (3.4 표). 전 구역 최소 0.9초 거리 ≥ 착지 지점(최대 0.55초 거리) + 다시 뛸 여유 0.25초. → 길게 뛰어도 다음 발판을 통째로 넘어가지 않는다.
- 높이: 0~3.0 m, 0.5 m 단위. 다음 발판 높이차 dh ∈ {−1.5 … +1.0}. 범위를 벗어나면 반대 방향으로 뽑음.
- 연습 구간: 첫 발판 20 m(출발 후 약 3.3초 평지), 150 m 까지는 dh = 0, 틈 비율 0.30~0.45 고정.
- 속도는 거리에 따라 늘기만 하므로 발판 끝 속도로 계산한 reach 는 항상 보수적(실제는 같거나 더 멀리 감).

### 4.4 끝나는 조건
- 물 높이 y = −2.5 m 아래로 내려가면 끝(틈에 빠진 뒤 약 0.4초).
- 다음 발판 옆면에 턱 보정(0.35 m)보다 낮게 부딪히면 앞으로 못 가고 떨어짐 → 끝.

### 4.5 동전
- 발판 위 줄: 길이 8 m 이상 발판에 확률 0.6 으로 3~5개, 윗면 +1.0 m, 간격 1.2 m.
- 틈 위 곡선: 확률 0.35 로 3개. "발판 끝에서 길게 뛴 궤적"의 체공 25·50·75% 지점에 놓음 → 잘 뛰면 다 먹음.
- 줍는 반경 0.8 m(캐릭터 몸 가운데 = 발 + 0.85 m 기준).
- 점수 = `floor(거리 m) + 10 × 동전 수`. 동전은 점수 외 효과 없음(1단계).

### 4.6 상태·입력
- 상태: `ready`(대기) → `running` → `over`(끝) / `paused`(멈춤).
- 입력 하나(`held`): 눌림 순간 = ready 면 출발, running 이면 점프(버퍼), paused 면 계속, over 면 0.5초 뒤부터 다시 시작(같은 시드).
- 시드: `dailySeed("YYYY-MM-DD", 서울 시간)` — 오늘은 몇 번을 해도, 누가 해도 같은 코스.

## 5. 코드 구조
### 5.1 파일
| 파일 | 종류 | 내용 | 예상 줄 |
|---|---|---|---|
| `src/lib/team/runner.ts` | 새 파일·순수 | 규칙 전부. import 0개(시험이 파일 하나만 transpile) | ~320 |
| `src/components/team/healing/runner/healing-runner.tsx` | 새 파일 | rAF 루프·입력·멈춤·DOM 글자 | ~220 |
| `src/components/team/healing/runner/runner-painter.ts` | 새 파일 | 캔버스 그리기만 | ~260 |
| `tests/runner.cjs` | 새 파일 | node 시험 (tests/healing.cjs 방식: ts.transpileModule + vm) | |
| `tests/runner-browser.cjs` | 새 파일 | playwright 시험 (tests/game-world.cjs 방식, helpers/game-world-mock.cjs 재사용) | |
| `src/components/team/healing/healing-overlay.tsx` | **수정 ~25줄** | mode 상태, 토글 줄, 산책 숨김, 러너 지연 로드 | |
| `package.json` `test:data`, `scripts/test-browser.cjs` suites | 수정 각 1곳 | 새 시험 등록 | |
- 수정 안 함: office.tsx, world-art.tsx, healing-trail.tsx, trail-painter.ts, healing-character.tsx, healing.ts, healing-trail.ts.
- 재사용(import 만): `canvasSize`(healing-trail.ts), `HealingCharacter`, `healing.module.css` 의 vignette.
- 난수(mulberry32)는 runner.ts 안에 10줄 복사 — healing-view.ts 를 import 하면 node 시험이 파일 두 개를 엮어야 해서.

### 5.2 overlay 연결 방식 (기존 동작 보존)
- `const [mode, setMode] = useState<"walk" | "run">("walk")`.
- 산책은 **언마운트하지 않고** 감싼 div 에 `hidden` 만 건다 → 걷던 위치 유지, 화면 밖이 되어 산책 rAF 는 스스로 멈춤. [확인함: healing-trail.tsx 193줄 `!onScreen` 이면 정지, 227줄 IntersectionObserver]
- 산책의 키 가로채기 방지: 산책은 `focusRoot.current` 안의 Space·방향키를 window 에서 받는다(96~113줄). 달리기 모드에서는 `focusRoot` 에 **항상 null 인 ref** 를 넘긴다 → 산책 쪽 코드는 한 줄도 안 고치고 키를 안 받게 됨. [확인함: 99줄 `focusRoot.current?.contains` 가 거짓이면 return]
- 러너는 `next/dynamic(() => import("./runner/healing-runner"), { ssr: false })` — 달리기를 안 누른 사람은 게임 코드를 내려받지 않는다.
- `data-testid="healing-scene"` 은 산책이 계속 갖고 있다(숨겨져도 DOM 에 있음). 러너는 `runner-scene` 을 쓴다 → 기존 시험 선택자와 충돌 없음.

### 5.3 순수 함수 (runner.ts)
```ts
export const RUNNER = { STEP: 1 / 60, GRAVITY: 40, JUMP_V: 13, CUT_V: 5, COYOTE: 0.10, BUFFER: 0.12,
  V0: 6, V_MAX: 12, RAMP_M: 1500, WATER_Y: -2.5, FOOT_HALF: 0.25, LEDGE: 0.35, COIN_R: 0.8,
  COIN_SCORE: 10, RESTART_LOCK: 0.5, START_RUNWAY: 20, TUTORIAL_M: 150 } as const;

export type RunnerPhase = "ready" | "running" | "paused" | "over";
export type RunnerZone = "breakwater" | "pier" | "levee";
export interface RunnerPlatform { index: number; x: number; length: number; top: number; zone: RunnerZone }
/** kind 는 나중에 "anchor"(와이어 고리) 등을 더할 자리. */
export interface RunnerItem { id: number; kind: "coin"; x: number; y: number }
export interface RunnerLevel { seed: number; rng: number; platforms: readonly RunnerPlatform[]; items: readonly RunnerItem[]; nextId: number }
export interface RunnerState {
  phase: RunnerPhase; level: RunnerLevel; x: number; y: number; vy: number; grounded: boolean;
  coyote: number; buffer: number; held: boolean; coins: number; taken: readonly number[];
  time: number; overFor: number;
}
export interface RunnerInput { held: boolean }
export interface RunnerResult { version: 1; seed: number; dateKey: string; distance: number; coins: number; score: number; durationMs: number }

export function speedAt(distance: number): number;
export function difficultyAt(distance: number): number;
export function zoneAt(distance: number): RunnerZone;
/** 물리와 같은 스텝으로 센 체공 시간. holdSteps 생략 = 끝까지 누름. */
export function airTime(dh: number, holdSteps?: number): number;
export function reachAt(distance: number, dh: number): number;
export function dailySeed(dateKey: string): number;
export function createLevel(seed: number): RunnerLevel;
/** untilX 까지 발판·동전을 이어 붙이고 behindX 뒤는 버린 새 level 을 돌려준다(원본 불변). */
export function extendLevel(level: RunnerLevel, untilX: number, behindX: number): RunnerLevel;
export function initialRunnerState(seed: number): RunnerState;
/** 한 스텝(1/60초). 입력·상태를 바꾸지 않고 새 상태를 돌려준다. */
export function stepRunner(state: RunnerState, input: RunnerInput): RunnerState;
export function pauseRunner(state: RunnerState): RunnerState;
export function runnerScore(state: Pick<RunnerState, "x" | "coins">): number;
export function runnerResult(state: RunnerState, dateKey: string): RunnerResult;
/** 보이는 세로 높이(m)와 px/m. 앞쪽 시야 ≥ 1초를 보장. */
export function runnerView(speed: number, cssWidth: number, cssHeight: number): { pxPerM: number; lookAheadM: number; cameraLeftM: number };
export function loadRunnerBest(): number;                    // localStorage "teams:runner", try/catch, 잘못된 값은 0
export function saveRunnerBest(score: number): number;       // 더 클 때만 저장, 저장 실패해도 throw 안 함
```

### 5.4 컴포넌트 (healing-runner.tsx)
```ts
interface HealingRunnerProps {
  member: Pick<TeamMember, "avatar" | "color" | "name"> | null;
  isDay: boolean; effect: WeatherEffect; wide: boolean;
  /** 판이 끝날 때 1번. 1단계는 안 씀, 2단계 팀 기록이 여기에 붙는다. */
  onResult?: (result: RunnerResult) => void;
}
```
- 루프: rAF + 누적기. 한 프레임에 최대 4스텝, 프레임 간격이 250 ms 를 넘으면 자동 멈춤(뒤늦게 몰아서 계산하지 않음).
- 돌지 않는 때: `ready`·`paused`·`over`(결과 0.4초 연출 뒤) → rAF 자체를 끈다. 달릴 때만 60fps.
- 자동 멈춤: `visibilitychange`(탭 숨김), IntersectionObserver(카드가 화면 밖), 게임 칸 `blur`(포커스 이탈), window `blur`.
- 키: **게임 칸 자체의 `onKeyDown/onKeyUp`** (window 리스너 아님). `event.code === "Space"` 만, `repeat`·Alt/Ctrl/Meta 무시, `preventDefault`(페이지 스크롤 방지). 게임 칸에 포커스가 없으면 애초에 이벤트가 오지 않는다 → 입력칸 키를 뺏을 수 없음.
- 탭: `onPointerDown`(왼쪽 버튼만) = 누름 + 게임 칸에 포커스, `onPointerUp/Cancel/Leave` = 뗌. 달리는 중만 `touch-action: none`(길게 눌러도 스크롤로 취소 안 됨), 그 외엔 `pan-y`(카드 위에서 페이지 스크롤 가능). `onContextMenu` 는 달리는 중 막음(폰 길게 누르기 메뉴).
- 시험용 속성(250 ms 마다): `data-phase`, `data-distance`, `data-coins`, `data-best`, `data-air`.
- `role="application"`, `aria-label="방파제 달리기 (Space 또는 탭으로 점프)"`, `tabIndex=0`, 포커스 링은 산책과 같은 클래스.
- 움직임 줄이기 설정(prefers-reduced-motion): 배경 패럴랙스·화면 흔들림·물 튀김 끔. 게임 자체는 본인이 고른 것이므로 동작.

### 5.5 나중 단계가 붙을 자리 (지금은 만들지 않음)
- 팀 기록: `onResult` + `RunnerResult.dateKey/seed/version`.
- 와이어: `RunnerItem.kind` 에 `"anchor"` 추가, `RunnerState` 에 `swing` 필드 추가, 입력은 그대로 `held` 하나(공중에서 길게 = 걸기)로 갈 수 있게 입력 타입을 객체로 둠.

## 6. 구현 단계 R1~R4
공통: 브라우저 시험은 운영 빌드로(`npm run build` → `npm run test:browser`). dev 서버 금지(USB 에서 멈춤). 무거운 점검은 하나씩.

### R1. 규칙 엔진 (화면 변화 0)
- 만들 것: `runner.ts` 전부(물리·맵 생성·동전·점수·최고 기록 저장), `tests/runner.cjs`, `test:data` 에 등록.
- node 시험:
  1. `airTime(0)`=0.65±0.02, `airTime(1.0)`=0.55±0.02, `airTime(-1.5)`=0.75±0.02, 탭 1스텝 0.30±0.02, 최고 높이 2.0±0.05.
  2. `speedAt`: 0 → 6, 750 → 9, 1500·5000 → 12, 음수·NaN → 6.
  3. **뛰어넘기 보장**: 시드 1~200, 0~3000 m 의 모든 이웃 발판에 대해 `틈 ≤ 0.70 × reachAt(앞 발판 끝, dh)` 그리고 `틈 ≥ 0.30 × reach`, `|dh| ≤ 1.5`, `dh ≤ 1.0`, 높이 0~3, 발판 길이 ≥ 0.9초 거리.
  4. **봇 완주**: 봇 A(발판 마지막 스텝에 길게 점프), 봇 B(끝 0.12초 전에 길게 점프) 둘 다 시드 1~100 에서 3000 m 까지 `over` 가 안 됨. 봇 A 는 틈 위 동전을 전부 먹음.
  5. 입력 없음 → 첫 발판(20 m) 끝에서 떨어져 `over`, 그때 거리 20~24 m.
  6. 결정성: 같은 시드·같은 입력열 → 상태가 완전히 같음. `extendLevel` 을 한 번에 멀리 / 여러 번 나눠 불러도 발판 목록이 같음. 다른 시드 → 다름.
  7. 코요테: 발판을 벗어난 뒤 0.08초에 누르면 점프, 0.15초면 안 됨. 버퍼: 착지 0.10초 전에 누르면 착지 즉시 점프, 0.20초 전이면 안 됨.
  8. 가변 점프: 누른 스텝 수가 늘면 최고 높이가 줄지 않음(단조).
  9. 불변성: `Object.freeze` 한 상태·입력으로 `stepRunner` 를 불러도 throw 없음, 원본 그대로.
  10. 상태 전이: ready+누름 → running / over 는 0.5초 전 누름 무시, 뒤엔 같은 시드로 ready 가 아닌 running 재시작 / paused+누름 → running(그 누름으로 점프하지 않음).
  11. 점수: `runnerScore({x: 412.9, coins: 7})` = 482. 같은 동전 두 번 안 셈.
  12. 최고 기록: 빈 저장소 0, 저장 후 읽힘, 낮은 점수는 덮어쓰지 않음, `"{broken"`·음수·문자열 → 0, `setItem` 이 throw 해도 통과.
  13. `runnerView`: 속도 6·12, 358×201 과 1280×720 에서 `lookAheadM / speed ≥ 1.0`.
  14. `dailySeed("2026-11-12")` 는 고정된 정수, 날짜가 다르면 다름.
- 브라우저: 새 화면 없음 → 기존 `tests/game-world.cjs`·`phone-garage.cjs` 가 그대로 통과(회귀 없음)만 확인.

### R2. 화면 연결 (네모 그림으로 먼저 놀아 보기)
- 만들 것: `healing-runner.tsx`, `runner-painter.ts`(색 네모·동그라미 수준), overlay 토글·지연 로드·산책 숨김, `tests/runner-browser.cjs`, suites 등록.
- 이 단계 끝에 **사장이 직접 해 보고 점프 느낌(4.1 수치)을 확정**한다. 그림은 그 뒤에.
- node 시험: R1 그대로(수치 조정 시 1번·3번·4번이 같이 따라와야 함).
- 브라우저(1600×1100, 정비실 탭):
  1. 처음엔 `runner-scene` 0개, `healing-scene` 보임(기존과 동일).
  2. 설정 펼침 → `healing-mode-run` 클릭 → `runner-scene` 의 `data-phase="ready"`, `healing-scene` 은 DOM 에 있으나 안 보임.
  3. 포커스를 달력 단추에 둔 채 Space → 1초 뒤에도 `data-phase="ready"`.
  4. 메모/상태 입력칸에 "a b" 입력 → 값에 공백이 들어가고 게임은 `ready`.
  5. 게임 칸 클릭 → `running`, `data-distance` 증가. 그대로 두면 8초 안에 `over`, 거리 20~24.
  6. `over` 후 0.6초 기다리고 Space → `running`, 거리 5 미만에서 다시 시작.
  7. Space 를 길게(300 ms) 누름 → `data-air="true"` 가 0.5초 이상 지속 / 짧게(30 ms) → 0.4초 미만.
  8. 달리기 중 산책 쪽 `healing-scene` 의 `data-x` 가 변하지 않음(Space 가 산책으로 새지 않음).
  9. `healing-mode-walk` 클릭 → `runner-scene` 0개, 산책 `data-x` 가 달리기 전 값과 같음, ↑ 키로 다시 걸어짐.
  10. `pageerror` 0건.

### R3. 그림·점수판·폰
- 만들 것: 구역별 발판 그림(픽셀풍, 기존 팔레트 톤), 바다·하늘 2겹 패럴랙스, 동전 반짝임, 물 튀김, 점수 줄·결과 패널·최고 기록 표시, 속도에 따른 카메라, 넓게 보기 대응.
- node 시험: `zoneAt` 경계(299 → breakwater, 300 → pier, 800 → levee), 그리기용 순수 도우미가 있으면 그것(예: 보이는 발판 고르기).
- 브라우저:
  1. 한 판 끝 → 결과 패널에 `m`·`점` 글자, `data-best` > 0. 새로고침 → 달리기 모드 진입 시 `data-best` 가 같은 값.
  2. `healing-wide` 클릭 → `data-wide="true"`, `runner-scene` 이 화면 대부분을 차지, 게임 상태는 `paused`. 탭 → `running`. Esc → 작은 창, `runner-scene` 은 같은 DOM 노드(다시 만들지 않음).
  3. 390×844 화면: 문서 가로 스크롤 없음(`scrollWidth ≤ innerWidth+1`), 설정 토글 단추 높이 ≥ 40px, 게임 칸 탭 → `running`, 길게 누르는 중 페이지가 스크롤되지 않음, `ready` 상태에선 게임 칸 위에서 세로 스크롤이 됨.
  4. 스크린샷 1장을 `artifacts/logs/runner-phone.png` 로 저장하고 크기 > 0.
  5. 날씨 비 모의 응답일 때 `healing-effect-rain` 이 달리기 모드에서도 보임.

### R4. 멈춤·성능·마감
- 만들 것: 자동 멈춤 4종 정리, 움직임 줄이기, 저사양 확인, 접근성 문구, 2·3단계용 자리(`onResult`) 확인.
- node 시험: `pauseRunner` 는 running 만 paused 로, 나머지는 그대로 / paused 동안 `stepRunner` 는 시간·거리를 안 올림.
- 브라우저:
  1. 달리는 중 `document.hidden` 을 true 로 만들고 `visibilitychange` 발생 → `paused`, 1초 뒤 `data-distance` 그대로. 되돌려도 `paused` 유지, 탭해야 `running`.
  2. 달리는 중 페이지 맨 아래로 스크롤(카드가 화면 밖) → `paused`.
  3. 달리는 중 달력 단추에 포커스 → `paused`.
  4. `ready`·`paused`·`over` 상태에서 1초 동안 `requestAnimationFrame` 호출 수 ≤ 2(루프 꺼짐 확인, 페이지에 계수기 주입).
  5. 달리는 2초 동안 프레임 간격 중앙값 ≤ 20 ms(헤드리스 기준, 넉넉한 한계).
  6. `prefers-reduced-motion: reduce` 에뮬레이션에서도 한 판이 시작·종료됨.
  7. 전체 스위트(`test:data`, `test:browser`) 실패 0.

### 나중 단계 (지금 안 함 — 자리만)
- **2단계 팀 최고 한 줄** (사장이 SQL 을 직접 적용한 뒤에만):
  - 표 `runner_scores`: `team_id uuid`(teams 참조, 삭제 시 같이), `member_id uuid`(team_members 참조), `date_key date`, `score int check (score between 0 and 200000)`, `distance int`, `coins int`, `updated_at timestamptz`. 기본키 `(team_id, member_id, date_key)`.
  - RLS 생각: 읽기 = 같은 팀 소속만(기존 팀 소속 확인 함수 재사용 — 정확한 함수 이름은 구현 때 schema-team-memberships.sql 에서 확인 [추정]). 쓰기 = 내 행만, 점수는 올라갈 때만(트리거 또는 `greatest` upsert 함수).
  - 화면: 결과 패널에 "오늘 팀 최고 1,240점 · 홍길동" 한 줄. 표·순위 페이지 없음.
  - 점수는 브라우저가 보내는 값이라 조작 가능 — 소규모 팀 재미용으로 받아들이고 범위 검사만.
- **3단계 와이어**: 5.5 의 자리 사용. 맵 생성에 고리를 넣고 "고리 없이도 넘을 수 있다" 시험은 그대로 유지(와이어는 지름길·보너스).

## 7. 위험·가정
| # | 위험·가정 | 대응 |
|---|---|---|
| 1 | 점프 느낌은 숫자로 확정 못 함. 4.1 값은 계산만 맞춘 것 [확인함: 수치 / 미검증: 손맛] | R2 를 네모 그림으로 먼저 내서 사장이 직접 해 봄. 수치는 `RUNNER` 한 곳, 시험 3·4번이 따라오므로 바꿔도 "넘을 수 있음"은 유지 |
| 2 | 산책을 `hidden` 으로 숨기면 IntersectionObserver 가 꺼 준다고 가정 [추정: 표준 동작, 이 앱에서 미검증] | R2 브라우저 8번(산책 `data-x` 불변)으로 확인. 안 되면 달리기 모드에서 산책을 언마운트(위치는 잃음)로 후퇴 |
| 3 | 폰 작은 창(높이 약 200px)에서 최고 속도 시야 1.27초 — 빠듯할 수 있음 | 넓게 보기 권장 문구는 넣지 않고, R3 에서 실기기로 확인 후 카메라 높이만 조정(물리 불변) |
| 4 | 저사양 PC(실메모리 1GB)에서 60fps 캔버스 | 캔버스 640×360 상한, 달릴 때만 루프, 그림은 사각형·작은 캐시 스프라이트. R4 5번으로 측정 |
| 5 | 폰에서 길게 누르기가 스크롤·메뉴·글자 선택으로 새는 문제 | 달리는 중만 `touch-action: none` + contextmenu 차단 + `select-none`. `pointercancel` 은 "뗌"으로 처리 |
| 6 | 날짜 시드 → 같은 날 코스를 외울 수 있음 | 의도된 재미(팀이 같은 코스로 겨룸). 싫으면 판마다 무작위로 바꾸는 건 한 줄 |
| 7 | 업무 시간 게임 몰입 | 소리 없음, 자동 멈춤, 상태메시지 미변경, 한 판 평균 1~3분 설계. 순위 페이지는 만들지 않음 |
| 8 | overlay 수정이 사무실 모달에도 반영됨(토글 노출) | 의도. 문제면 `compact` 일 때만 토글 표시로 한 줄 제한 |
| 9 | `package.json`·`scripts/test-browser.cjs` 에 시험 등록 1줄씩 필요 | "새 파일만" 원칙의 예외로 명시. 다른 수정 없음 |

## 8. 사장이 정할 것 (최대 3)
1. **입구 위치** — 추천: 설정 접힘 안 `산책 / 달리기` 토글(상시 버튼 없음). 대안: 매번 펴기 귀찮으면 그림 왼쪽 위에 작은 글자 칩 1개(상시 노출이 됨).
2. **게임 이름** — 추천 "방파제 달리기". 대안 "둑마루 달리기".
3. **2단계(팀 최고 한 줄)를 할지** — 하면 SQL 표 1개를 사장이 직접 적용해야 함. 1단계(R1~R4)를 써 본 뒤 결정해도 됨.
