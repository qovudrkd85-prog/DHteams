# 일정 공유·관리 사용자 입장 감사 (11-11)

- 감사: Fable 에이전트(읽기 전용, 코드·SQL 파일 기준, 화면 미실행). 정리: Opus.
- 판정: **조건부 사용 가능.** 팀 분리·개인 비공개는 화면+SQL 양쪽 장치 있음. 실 DB 옛 공개 정책 잔존 여부 미확인, 과업 달력 자동 갱신 없음, 알림 없음.
- 완료 기준: 가시성 표 1장 + 고칠 것 상위 5개. 자료 손상·보안·실사용 막힘 아니면 기록만.

## A. 가시성 표

| 종류 | 누가 보나 | 화면 거름 | RLS (SQL 파일) | 남에게 반영 | 확신도 |
|---|---|---|---|---|---|
| 팀 일정 (department_events, team) | 같은 팀 O / 다른 팀 X | 기본 범위 "팀" department-calendar.tsx:133, 거름 :237-247; 팀 전환 시 재생성 account/provider.tsx:184 | schema-teams.sql:278-297 (team_id = 지금 보는 팀), 트리거 강제 ~190-219 | 30초 주기 + 창 포커스 (보이는 탭만) department-calendar.tsx:206-219. realtime 없음 | 코드·SQL 확인 / 실 DB 추정 |
| 과업 일정 (schedules) | 같은 팀 O / 다른 팀 X | 팀 달력은 이 팀 과업 목록 것만 :233-236; 과업 달력 project_id 조회 lib/queries.ts:223-235 | teams_scoped schema-teams.sql:240 → can_access_project ~72-81 | 팀 달력 30초. **과업 달력 자동 갱신 없음** (진입 시 1회 schedule-calendar.tsx:92-113) | 코드·SQL 확인 / 실 DB 추정 |
| 개인 일정 (department_events, private) | 본인만 | "통합(+내 개인)" 선택 때만 :556, 점선 :717, 공개 범위 변경은 작성자만 :943 | created_by = 나 schema-teams.sql:278-281; private 는 team_id 금지 제약+트리거 | 남에게 안 감. 본인 다른 기기 30초 | 코드·SQL 확인 / 실 DB 추정 |

참고: schema-accounts.sql:~103-128 이 옛 정책 전부 삭제. 그 뒤 schema-teams.sql → schema-team-memberships.sql 순 실행이면 정책 맞음.

## B. 시나리오 흐름

| # | 시나리오 | 지금 | 빈틈 | 불편 |
|---|---|---|---|---|
| 1 | A 팀 일정 등록 → 같은 팀 B 봄, 다른 팀 C 못 봄 | 됨 (department-events.ts:145-150, 트리거 team_id). B 는 ≤30초 | 같은 팀원 누구나 수정·삭제(되돌리기 있음 :381-390). 과업 연결 칸 없음 ① | 하 |
| 2 | 과업 일정 → 팀 달력·과업 달력 | 됨 (queries.ts:241-254, project-deadlines.ts:49-71, deadline-items.tsx:18) | 허브 과업 목록은 첫 진입만 로드(page.tsx:72-99) → 동료 새 과업 일정은 새로고침 전까지 팀 달력에서 걸러짐 | 중 |
| 3 | 개인 일정 비공개 | 됨 (화면+RLS) | 실 DB 미확인 ④ | 하 |
| 4 | 수정·삭제 반영 시점 | 팀 달력 30초+포커스, 팀 일정 충돌 검사(updated_at, department-events.ts:139-144) | realtime 없음. 과업 달력 새로고침 필요. **과업 일정 수정 충돌 검사 없음 → 나중 저장이 덮어씀** (queries.ts:256-261) | 중 |
| 5 | 폰 확인·등록·수정 | 팀 달력 됨 (점+건수, 날짜 탭→목록 수정, 편집창 90dvh) | 과업 달력 폰 분기 없음 (7칸 격자 11px 칩, schedule-calendar.tsx:262-312), 월 목록으로 보완 [추정] | 중 |
| 6 | 여러 팀 소속자 팀 전환 | 됨 (schema-team-memberships.sql:230-247, provider key, client.ts:22 팀 id 헤더, 불일치 시 DB 거부 :67-81) | 다른 기기에서 팀 바꾼 직후 저장 → "다른 부서원이 변경" 엉뚱한 문구 (department-events.ts:153-156). 옛 팀 /projects/<id> 머물면 오류만 [추정] | 하~중 |
| 7 | 마감 임박·지난 일정 | 일부 (D-n/D+n 배지 project-deadline-filter.tsx:19-21,104-127; 이달 목록 빨강) | 알림 없음. 팀 일정 D-n 없음. 셀 칩 지남 표시 없음. 배지는 과업 목록 바뀔 때만 재계산 | 중 |

