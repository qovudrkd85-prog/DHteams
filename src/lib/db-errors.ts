/** Shown when a write was refused or touched no row: no permission, or the screen's team changed. */
export const PERMISSION_MESSAGE = "권한이 없거나 팀이 바뀌었습니다. 새로고침해 주세요.";

/** A write that reported success but changed 0 rows (RLS hid it) must not look saved. */
export function requireRows(data: readonly unknown[] | null): void {
  if (!data || data.length === 0) throw new Error(PERMISSION_MESSAGE);
}
