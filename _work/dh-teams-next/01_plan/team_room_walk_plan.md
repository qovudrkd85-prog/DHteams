# 팀 방 걷기 · 과업 목록 위로 · 안 쓰는 파일 정리 — 설계서

작성 2026-11-11 · 설계만 함(코드 수정·빌드·시험 실행 안 함) · 확인 안 한 것은 [추정]

결국 원하는 것: (A) 팀 방 미니뷰에서 내 캐릭터가 조금 걸어 다닌다 (B) 과업 목록이 오른쪽 열 맨 위 (C) 안 쓰는 코드·사진 정리.

---

## 1. 현재 구조 (직접 읽어 확인)

| 무엇 | 파일:줄 | 내용 |
|---|---|---|
| 미니뷰 | `src/components/team/team-room.tsx:30-181` | 책상·이름표만 그림. **캐릭터를 안 그림**, 키·클릭 연결 없음. 29줄 주석 "sit/stand only" |
| 걷기 엔진(이미 있음) | `src/lib/team/use-office-presence.ts:52-303` | 미니뷰가 이미 이 훅을 씀(team-room.tsx:42). 방향키 걷기 `onKeyDown/onKeyUp`(167-182), `startDirection`(158), 가구 충돌 `blocked`(27), 벽 `bounded`(22), 앉기 `sit`(184), 일어나기 `stand`(116)가 **전부 들어 있음**. 미니뷰가 연결만 안 했을 뿐 |
| 캐릭터 그림 | `src/components/team/character.tsx:17` `WalkingCharacter` | 힐링 세계(healing-world.tsx:261)와 큰 오피스(office.tsx:585-589)가 같이 씀 |
| 탭 이동 방식 | `healing/healing-world.tsx:226-235` | 누른 화면 좌표 → `getScreenCTM().inverse()` → 목표점. 걷기 계산은 `lib/team/healing-world.ts:267 walkToward` |
| 큰 오피스의 키 연결 본보기 | `office.tsx:547-553` | `tabIndex={0}` + `onKeyDown={game.onKeyDown}` (수정 금지 파일, 읽기만) |
| 오른쪽 열 | `src/app/page.tsx:245-363` | 순서: 팀 방(251) → 우리 팀 `TeamPanel`(256) → [정비실 탭이면 `HealingCard`(259)] → 과업 목록(260-351, 목록 높이 `max-h-[640px]` 288줄) → 안내 카드(352-362) |
| 폰 폭 | `page.tsx:227` | `lg` 미만은 한 줄: 달력 → 오른쪽 열 순서 그대로 |

중요한 사실 3개
1. 훅은 걷는 동안 내 위치를 **이미 서버에 저장**한다(1초에 1번 + 멈출 때 1번, 72-104줄). 다른 팀원 위치도 3초마다 이미 받아 온다(288줄).
2. 걸으면 자동으로 일어난다(`startDirection` 161줄), 앉으면 걷기가 멈춘다(`sit` 190줄). 새로 만들 규칙이 없다.
3. 화면 갱신 루프(rAF)는 **키를 누르는 동안에만** 돈다(135줄에서 스스로 멈춤). 탭이 가려지면 멈춤(227줄).

힐링 세계의 `walkToward`/`stepCharacter` 는 "걸을 수 있는 바닥 사각형" 지도(`WorldMap`)가 필요하다. 팀 방은 "가구를 피하는" 방식이라 지도 모양이 다르다. 그래서 **걷기 계산은 팀 방 훅 것을 쓰고, 힐링 세계에서는 캐릭터 그림과 탭 좌표 변환 방식만 가져온다.** 속도도 훅 값(160) 그대로 둔다(힐링 240은 큰 세계용).

---

## 2. 목표 화면

PC (오른쪽 열 360px)
```
┌─ 달력 (왼쪽, 넓게) ──────────┐  ┌─ 과업 목록        12 ─┐  ← 맨 위
│                              │  │ [검색]                │
│                              │  │ 01 OO천 기본계획  D-3 │
│                              │  │ 02 ...        (스크롤)│
│                              │  │ + 새 과업 만들기      │
│                              │  └───────────────────────┘
│                              │  ┌─ 팀 방      3명 접속 ─┐
│                              │  │ [나][김OO][박OO]      │
│                              │  │ ┌───────────────────┐ │
│                              │  │ │ 🪑   🪑   🪑   🪑 │ │
│                              │  │ │      🧍← 나(걷기) │ │  누르면 그곳으로,
│                              │  │ └───────────────────┘ │  방향키로도 걷기
│                              │  │ 방을 누르거나 방향키로 걸어요 (작은 글씨)
│                              │  │ [자리에 앉기]         │
│                              │  └───────────────────────┘
│                              │  ┌─ 우리 팀(출근·상태) ──┐
└──────────────────────────────┘  └─ 안내 카드 ───────────┘
```

