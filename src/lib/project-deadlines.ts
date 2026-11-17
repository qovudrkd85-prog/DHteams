import type { ChecklistItem } from "@/lib/checklist-items";
import { createClient } from "@/lib/supabase/client";
import type { Schedule, StickyColor } from "@/lib/types";
import { isTodo } from "@/lib/week-blocks";
import { shiftWeek, weekStart } from "@/lib/week-view";

/**
 * A project schedule as the team calendar shows it: a deadline that links back to its project.
 * Read-only here. Editing stays inside the project page, so there is one place to change a due date.
 */
export interface ProjectDeadline {
  id: string;
  project_id: string;
  project_name: string;
  project_code: string | null;
  title: string;
  due_date: string;
  assignee: string | null;
  done: boolean;
  color: StickyColor;
  /** "check" = a dated item of the project checklist tab; absent = a project schedule. */
  source?: "check";
}

export const DEADLINE_STYLE = {
  label: "과업 마감",
  className: "bg-amber-50 text-amber-900 border-amber-300",
  dot: "bg-amber-500",
} as const;

type ScheduleRow = Schedule & {
  projects: { name: string; code: string | null; deleted_at: string | null } | null;
};

function toDeadline(row: ScheduleRow): ProjectDeadline {
  return {
    id: row.id,
    project_id: row.project_id,
    project_name: row.projects?.name ?? "이름 없는 과업",
    project_code: row.projects?.code ?? null,
    title: row.title,
    due_date: row.due_date,
    assignee: row.assignee,
    done: row.done,
    color: row.color,
  };
}

/**
 * Deadlines of every live project between two dates (inclusive), earliest first.
 * Trashed projects are excluded on the server (inner join + filter) so they never eat the row cap;
 * the client check below is only a guard for an embed the server did not filter.
 */
export async function listProjectDeadlines(
  first: string,
  last: string,
  options: { openOnly?: boolean; projectId?: string; limit?: number } = {},
): Promise<ProjectDeadline[]> {
  const fetchRows = (filterKind: boolean) => {
    let query = createClient()
      .from("schedules")
      .select("*, projects!inner(name, code, deleted_at)")
      .gte("due_date", first)
      .lte("due_date", last)
      .is("deleted_at", null)
      .is("projects.deleted_at", null);
    // Only to-do rows are deadlines; week-board text/heading rows stay on the board.
    if (filterKind) query = query.eq("kind", "todo");
    // Done rows would only eat the row cap when the caller wants what is still to do.
    if (options.openOnly) query = query.eq("done", false);
    if (options.projectId) query = query.eq("project_id", options.projectId);
    const ordered = query
      .order("due_date", { ascending: true })
      .order("created_at", { ascending: true });
    return options.limit ? ordered.limit(options.limit) : ordered;
  };
  const filterKind = kindColumn !== false;
  let { data, error } = await fetchRows(filterKind);
  if (error && filterKind && MISSING_COLUMN_CODES.includes(error.code ?? "")) {
    // schema-schedule-blocks.sql not applied yet: remember it and read without the filter.
    kindColumn = false;
    ({ data, error } = await fetchRows(false));
  } else if (!error && filterKind && kindColumn === null) {
    kindColumn = true;
  }
  if (error) throw new Error(error.message);
  return ((data ?? []) as ScheduleRow[])
    .filter((row) => row.projects !== null && !row.projects.deleted_at)
    .filter(isTodo)
    .map(toDeadline);
}

/** PostgREST / Postgres codes for a column that does not exist (see department-events.ts). */
const MISSING_COLUMN_CODES = ["PGRST204", "42703"];

/** Whether schedules.kind exists: null until the first answer tells us. */
let kindColumn: boolean | null = null;

/**
 * The calendar's creator filter applied to deadlines. Schedules carry a free-text assignee, so
 * "mine" and a chosen member match by name, and "unassigned" means no assignee.
 */
export function deadlineMatchesCreator(
  deadline: ProjectDeadline,
  creatorFilter: string,
  myName: string | undefined,
  selectedName: string | undefined,
): boolean {
  if (creatorFilter === "all") return true;
  if (creatorFilter === "mine") return myName !== undefined && deadline.assignee === myName;
  if (creatorFilter === "unassigned") return !deadline.assignee;
  return selectedName !== undefined && deadline.assignee === selectedName;
}

/** Per-project colours, so deadlines of different projects can be told apart at a glance. */
export const PROJECT_TONES = [
  { chip: "bg-amber-50 text-amber-900 border-amber-400", dot: "bg-amber-500" },
  { chip: "bg-sky-50 text-sky-900 border-sky-400", dot: "bg-sky-500" },
  { chip: "bg-violet-50 text-violet-900 border-violet-400", dot: "bg-violet-500" },
  { chip: "bg-emerald-50 text-emerald-900 border-emerald-400", dot: "bg-emerald-500" },
  { chip: "bg-rose-50 text-rose-900 border-rose-400", dot: "bg-rose-500" },
  { chip: "bg-orange-50 text-orange-900 border-orange-400", dot: "bg-orange-500" },
  { chip: "bg-cyan-50 text-cyan-900 border-cyan-400", dot: "bg-cyan-500" },
  { chip: "bg-lime-50 text-lime-900 border-lime-500", dot: "bg-lime-600" },
] as const;

