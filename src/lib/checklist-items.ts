import { PERMISSION_MESSAGE, toError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/client";

/** One to-do line of a project (project_checklist_items). The server stamps the author. */
export interface ChecklistItem {
  id: string;
  project_id: string;
  content: string;
  done: boolean;
  /** 'YYYY-MM-DD' or null; only dated items show on the team calendar. */
  due_date: string | null;
  sort_order: number;
  created_by: string | null;
  creator_name: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface NewChecklistItem {
  project_id: string;
  content: string;
  due_date?: string | null;
  sort_order?: number;
}

export type ChecklistPatch = Partial<Pick<ChecklistItem, "content" | "done" | "due_date">>;

export const CHECKLIST_ITEM_MAX = 300;
const TABLE = "project_checklist_items";
const COLUMNS = "id,project_id,content,done,due_date,sort_order,created_by,creator_name,created_at,updated_at,deleted_at";

/** The table is not in the database yet; the tab shows a "being prepared" note, the calendar skips it. */
export class ChecklistUnavailableError extends Error {
  constructor() {
    super("과업 할 일 저장소가 아직 준비되지 않았습니다.");
    this.name = "ChecklistUnavailableError";
  }
}

/** A teammate changed (or removed) the row after we read it. */
export class ChecklistConflictError extends Error {
  constructor() {
    super("다른 팀원이 이 할 일을 먼저 고쳤습니다. 새로 불러옵니다.");
    this.name = "ChecklistConflictError";
  }
}

function databaseError(error: { code?: string; message: string }): Error {
  // Missing relation in PostgREST or Postgres (same detection as memo-items.ts).
  if (["PGRST205", "42P01"].includes(error.code ?? "")) return new ChecklistUnavailableError();
  return toError(error);
}

function cleanContent(content: string): string {
  const text = content.trim();
  if (!text) throw new Error("내용을 입력해 주세요.");
  if (text.length > CHECKLIST_ITEM_MAX) throw new Error(`할 일은 ${CHECKLIST_ITEM_MAX}자까지 적을 수 있어요.`);
  return text;
}

const cleanDate = (value: string | null | undefined): string | null => (value ? value : null);

/** Every live item the team can see, in list order. */
export async function listChecklistItems(): Promise<ChecklistItem[]> {
  const { data, error } = await createClient()
    .from(TABLE)
    .select(COLUMNS)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw databaseError(error);
  return (data ?? []) as ChecklistItem[];
}

/** One project's live items, in list order. */
export async function listProjectChecklistItems(projectId: string): Promise<ChecklistItem[]> {
  const { data, error } = await createClient()
    .from(TABLE)
    .select(COLUMNS)
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw databaseError(error);
  return (data ?? []) as ChecklistItem[];
}

/** Adds an item at the end of a project's list (quick add from the side panel). */
export async function addChecklistItemAtEnd(projectId: string, content: string): Promise<ChecklistItem> {
  const current = await listProjectChecklistItems(projectId);
  return addChecklistItem({ project_id: projectId, content, sort_order: nextSortOrder(current) });
}

/** For the team calendar: dated items between two dates (inclusive) plus open undated ones. */
export async function listCalendarChecklistItems(first: string, last: string): Promise<ChecklistItem[]> {
  const { data, error } = await createClient()
    .from(TABLE)
    .select(COLUMNS)
    .is("deleted_at", null)
    .or(`and(due_date.gte.${first},due_date.lte.${last}),and(due_date.is.null,done.is.false)`)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw databaseError(error);
  return (data ?? []) as ChecklistItem[];
}

/** Only project, text, date and order are sent; author columns are filled by the server trigger. */
export async function addChecklistItem(input: NewChecklistItem): Promise<ChecklistItem> {
  const row = {
    project_id: input.project_id,
    content: cleanContent(input.content),
    due_date: cleanDate(input.due_date),
    sort_order: input.sort_order ?? 0,
  };
  const { data, error } = await createClient().from(TABLE).insert(row).select(COLUMNS).single();
  if (error) throw databaseError(error);
  return data as ChecklistItem;
}

async function conditionalUpdate(item: ChecklistItem, values: Record<string, unknown>): Promise<ChecklistItem> {
  const { data, error } = await createClient()
    .from(TABLE)
    .update(values)
    .eq("id", item.id)
    .eq("updated_at", item.updated_at)
    .select(COLUMNS)
    .maybeSingle();
  if (error) throw databaseError(error);
  if (!data) {
    // 0 rows but the row still has our updated_at: the write was refused, not beaten by a teammate.
    const { data: current } = await createClient().from(TABLE).select("updated_at").eq("id", item.id).maybeSingle();
    if (current?.updated_at === item.updated_at) throw new Error(PERMISSION_MESSAGE);
    throw new ChecklistConflictError();
  }
  return data as ChecklistItem;
}

/** Saves only the given fields, and only if the row still has the updated_at we read. */
export function updateChecklistItem(item: ChecklistItem, patch: ChecklistPatch): Promise<ChecklistItem> {
  const values: Record<string, unknown> = {};
  if (patch.content !== undefined) values.content = cleanContent(patch.content);
  if (patch.done !== undefined) values.done = patch.done;
  if (patch.due_date !== undefined) values.due_date = cleanDate(patch.due_date);
  return conditionalUpdate(item, values);
}

/** Soft delete or restore (trash style), under the same updated_at condition as an edit. */
export function setChecklistItemDeleted(item: ChecklistItem, deleted: boolean): Promise<ChecklistItem> {
  return conditionalUpdate(item, { deleted_at: deleted ? new Date().toISOString() : null });
}

/** Teammates' to-dos arrive without a page reload: on focus and every 30s. */
export const CHECKLIST_REFRESH_MS = 30000;

/** Background reload only on a visible page with no item save in flight (it could undo that change). */
export function shouldRefreshChecklist(state: { visible: boolean; busy: number }): boolean {
  return state.visible && state.busy === 0;
}

/** Text style of an item: a checked item is struck through and light gray. */
export function doneTextClass(done: boolean): string {
  return done ? "line-through text-slate-400" : "";
}

/** Done/total and the nearest date among open dated items. */
export function checklistSummary(items: readonly ChecklistItem[]): { done: number; total: number; nextDue: string | null } {
  let done = 0;
  let nextDue: string | null = null;
  for (const item of items) {
    if (item.done) done += 1;
    else if (item.due_date && (nextDue === null || item.due_date < nextDue)) nextDue = item.due_date;
  }
  return { done, total: items.length, nextDue };
}

const byListOrder = (a: ChecklistItem, b: ChecklistItem) =>
  a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

/** Order taken when a project is expanded: open items first, done ones gathered at the bottom. */
export function openOrder(items: readonly ChecklistItem[]): string[] {
  const sorted = [...items].sort(byListOrder);
  return [...sorted.filter((item) => !item.done), ...sorted.filter((item) => item.done)].map((item) => item.id);
}

/** Items in a remembered order, so a click never makes a row jump; unknown (new) items go last. */
export function arrangeItems(items: readonly ChecklistItem[], order: readonly string[]): ChecklistItem[] {
  const position = new Map(order.map((id, index) => [id, index]));
  const known = items.filter((item) => position.has(item.id)).sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  const fresh = items.filter((item) => !position.has(item.id)).sort(byListOrder);
  return [...known, ...fresh];
}

/** sort_order for a new item at the end of a project's list. */
export function nextSortOrder(items: readonly ChecklistItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.sort_order), 0) + 1;
}
