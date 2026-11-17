-- schema-project-checklist.sql 되돌리기: 과업 할 일 표와 작성자 트리거 함수를 지웁니다.
-- 적어 둔 할 일이 모두 사라집니다. 사장 승인 뒤에만 실행하세요.
-- can_edit_checklist_project() 는 역할 기능도 쓸 수 있어 남겨 둡니다.
begin;
drop table if exists public.project_checklist_items;
drop function if exists public.stamp_project_checklist_item();
notify pgrst, 'reload schema';
commit;