/** Stable colour for a project id (same project, same colour, in every month and on every page). */
export function projectTone(projectId: string): (typeof PROJECT_TONES)[number] {
  let hash = 0;
  for (let i = 0; i < projectId.length; i += 1) hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  return PROJECT_TONES[hash % PROJECT_TONES.length];
}

export type ProjectTone = (typeof PROJECT_TONES)[number];

/**
 * Colours for a set of projects without clashes: each id starts at its hash colour and, when taken,
 * moves to the next free one. Ids are sorted first, so the same set always gives the same colours
 * (whatever order it came in). Past eight projects the palette starts over.
 */
export function projectToneMap(projectIds: Iterable<string>): Map<string, ProjectTone> {
  const ids = Array.from(new Set(projectIds)).sort();
  const map = new Map<string, ProjectTone>();
  let used = new Set<number>();
  for (const id of ids) {
    if (used.size === PROJECT_TONES.length) used = new Set();
    let index = PROJECT_TONES.indexOf(projectTone(id));
    while (used.has(index)) index = (index + 1) % PROJECT_TONES.length;
    used.add(index);
    map.set(id, PROJECT_TONES[index]);
  }
  return map;
}

/** The project's colour from `map`, or its plain hash colour when the map does not know it. */
export function toneFor(map: ReadonlyMap<string, ProjectTone> | undefined, projectId: string): ProjectTone {
  return map?.get(projectId) ?? projectTone(projectId);
}

export interface ProjectDeadlineGroup {
  project_id: string;
  project_name: string;
  deadlines: ProjectDeadline[];
}

/** Deadlines grouped per project, each group in date order; groups ordered by their earliest date. */
export function groupDeadlinesByProject(deadlines: readonly ProjectDeadline[]): ProjectDeadlineGroup[] {
  const sorted = [...deadlines].sort((a, b) => a.due_date.localeCompare(b.due_date));
  const groups = new Map<string, ProjectDeadlineGroup>();
  for (const deadline of sorted) {
    const group = groups.get(deadline.project_id);
    if (group) group.deadlines.push(deadline);
    else groups.set(deadline.project_id, { project_id: deadline.project_id, project_name: deadline.project_name, deadlines: [deadline] });
  }
  return Array.from(groups.values());
}

/** Deadlines due in the Monday~Sunday week that holds `today` (a new array; input order kept). */
export function deadlinesInWeek(deadlines: readonly ProjectDeadline[], today: string): ProjectDeadline[] {
  const first = weekStart(today);
  const next = shiftWeek(first, 1);
  return deadlines.filter((deadline) => deadline.due_date >= first && deadline.due_date < next);
}

/** Whole days from `today` to `due` (both YYYY-MM-DD); negative when overdue. */
export function daysUntil(due: string, today: string): number {
  const toUtc = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(due) - toUtc(today)) / 86_400_000);
}

export function dDayLabel(days: number): string {
  return days === 0 ? "D-day" : days > 0 ? `D-${days}` : `D+${-days}`;
}

type ProjectLabel = { id: string; name: string; code?: string | null };

/**
 * Dated checklist items as calendar deadlines, so they share the project colour, legend, filter and
 * month list. Undated items and items of projects not passed (other teams, trashed) are dropped.
 */
export function checklistToDeadlines(items: readonly ChecklistItem[], projects: readonly ProjectLabel[]): ProjectDeadline[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  return items.flatMap((item) => {
    const project = byId.get(item.project_id);
    if (!item.due_date || !project) return [];
    return [{
      id: `check:${item.id}`,
      project_id: item.project_id,
      project_name: project.name,
      project_code: project.code ?? null,
      title: `${item.done ? "☑" : "☐"} ${item.content}`,
      due_date: item.due_date,
      assignee: null,
      done: item.done,
      color: "yellow" as StickyColor,
      source: "check" as const,
    }];
  });
}

/** Schedules and checklist deadlines as one list in date order (a new array). */
export function mergeDeadlines(schedules: readonly ProjectDeadline[], checks: readonly ProjectDeadline[]): ProjectDeadline[] {
  return [...schedules, ...checks].sort((a, b) => a.due_date.localeCompare(b.due_date));
}

/** Open undated checklist items per known project, in the order projects were passed. */
export function undatedOpenCounts(
  items: readonly ChecklistItem[],
  projects: readonly ProjectLabel[],
): { project_id: string; project_name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!item.due_date && !item.done) counts.set(item.project_id, (counts.get(item.project_id) ?? 0) + 1);
  }
  return projects
    .filter((project) => counts.has(project.id))
    .map((project) => ({ project_id: project.id, project_name: project.name, count: counts.get(project.id)! }));
}

/** Where a calendar deadline leads: the checklist tab for checklist items, else the project's schedule. */
export function deadlineHref(deadline: ProjectDeadline): string {
  return deadline.source === "check"
    ? `/?tab=tasks&project=${deadline.project_id}`
    : `/projects/${deadline.project_id}?view=schedule`;
}
