"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  ChecklistConflictError,
  ChecklistUnavailableError,
  addChecklistItem,
  listChecklistItems,
  listProjectChecklistItems,
  nextSortOrder,
  setChecklistItemDeleted,
  updateChecklistItem,
  type ChecklistItem,
  type ChecklistPatch,
} from "@/lib/checklist-items";

const UNDO_MS = 5000;
const message = (err: unknown) => (err instanceof Error ? err.message : "과업 할 일을 저장하지 못했습니다.");

interface UseChecklistOptions {
  /** Only this project's items; every project when omitted (the home tab). */
  projectId?: string;
  /** Called before any change, e.g. to freeze the display order. */
  onBeforeChange?: (projectId: string) => void;
}

export interface ChecklistState {
  items: ChecklistItem[] | null;
  unavailable: boolean;
  loadError: string | null;
  busyIds: ReadonlySet<string>;
  load: () => Promise<void>;
  add: (projectId: string, content: string) => Promise<boolean>;
  patch: (item: ChecklistItem, change: ChecklistPatch) => Promise<void>;
  remove: (item: ChecklistItem) => Promise<void>;
}

/** Shared state and actions of the checklist (home tab and project page). */
export function useChecklist({ projectId, onBeforeChange }: UseChecklistOptions = {}): ChecklistState {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(() => {
    return (projectId ? listProjectChecklistItems(projectId) : listChecklistItems())
      .then((rows) => { setItems(rows); setUnavailable(false); setLoadError(null); })
      .catch((err: unknown) => {
        if (err instanceof ChecklistUnavailableError) setUnavailable(true);
        else setLoadError(message(err));
        setItems((prev) => prev ?? []);
      });
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const before = (id: string) => onBeforeChange?.(id);
  const replace = (row: ChecklistItem) => setItems((prev) => (prev ?? []).map((item) => (item.id === row.id ? row : item)));
  const setBusy = (id: string, on: boolean) =>
    setBusyIds((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  function fail(err: unknown) {
    toast.error(message(err));
    if (err instanceof ChecklistConflictError) void load();
  }

  async function add(target: string, content: string): Promise<boolean> {
    before(target);
    try {
      const siblings = (items ?? []).filter((item) => item.project_id === target);
      const row = await addChecklistItem({ project_id: target, content, sort_order: nextSortOrder(siblings) });
      setItems((prev) => [...(prev ?? []), row]);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }
  async function patch(item: ChecklistItem, change: ChecklistPatch) {
    before(item.project_id);
    setBusy(item.id, true);
    // Show the change at once; the saved row replaces it, a failure rolls it back.
    replace({ ...item, ...change });
    try { replace(await updateChecklistItem(item, change)); } catch (err) { replace(item); fail(err); } finally { setBusy(item.id, false); }
  }
  async function remove(item: ChecklistItem) {
    before(item.project_id);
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

  return { items, unavailable, loadError, busyIds, load, add, patch, remove };
}
