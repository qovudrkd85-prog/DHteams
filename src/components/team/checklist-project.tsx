"use client";

import { useRef, useState } from "react";
import { CalendarPlus, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { CHECKLIST_ITEM_MAX, doneTextClass, type ChecklistItem, type ChecklistPatch } from "@/lib/checklist-items";

const HIDE_DONE_KEY = "teams-checklist-hide-done";

function readHideDone(): boolean {
  try { return window.localStorage.getItem(HIDE_DONE_KEY) === "1"; } catch { return false; }
}
function writeHideDone(on: boolean) {
  try {
    if (on) window.localStorage.setItem(HIDE_DONE_KEY, "1");
    else window.localStorage.removeItem(HIDE_DONE_KEY);
  } catch { /* The choice stays in memory only. */ }
}

const shortDate = (key: string) => `${Number(key.slice(5, 7))}/${Number(key.slice(8))}`;

interface RowProps {
  item: ChecklistItem;
  canEdit: boolean;
  busy: boolean;
  onPatch: (item: ChecklistItem, patch: ChecklistPatch) => void;
  onDelete: (item: ChecklistItem) => void;
}

/** One to-do line: checkbox, text (click to edit), optional date chip, author, delete. */
function ChecklistRow({ item, canEdit, busy, onPatch, onDelete }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.content);
  const [pickingDate, setPickingDate] = useState(false);

  function save() {
    setEditing(false);
    const text = draft.trim();
    if (text && text !== item.content) onPatch(item, { content: text });
  }

  return (
    <li
      data-testid="checklist-item"
      data-item={item.id}
      data-done={item.done ? "true" : "false"}
      className="flex min-h-11 items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-50"
    >
      <input
        type="checkbox"
        checked={item.done}
        disabled={!canEdit || busy}
        onChange={(e) => onPatch(item, { done: e.target.checked })}
        aria-label={`${item.content} 완료`}
        className="size-5 shrink-0 accent-teal-700"
      />
      {editing ? (
        <input
          autoFocus
          aria-label="할 일 고치기"
          maxLength={CHECKLIST_ITEM_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
      ) : (
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => { setDraft(item.content); setEditing(true); }}
          data-testid="checklist-item-text"
          className={cn("min-w-0 flex-1 break-words py-1 text-left text-sm text-slate-800 disabled:cursor-default", doneTextClass(item.done))}
        >
          {item.content}
        </button>
      )}
      {canEdit && (pickingDate || item.due_date) ? (
        <input
          type="date"
          autoFocus={pickingDate}
          aria-label={`${item.content} 날짜`}
          value={item.due_date ?? ""}
          disabled={busy}
          onChange={(e) => { setPickingDate(false); onPatch(item, { due_date: e.target.value || null }); }}
          onBlur={() => setPickingDate(false)}
          className="w-[8.5rem] shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-xs text-slate-600"
        />
      ) : item.due_date ? (
        <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-600">{shortDate(item.due_date)}</span>
      ) : canEdit ? (
        <button
          type="button"
          aria-label={`${item.content} 날짜 넣기`}
          onClick={() => setPickingDate(true)}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <CalendarPlus className="size-4" />
        </button>
      ) : null}
      {item.creator_name && <span className="hidden max-w-[5rem] shrink-0 truncate text-[10px] text-slate-400 sm:inline">{item.creator_name}</span>}
      {canEdit && (
        <button
          type="button"
          aria-label={`${item.content} 지우기`}
          disabled={busy}
          onClick={() => onDelete(item)}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
        >
          <X className="size-4" />
        </button>
      )}
    </li>
  );
}

interface ChecklistProjectProps {
  projectId: string;
  /** Items already in display order (open first at expand time; clicks never reorder). */
  items: readonly ChecklistItem[];
  canEdit: boolean;
  busyIds: ReadonlySet<string>;
  onAdd: (content: string) => Promise<boolean>;
  onPatch: (item: ChecklistItem, patch: ChecklistPatch) => void;
  onDelete: (item: ChecklistItem) => void;
}

/** The expanded body of one project: its items and the add field at the bottom. */
export function ChecklistProject({ projectId, items, canEdit, busyIds, onAdd, onPatch, onDelete }: ChecklistProjectProps) {
  const [text, setText] = useState("");
  const [adding, setAdding] = useState(false);
  const [hideDone, setHideDone] = useState(readHideDone);
  const inputRef = useRef<HTMLInputElement>(null);

  async function add() {
    if (adding || !text.trim()) return;
    setAdding(true);
    const ok = await onAdd(text);
    setAdding(false);
    if (ok) setText("");
    inputRef.current?.focus();
  }

  const doneCount = items.filter((item) => item.done).length;
  const shown = hideDone ? items.filter((item) => !item.done) : items;
  function toggleHideDone() {
    setHideDone((prev) => { writeHideDone(!prev); return !prev; });
  }

  return (
    <div className="border-t border-slate-100 px-2 pt-1 pb-3" data-testid="checklist-body" data-project={projectId}>
      {doneCount > 0 && (
        <div className="flex justify-end px-2 pt-1">
          <button type="button" onClick={toggleHideDone} data-testid="checklist-hide-done" className="text-[11px] text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline">
            {hideDone ? `완료 ${doneCount}건 보기` : `완료 ${doneCount}건 숨기기`}
          </button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="px-2 py-3 text-xs text-slate-500">{canEdit ? "아직 할 일이 없어요. 아래에 적어 보세요." : "아직 할 일이 없어요."}</p>
      ) : shown.length === 0 ? null : (
        <ul className="grid gap-0.5">
          {shown.map((item) => (
            <ChecklistRow key={item.id} item={item} canEdit={canEdit} busy={busyIds.has(item.id)} onPatch={onPatch} onDelete={onDelete} />
          ))}
        </ul>
      )}
      {canEdit && (
        <input
          ref={inputRef}
          aria-label="새 할 일"
          placeholder="할 일을 적고 Enter"
          maxLength={CHECKLIST_ITEM_MAX}
          value={text}
          disabled={adding}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); }
          }}
          className="mt-2 h-11 w-full rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 text-sm placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
        />
      )}
    </div>
  );
}
