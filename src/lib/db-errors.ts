/** Shown when a write was refused or touched no row: no permission, or the screen's team changed. */
export const PERMISSION_MESSAGE = "권한이 없거나 팀이 바뀌었습니다. 새로고침해 주세요.";

/** A write that reported success but changed 0 rows (RLS hid it) must not look saved. */
export function requireRows(data: readonly unknown[] | null): void {
  if (!data || data.length === 0) throw new Error(PERMISSION_MESSAGE);
}

/** Postgres 42501 = RLS refused the row; PostgREST PGRST116 = .single() found no row it may touch. */
const PERMISSION_CODES = ["42501", "PGRST116"];

export function isPermissionError(error: { code?: string } | null | undefined): boolean {
  return PERMISSION_CODES.includes(error?.code ?? "");
}

/** Database error to a thrown Error: permission codes get the Korean message, others keep theirs. */
export function toError(error: { code?: string; message: string }): Error {
  return new Error(isPermissionError(error) ? PERMISSION_MESSAGE : error.message);
}