폰 (한 줄)
```
[우리 팀 방 | 내 정비실]
달력
과업 목록 (목록 높이 낮게, 안에서 스크롤)
팀 방 (누르면 걷기. 손가락으로 끌면 페이지 스크롤 그대로)
우리 팀(출근·상태)
안내 카드
```
정비실 탭: 과업 목록 → 힐링 카드 → 안내 카드 (같은 원칙).

새 단추·새 탭 없음. 방향 단추(십자키)도 넣지 않는다.

---

## 3. A — 걷기 규칙 (정한 것)

| 항목 | 결정 | 근거 |
|---|---|---|
| PC 방향키 | 방 그림에 포커스 있을 때만. 방을 누르거나 Tab 으로 포커스 | 훅 `onKeyDown` 168줄이 `event.target === currentTarget` 일 때만 받고 그때만 `preventDefault` → 포커스 밖에서는 페이지 스크롤 그대로 |
| PC·폰 누르기 | 누른 곳으로 걸어감. `pointerdown` 이 아니라 **`click`** 으로 받음 | 폰에서 방 위를 끌어 스크롤할 때 걷지 않게. `touch-none` 을 걸지 않는다(걸면 폰에서 방 위로 스크롤이 막힘) |
| 벽·책상 | 훅 것 그대로: 벽 여백 `bounded`, 가구 `blocked`(책상 62×28 + 발 여유) | 새 충돌 코드 0줄 |
| 막힌 곳을 누름 | 갈 수 있는 데까지 가고 멈춤(한 프레임 안 움직이면 목표 지움) | healing-world.tsx:181 과 같은 규칙 |
| 앉기 ↔ 걷기 | 앉은 채 방향키·누르기 → 일어나서 걷기. 걷는 중 [자리에 앉기] → 걷기 멈추고 앉음 | 훅 161·190줄. 단추 글자는 지금처럼 앉음 여부로 바뀜 |
| 저장 중·불러오는 중 | 걷기 안 됨 | 훅 `paused`(team-room.tsx:42) |
| 다른 팀원 | 서 있는 팀원도 그린다(오늘 출근한 사람만, `livePeers` team-room.tsx:124). 위치는 3초마다 바뀜 | 이미 받아 오는 자료. → 사장 결정 1 |
| 서버 저장 | 훅이 하던 대로 둔다(끄는 선택지를 새로 만들지 않음) | 앉기가 이미 같은 길로 저장됨. 끄려면 훅에 옵션을 새로 넣어야 해서 코드가 는다 |
| 접근성 | 방 그림 칸: `tabIndex={0}`, `role="group"`, `aria-label="팀 방. 방향키로 걷기"`, 포커스 테두리 보이게. Esc 로 포커스 빠짐. 안쪽 svg 의 `role="img"` 설명은 유지 | 큰 오피스(office.tsx:547)와 같은 방식 |
| 성능 | 항상 도는 루프 없음. 걷는 동안만 rAF, 도착·막힘·탭 가림·포커스 잃음 때 멈춤. 다른 탭(정비실)으로 가면 미니뷰가 내려감(page.tsx:249) | "화면에 보일 때만" 조건을 이미 만족 → IntersectionObserver 는 넣지 않는다 |
| 크기 | 캐릭터를 방 크기에 맞춰 키움(확대 값 1개, 화면 캡처 보고 정함) | 방이 1600폭이면 360px 열에서 캐릭터가 20px 안팎으로 작다 [추정: 방 실제 크기 미확인] |

---

## 4. 작업 단위

### W1 — 훅에 "그곳으로 걷기" 추가
- 파일: `src/lib/team/use-office-presence.ts` (office.tsx 아님. 기존 반환값은 그대로, `walkTo` 하나만 추가)
- 할 일: 목표점 ref 추가. `animate`(132-156)에서 누른 키가 없고 목표가 있으면 목표 방향으로 같은 속도·같은 충돌 규칙으로 이동. 도착하거나 한 프레임 안 움직이면 목표 지우고 `stopMovement`. `walkTo(point)` 는 `startDirection` 과 같은 문(일시정지·모달·탭 가림)을 지키고 앉아 있으면 `stand()`. `stopMovement`·`sit`·방향키 입력 때 목표 지움.
- 완료 기준: 큰 오피스 동작 변화 없음(기존 시험 그대로 통과). W3 단언으로 확인.
- 대안(훅도 건드리면 안 될 때): `team-room.tsx` 에서 목표 방향을 `startDirection`/`stopMovement` 로 흉내. 저장 호출이 늘어 권하지 않음.

