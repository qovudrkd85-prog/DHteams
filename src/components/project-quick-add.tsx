"use client";

import { useState } from "react";
import { toast } from "sonner";

import { addChecklistItemAtEnd, CHECKLIST_ITEM_MAX } from "@/lib/checklist-items";
import { addMemoItem } from "@/lib/memo-items";
import { cn } from "@/lib/utils";

export type QuickAddKind = "todo" | "memo";

interface ProjectQuickAddProps {
  projectId: string;
  onAdded: (kind: QuickAddKind) => void;
  /** Viewer (read-only team role): nothing can be typed or saved. */
  disabled?: boolean;
}

const KINDS: readonly { kind: QuickAddKind; label: string }[] = [
  { kind: "todo", label: "할 일" },
  { kind: "memo", label: "주요사항" },
];

function thisMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** One line in the side panel: write a to-do or this month's key note and press Enter. */
export function ProjectQuickAdd({ projectId, onAdded, disabled = false }: ProjectQuickAddProps) {
  const [kind, setKind] = useState<QuickAddKind>("todo");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    const content = text.trim();
    if (saving || disabled || !content) return;
    setSaving(true);
    try {
      if (kind === "todo") {
        await addChecklistItemAtEnd(projectId, content);
        toast.success("과업 할 일에 추가했어요.");
      } else {
        const month = thisMonth();
        await addMemoItem({ project_id: projectId, month, content });
        toast.success(`${Number(month.slice(5))}월 주요사항에 추가했어요.`);
      }
      setText("");
      onAdded(kind);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-2 mt-1 rounded-md border border-dashed border-slate-300 p-1.5" data-testid="project-quick-add">
      <div className="mb-1 flex gap-1" role="radiogroup" aria-label="추가할 곳">
        {KINDS.map((option) => (
          <button
            key={option.kind}
            type="button"
            role="radio"
            aria-checked={kind === option.kind}
            onClick={() => setKind(option.kind)}
            className={cn(
              "rounded px-2 py-0.5 text-[11px]",
              kind === option.kind ? "bg-teal-700 text-white" : "text-slate-500 hover:bg-slate-100",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <input
        aria-label={kind === "todo" ? "새 할 일" : "새 주요사항"}
        placeholder="적고 Enter"
        maxLength={CHECKLIST_ITEM_MAX}
        value={text}
        disabled={saving || disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void save(); }
        }}
        className="h-8 w-full rounded border border-slate-200 bg-white px-2 text-sm placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
      />
    </div>
  );
}
