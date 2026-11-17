"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import {
  ChecklistConflictError,
  ChecklistUnavailableError,
  addChecklistItem,
  arrangeItems,
  checklistSummary,
  listChecklistItems,
  nextSortOrder,
  openOrder,
  setChecklistItemDeleted,
  updateChecklistItem,
  type ChecklistItem,
  type ChecklistPatch,
} from "@/lib/checklist-items";
import { projectToneMap, toneFor } from "@/lib/project-deadlines";
import type { Project } from "@/lib/types";
import { ChecklistProject } from "@/components/team/checklist-project";

const OPEN_KEY = "teams-checklist-open";
const UNDO_MS = 5000;

function readOpen(): string | null {
  try { return window.localStorage.getItem(OPEN_KEY); } catch { return null; }
}
function writeOpen(id: string | null) {
  try {
    if (id) window.localStorage.setItem(OPEN_KEY, id);
    else window.localStorage.removeItem(OPEN_KEY);
  } catch { /* The open project stays in memory only. */ }
}
const message = (err: unknown) => (err instanceof Error ? err.message : "과업 할 일을 저장하지 못했습니다.");
const shortDate = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

interface ChecklistTabProps {
  projects: readonly Project[];
  projectsLoading: boolean;
  /** False for read-only members (role feature): checkboxes locked, add/edit/delete hidden. */
  canEdit: boolean;
  /** Expand this project (link from the team calendar); seq changes on every request. */
  focus: { project: string; seq: number } | null;
}

/** "과업 할 일" tab: every project as a row; one expanded at a time shows its checklist. */
export function ChecklistTab({ projects, projectsLoading, canEdit, focus }: ChecklistTabProps) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(readOpen);
  // Display order taken when a project is expanded, so checking an item never makes it jump.
  const [order, setOrder] = useState<{ project: string; ids: string[] } | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focus.seq !== seenFocus) {
    setSeenFocus(focus.seq);
    setOpenId(focus.project);
    setOrder(null);
    writeOpen(focus.project);
  }

  const load = useCallback(() => {
    return listChecklistItems()
      .then((rows) => { setItems(rows); setUnavailable(false); setLoadError(null); })
      .catch((err: unknown) => {
        if (err instanceof ChecklistUnavailableError) setUnavailable(true);
        else setLoadError(message(err));
        setItems((prev) => prev ?? []);
      });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toneMap = useMemo(() => projectToneMap(projects.map((p) => p.id)), [projects]);
  const byProject = useMemo(() => {
    const map = new Map<string, ChecklistItem[]>();
    for (const item of items ?? []) map.set(item.project_id, [...(map.get(item.project_id) ?? []), item]);
    return map;
  }, [items]);

  function toggleProject(id: string) {
    const next = openId === id ? null : id;
    setOpenId(next);
    setOrder(next ? { project: next, ids: openOrder(byProject.get(next) ?? []) } : null);
    writeOpen(next);
  }
  // Snapshot the order before the first change, so the clicked row stays where it is.
  function keepOrder(projectId: string) {
    if (order?.project !== projectId) setOrder({ project: projectId, ids: openOrder(byProject.get(projectId) ?? []) });
  }
  const replace = (row: ChecklistItem) => setItems((prev) => (prev ?? []).map((item) => (item.id === row.id ? row : item)));
  const setBusy = (id: string, on: boolean) =>
    setBusyIds((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  function fail(err: unknown) {
    toast.error(message(err));
    if (err instanceof ChecklistConflictError) void load();
  }

  async function add(projectId: string, content: string): Promise<boolean> {
    keepOrder(projectId);
    try {
      const row = await addChecklistItem({ project_id: projectId, content, sort_order: nextSortOrder(byProject.get(projectId) ?? []) });
      setItems((prev) => [...(prev ?? []), row]);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }
  async function patch(item: ChecklistItem, change: ChecklistPatch) {
    keepOrder(item.project_id);
    setBusy(item.id, true);
    // Show the change at once; the saved row replaces it, a failure rolls it back.
    replace({ ...item, ...change });
    try { replace(await updateChecklistItem(item, change)); } catch (err) { replace(item); fail(err); } finally { setBusy(item.id, false); }
  }
  async function remove(item: ChecklistItem) {
    keepOrder(item.project_id);
    setBusy(item.id, true);
    try {
      const gone = await setChecklistItemDeleted(item, true);
      setItems((prev) => (prev ?? []).filter((row) => row.id !== item.id));
      toast("할 일을 지웠어요.", {
        duration: UNDO_MS,
        action: {
          label: "되돌리기",
          onClick: () => {
            setChecklistItemDeleted(gone, false)
              .then((row) => setItems((prev) => [...(prev ?? []), row]))
              .catch(fail);
          },
        },
      });
    } catch (err) { fail(err); } finally { setBusy(item.id, false); }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:p-5" aria-label="과업 할 일" data-testid="checklist-tab">
      <div className="mb-3 flex items-center gap-2 px-2 pt-2 sm:px-0 sm:pt-0">
        <ListChecks className="size-4 text-teal-700" />
        <h2 className="font-semibold text-slate-900">과업 할 일</h2>
        <span className="text-xs text-slate-500">과업을 눌러 체크리스트를 펼치세요. 날짜를 넣은 할 일은 팀 달력에도 보여요.</span>
      </div>
      {unavailable ? (
        <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">과업 할 일 저장소가 아직 준비 중입니다. 관리자가 준비를 마치면 쓸 수 있어요.</p>
      ) : loadError ? (
        <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          {loadError}
          <button type="button" onClick={() => void load()} className="ml-2 underline">다시 시도</button>
        </div>
      ) : projectsLoading || items === null ? (
        <p className="p-6 text-center text-sm text-slate-500">과업 할 일을 불러오는 중…</p>
      ) : projects.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-500">과업을 먼저 만들어 주세요.</p>
      ) : (
        <ul className="grid gap-2">
          {projects.map((project) => {
            const list = byProject.get(project.id) ?? [];
            const summary = checklistSummary(list);
            const open = openId === project.id;
            const shown = open ? arrangeItems(list, order?.project === project.id ? order.ids : openOrder(list)) : [];
            return (
              <li key={project.id} className="overflow-hidden rounded-xl border border-slate-100">
                <button
                  type="button"
                  aria-expanded={open}
                  data-testid={`checklist-project-${project.id}`}
                  onClick={() => toggleProject(project.id)}
                  className={cn("flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50", open && "bg-slate-50")}
                >
                  <span className={cn("size-2.5 shrink-0 rotate-45", toneFor(toneMap, project.id).dot)} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800">{project.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500" data-testid="checklist-count">{summary.done}/{summary.total}</span>
                  {summary.nextDue && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-600">{shortDate(summary.nextDue)}</span>}
                  <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden="true" />
                </button>
                {open && (
                  <ChecklistProject
                    projectId={project.id}
                    items={shown}
                    canEdit={canEdit}
                    busyIds={busyIds}
                    onAdd={(content) => add(project.id, content)}
                    onPatch={(item, change) => void patch(item, change)}
                    onDelete={(item) => void remove(item)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