### W2 — 미니뷰에 캐릭터·키·누르기 연결
- 파일: `src/components/team/team-room.tsx` 만
- 할 일
  1. 방 그림 칸(147줄 div)에 `tabIndex`, `role`, `aria-label`, `onKeyDown={game.onKeyDown}`, `onKeyUp={game.onKeyUp}`, Esc → blur.
  2. svg `onClick`: `getScreenCTM().inverse()` 로 방 좌표를 구해 `game.walkTo` (healing-world.tsx:229-232 와 같은 계산), 칸에 포커스(`preventScroll`).
  3. 책상 뒤에 `WalkingCharacter` 그리기: 내가 서 있으면 나(`own moving={game.moving}`), 서 있는 `livePeers`(결정 1). office.tsx:585-589 와 같은 조건. 겉에 `data-testid="team-room-me"`.
  4. 단추 위 작은 안내 글 1줄. 29줄 주석 고침.
- 완료 기준: W3.

### W3 — 시험 (`tests/game-world.cjs`, 팀 방 앉기 구간 36-61줄 뒤에 추가)
- 서 있을 때 `team-room-me` 가 보이고 `data-x` 가 있다.
- 방 칸에 포커스 → ArrowRight 누르고 있으면 `data-x` 가 커진다. 그동안 `window.scrollY` 는 그대로.
- 포커스가 검색창에 있을 때 ArrowRight → `data-x` 안 변함.
- 방의 빈 바닥을 클릭 → `data-x`/`data-y` 가 바뀐다. 책상 위를 클릭해도 책상 사각형 안으로 들어가지 않는다.
- [자리에 앉기] → `team-room-me` 사라지고 내 책상 `data-seated="true"`. 앉은 채 방향키 → [자리에 앉기] 단추가 다시 보인다(일어남).
- 폰 폭(390, 기존 115줄 구간): 방을 탭하면 위치가 바뀌고, 가로 스크롤이 안 생긴다.
- [추정] 시험 가짜 서버(`tests/helpers/account-mock.cjs`)가 위치 저장을 받는지 미확인. 이 파일은 다른 작업이 수정 중(M) → 고쳐야 하면 내 줄만 올린다.

### W4 — 과업 목록을 맨 위로
- 파일: `src/app/page.tsx`
- 할 일: 과업 목록 `<section>`(260-351)을 249줄 앞으로 옮김. section 에 `data-testid="project-list"`, aside 이름(247줄)을 "과업 목록과 팀 방"으로. 목록 높이 288줄 `max-h-[640px]` → 결정 2 값. 폰 순서는 결정 3.
- 완료 기준(시험 `tests/department-dashboard.cjs` 에 추가): 팀 탭에서 `project-list` 의 화면 y < `team-room` 의 y. 폰 폭에서도 같음. 기존 `aside a` 개수 단언(200·547줄)은 순서와 무관해 그대로 통과해야 함.
- [추정] "팀 방과 과업 목록" 글자를 직접 찾는 시험이 있는지 미확인 → 작업 전 grep 1회.

### W5 — 승인된 삭제 (목록 보여 주고 확인 뒤 실행)
- `project-deadline-filter.tsx` 는 **파일을 지우지 않는다.** `ProjectPicker` 함수(23-53줄)만 지운다. page.tsx:16 이 같은 파일의 다른 4개를 쓰고 있음. 지운 뒤 안 쓰게 되는 import(`cn`, `projectTone` [추정])는 lint 로 확인.
- `src/components/team/healing/panorama-viewer.tsx` 파일 삭제, `public/healing/*.jpg` 6장 삭제.
- 완료 기준: 아래 5번 표의 grep 을 삭제 직전에 다시 돌려 0건, 타입 검사·lint·`tests/healing.cjs`·`tests/game-world.cjs` 통과.

순서: W1 → W2 → W3 (A 묶음) / W4 (혼자) / W5 (혼자). 셋은 서로 기다릴 필요 없음.

---

