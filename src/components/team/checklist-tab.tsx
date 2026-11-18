"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ListChecks } from "lucide-react";

import { cn } from "@/lib/utils";
import { arrangeItems, checklistSummary, openOrder, type ChecklistItem } from "@/lib/checklist-items";
import { projectToneMap, toneFor } from "@/lib/project-deadlines";
import type { Project } from "@/lib/types";
import { ChecklistProject } from "@/components/team/checklist-project";
import { useChecklist } from "@/components/team/use-checklist";

const OPEN_KEY = "teams-checklist-open";

function readOpen(): string | null {
  try { return window.localStorage.getItem(OPEN_KEY); } catch { return null; }
}
function writeOpen(id: string | null) {
  try {
    if (id) window.localStorage.setItem(OPEN_KEY, id);
    else window.localStorage.removeItem(OPEN_KEY);
  } catch { /* The open project stays in memory only. */ }
}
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
  const [openId, setOpenId] = useState<string | null>(readOpen);
  // Display order taken when a project is expanded, so checking an item never makes it jump.
  const [order, setOrder] = useState<{ project: string; ids: string[] } | null>(null);
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focus.seq !== seenFocus) {
    setSeenFocus(focus.seq);
    setOpenId(focus.project);
    setOrder(null);
    writeOpen(focus.project);
  }

  const { items, unavailable, loadError, busyIds, load, add, patch, remove } = useChecklist({ onBeforeChange: (id) => keepOrder(id) });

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