## 알려진 빈틈 판정
- ① 팀 일정 project_id 없음: 사실 (department-events.ts:39-49).
- ② 등록자 필터가 담당 빈칸 숨김: 사실 (project-deadlines.ts:77-87). 숨김 안내 없음, 월 건수와 어긋남 (department-calendar.tsx:255-266).
- ③ 주간·목록 보기, 내 과업만: 없음.
- ④ 실 DB RLS: SQL 파일 기준 맞음, 실 DB 모름. 옛 파일(schema-schedules.sql:24-25, schema-update-all.sql:36-37, schema-department-events.sql:40-47, schema-open-mode.sql:32) 재실행 시 공개 정책 부활.
- ⑤ 팀 전환 뒤 달력: 지금 보는 팀 기준 동작, 잔상 없음(코드상).

## C. 고칠 것 상위 5

| # | 문제 | 필요성 | DB 변경 | 크기 | 파일 |
|---|---|---|---|---|---|
| 1 | 실 DB 옛 공개 정책 잔존 미확인 | 보안 | 확인만 (사장이 SQL Editor 실행). 남으면 통합 SQL 재실행 | S | 없음 |
| 2 | team_id NULL 옛 팀 일정은 아무에게도 안 보임 | 자료 손상(안 보임) 가능, 건수 모름 | 있으면 team_id 채우기 | S | SQL 1회 |
| 3 | 과업 일정 동시 수정 덮어씀 + 과업 달력 자동 갱신 없음 | 자료 손상 | **필요** — schedules 에 updated_at 없음(Opus grep 확인) | M | lib/queries.ts, schedule-calendar.tsx, supabase/새 SQL |
| 4 | 동료 새 과업 일정이 새로고침 전 팀 달력에 안 보임 | 실사용 막힘(마감 누락) | 없음 | S | src/app/page.tsx |
| 5 | 등록자 필터 담당 빈칸 숨김·건수 어긋남 | 편의 → 기록만 | 없음 | S | department-calendar.tsx, project-deadlines.ts |

사장 실행용 확인 SQL (읽기만):
```sql
select tablename, policyname, roles, qual from pg_policies
where schemaname='public' and tablename in ('department_events','schedules','projects');
-- teams_scoped, accounts_events_* 만 있어야 함. *_open, department_events_* 있으면 안 됨.
select count(*) from department_events
where visibility='team' and team_id is null and deleted_at is null;
```

## D. 기록만
- 팀 일정 project_id 없음 ① (DB, M)
- 주간·목록 보기, 내 과업만 없음 ③
- 알림 없음, 팀 일정 D-n 없음, 셀 칩 지남 표시 없음
- realtime 없음(30초 주기), 숨은 탭 갱신 안 함
- 팀 일정 같은 팀원 누구나 수정·삭제
- 과업 달력 폰 화면 좁음 [추정]
- 다른 기기 팀 전환 직후 저장 시 엉뚱한 충돌 문구
- 옛 팀 /projects/<id> 머물면 오류 토스트만 [추정]
- 담당자 자유 입력 → 이름 일치 의존
- D-n 배지 자정 넘김·동료 수정 미반영
- 주관(organizer) 자유 입력, 등록자와 별개