## 5. C — 참조 확인 표 (2026-11-11 grep, 범위 `src/` `tests/`)

| 대상 | 정의 위치 | 다른 곳 참조 | 판정 |
|---|---|---|---|
| `ProjectPicker` | `project-deadline-filter.tsx:24` | 0건 (정의 1줄뿐) | 함수만 삭제 가능. 파일은 유지 |
| `panorama-viewer.tsx` (208줄) | `src/components/team/healing/` | 0건 ("panorama" 는 자기 파일 안에만) | 파일 삭제 가능 |
| `public/healing/*.jpg` 6장 (약 5.5MB) | fish-hoek-beach, fouriesburg-mountain-lookout, lake-pier, rooftop-day, rooftop-night, snowy-forest-path-01 | 파일 이름·`.jpg` 0건. "rooftop-night" 2건은 그림 코드(`scenes/index.ts:8`)와 장소 id 시험(`tests/healing.cjs:37`)으로 사진과 무관 | 삭제 가능 |

확인 안 한 곳 [추정: 영향 없음]: `docs/`·`scripts/`·README 의 사진 출처 표기, 데스크톱 앱 쪽, 이미 배포된 빌드. 사진에 출처 표기 의무가 있었다면 그 문구도 같이 정리.

---

## 6. 여러 팀 소속(M1~M8) 작업과 겹침

| 파일 | 이 설계 | 여러 팀 작업 | 겹침 |
|---|---|---|---|
| `src/app/page.tsx` | W4 (245-351줄 이동) | 계획서에 언급 없음, 지금 수정 안 됨 | 낮음. 헤더 줄(139-141)은 건드리지 않는다 |
| `src/components/app-header.tsx` | 안 건드림 | M6 [팀 바꾸기] | 없음 |
| `team-room.tsx`, `use-office-presence.ts` | W1·W2 | 언급 없음 | 낮음. 단 팀을 바꾸면 방이 바뀌어야 함 → 그쪽이 방 목록을 다시 부르면 훅이 방 id 로 스스로 초기화(245-297줄) |
| `tests/helpers/account-mock.cjs` | W3 에서 필요할 수도 | 수정 중(M) | **주의** |
| `src/app/globals.css` | 안 건드림(걷기 CSS 는 `office.module.css` 에 이미 있음) | 수정 중(M) | 없음 |
| `garage.tsx` | 안 건드림 | 수정 중(M) | 없음 |

충돌 줄이는 법
- W4 는 page.tsx 한 파일·한 커밋으로 작게. 그쪽이 page.tsx 를 열기 전(또는 M6 끝난 뒤)에 한 번에 넣는다.
- 커밋은 내 줄만(hunk 단위) 올리고 stash 는 쓰지 않는다.
- 시험은 한 번에 하나씩 돌린다(같은 포트·빌드 폴더를 같이 씀 [추정]).
- 공용 시험 도우미를 고쳐야 하면 새 함수만 덧붙이고 기존 줄은 고치지 않는다.

---

## 7. 사장 결정 (3개)

1. **다른 팀원이 걸어 다니는 것도 보일까?** — 추천: **보인다.** 이유: 위치는 이미 저장·수신하고 있어 추가 서버 작업이 0이고, 같이 있는 느낌이 재미의 절반. 단 남의 위치는 3초마다 바뀌어 뚝뚝 끊겨 보인다. 대안: 내 캐릭터만 그림(더 단순).
2. **과업 목록 높이** — 추천: **PC 360px 안팎(과업 5개쯤, 나머지는 목록 안 스크롤).** 이유: 지금 640px 를 그대로 위로 올리면 팀 방이 화면 아래로 밀려 걷기 놀이가 안 보인다. 대안: 640px 유지(과업은 더 많이 보이지만 팀 방은 스크롤해야 보임).
3. **폰에서 과업 목록 위치** — 추천: **달력 아래, 팀 방 위.** 이유: 폰 첫 화면은 오늘 일정이 먼저이고, 목록을 달력 위에 두면 달력이 한참 밀린다. 대안: 폰에서도 과업 목록을 달력보다 위에(목록 높이 240px 로 낮춰서).

---

## 8. 위험

