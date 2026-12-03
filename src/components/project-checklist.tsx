"use client";

import { useState } from "react";
import { ListChecks } from "lucide-react";

import { useAccount } from "@/components/account/provider";
import { canEditTeam } from "@/lib/account/member-roles";

import { arrangeItems, checklistSummary, openOrder } from "@/lib/checklist-items";
import { ChecklistProject } from "@/components/team/checklist-project";
import { useChecklist } from "@/components/team/use-checklist";

interface ProjectChecklistProps {
  projectId: string;
}

/** "과업 할 일" box inside a project's schedule: same data and rows as the home tab. Remount (key) to reload. */
export function ProjectChecklist({ projectId }: ProjectChecklistProps) {
  // Order frozen before the first change, so a checked row never jumps.
  const [order, setOrder] = useState<string[] | null>(null);
  const canEdit = canEditTeam(useAccount().account?.team);
  const { items, unavailable, loadError, busyIds, load, add, patch, remove } = useChecklist({
    projectId,
    onBeforeChange: () => keepOrder(),
  });
  function keepOrder() {
    if (order === null) setOrder(openOrder(items ?? []));
  }

  const list = items ?? [];
  const summary = checklistSummary(list);
  const shown = arrangeItems(list, order ?? openOrder(list));

  return (
    <section className="rounded-lg border bg-background p-3" aria-label="과업 할 일" data-testid="project-checklist">
      <div className="mb-1 flex items-center gap-2">
        <ListChecks className="size-4 text-teal-700" />
        <h3 className="text-sm font-medium">과업 할 일</h3>
        <span className="text-xs tabular-nums text-muted-foreground" data-testid="checklist-count">
          {summary.done}/{summary.total}
        </span>
      </div>
      {unavailable ? (
        <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">과업 할 일 저장소가 아직 준비 중입니다. 관리자가 준비를 마치면 쓸 수 있어요.</p>
      ) : loadError ? (
        <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          {loadError}
          <button type="button" onClick={() => void load()} className="ml-2 underline">다시 시도</button>
        </div>
      ) : items === null ? (
        <p className="p-4 text-center text-sm text-slate-500">과업 할 일을 불러오는 중…</p>
      ) : (
        <ChecklistProject
          projectId={projectId}
          items={shown}
          canEdit={canEdit}
          busyIds={busyIds}
          onAdd={(content) => add(projectId, content)}
          onPatch={(item, change) => void patch(item, change)}
          onDelete={(item) => void remove(item)}
        />
      )}
    </section>
  );
}