- **훅 공유**: `use-office-presence.ts` 는 큰 오피스(office.tsx)도 쓴다. W1 은 덧붙이기만 하지만, 큰 오피스 시험이 실제로 어디까지 덮는지 미확인 [추정]. W1 뒤 기존 시험 전부 재실행.
- **서버 쓰기 증가**: 걷는 사람 1명당 1초 1회 저장. 팀 인원이 적어 문제없다고 봄 [추정: Supabase 요금제 한도 미확인].
- **캐릭터가 너무 작음/이름표 안 읽힘**: 방 크기에 따라 다름. W2 에서 화면 캡처로 확대 값 확정. 이름은 위쪽 "접속한 팀원" 줄에 이미 있어 이름표가 작아도 지장 없음.
- **폰 오작동**: 스크롤하려다 걷는 경우 → `click` 으로 받아 줄임. 실제 폰에서 1회 확인 필요(미검증).
- **sticky 오른쪽 열**: 열이 화면보다 길면 아래 카드가 늦게 보인다(지금도 같음). 결정 2 에서 목록을 낮추면 줄어든다.
- **삭제**: 사진은 git 에 있으면 되살릴 수 있으나, 삭제 직전 grep 재확인과 목록 제시는 필수.

---

## 9. 구현 기록 (2026-11-11, Opus)

| 단위 | 커밋 | 내용 |
|---|---|---|
| W1 | `e302d10` feat: walk to a tapped point in office presence hook | 훅에 `walkTo(point)` 추가. 목표점 ref, 누른 키가 우선, 도착하면 그 점에 서고 멈춤(막힌 점이면 제자리), 한 프레임 이동이 걸음의 1/4 미만이면 멈춤(가구 따라 기어가는 것 방지). 방향키·`stopMovement`·`sit` 때 목표 지움. 큰 오피스는 `walkTo` 를 안 써서 동작 그대로 |
| W2+W3 | `54ac215` feat: walk in the team room mini view by tap or arrow keys | 방 칸 `data-testid="team-room-view"` tabIndex·role=group·aria-label, Esc→blur, svg `onClick`→CTM 역변환→`walkTo`. 서 있는 나(`team-room-me`, data-x/y)와 서 있는 출근 팀원(`team-room-walker-<id>`) 그림, 확대 1.8배. 안내 글 1줄. 시험 game-world.cjs 에 걷기 구간 + 폰 탭 구간 |
| W4 | `d412bc5` feat: project list on top of the right column | 과업 목록을 aside 맨 위로, `data-testid="project-list"`, aside 이름 "과업 목록과 팀 방", 목록 높이 `max-h-[280px] lg:max-h-[360px]`. 시험 department-dashboard.cjs 에 PC·폰 순서 단언 |
| W5 | `df2acaf` chore: remove unused picker, panorama viewer, healing photos | 삭제 직전 grep 재확인 0건. `ProjectPicker` 함수만 삭제(cn·projectTone 은 다른 곳에서 계속 씀, lint 0), panorama-viewer.tsx·jpg 6장 git rm. docs/scripts/README 에 사진 출처 표기 없음(healing-world 계획서의 "삭제 예정" 문장만 있음 → 기록이라 둠) |
| W6 | 수정 없음 | 등록자 필터 초기값은 `useState("all")`(department-calendar.tsx:132) = "전체 등록자". localStorage 없음. "내 일정"으로 보였다면 같은 화면에서 고른 값이 달력이 숨김 상태로 계속 마운트돼 유지된 것(탭 전환 기억은 시험 296줄이 요구하는 의도된 동작). 새로고침하면 "전체"로 돌아감 → 지시대로 보고만 |

설계와 다른 점(최소 수정)
- 걷는 캐릭터의 상태 말풍선은 미니뷰에서 뺐다(`status_message: undefined` 로 넘김). 말풍선 위치 계산이 확대 전 좌표 기준이라 1.8배에서 방 밖으로 삐져나옴.
- 폰 목록 높이는 280px(설계 "낮게"), PC 360px.

시험 결과
- RED(옛 3014 빌드에 새 시험): game-world → `team-room-me` 대기 30초 초과로 실패, department-dashboard → `project-list` 대기 실패. 의도한 곳에서 실패함.
- 단위별: tsc(src, 임시 설정 `_scratch/dh-teams-walk/tsconfig.check.json`) 새 오류 0(기존 typegen 전역 3건 RouteContext·LayoutProps·PageProps 는 무관), eslint 바꾼 파일 0, `node tests/healing.cjs` PASS.
- GREEN(appbuild 사본 `next build --webpack` exit 0 → 3014 재기동 200): department-dashboard PASS(1회), game-world PASS(1회). 연결 실패 재시도 없음.
- 미검증: 실제 폰 손가락 스크롤 중 오작동(헤드리스 click 으로만 확인).
