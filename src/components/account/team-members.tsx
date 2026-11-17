"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { useAccount } from "@/components/account/provider";
import { Button } from "@/components/ui/button";
import { MEMBER_ROLES, ROLE_LABELS, roleChangeBlock, type MemberRole, type TeamMemberEntry } from "@/lib/account/member-roles";
import type { TeamSpace } from "@/lib/account/types";

interface TeamMembersProps {
  team: TeamSpace;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}

interface MembersResponse {
  teamId?: string;
  members?: TeamMemberEntry[];
  error?: string;
}

/** Members list of the active team, or null when the server answered for another team. */
async function fetchMembers(teamId: string): Promise<TeamMemberEntry[] | null> {
  const response = await fetch("/api/team", { cache: "no-store" });
  const data = await response.json() as MembersResponse;
  if (!response.ok) throw new Error(data.error || "팀원 목록을 불러오지 못했습니다.");
  // Switched on another device meanwhile: ignore.
  if (data.teamId && data.teamId !== teamId) return null;
  return data.members ?? [];
}

const loadError = (cause: unknown): string => (cause instanceof Error ? cause.message : "팀원 목록을 불러오지 못했습니다.");

// Members of the team on screen. Owners change roles and remove members; others see roles as text.
export function TeamMembers({ team, busy, setBusy }: TeamMembersProps) {
  const { teamAction } = useAccount();
  const [members, setMembers] = useState<TeamMemberEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await fetchMembers(team.id);
      if (list) setMembers(list);
    } catch (cause) {
      setError(loadError(cause));
    }
  }, [team.id]);

  // Reload when the team or my own role changes.
  useEffect(() => {
    let alive = true;
    fetchMembers(team.id).then(
      (list) => { if (alive && list) { setMembers(list); setError(null); } },
      (cause: unknown) => { if (alive) setError(loadError(cause)); },
    );
    return () => { alive = false; };
  }, [team.id, team.role]);

  async function change(memberId: string, input: { action: "setRole"; role: MemberRole } | { action: "remove" }) {
    setBusy(true);
    setError(null);
    try {
      await teamAction({ ...input, expectedTeamId: team.id, memberId });
      toast.success(input.action === "remove" ? "팀원을 내보냈습니다." : "권한을 바꿨습니다.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "팀 요청을 처리하지 못했습니다.");
    } finally {
      setBusy(false);
      setConfirmRemove(null);
    }
  }

  const removing = members?.find((member) => member.member_id === confirmRemove);

  return (
    <section aria-label="팀원" className="space-y-2 border-t pt-4" data-testid="team-members">
      <p className="text-sm font-medium">팀원{members ? ` ${members.length}명` : ""}</p>
      {members === null && !error && <p className="flex items-center gap-1.5 text-xs text-slate-500"><LoaderCircle className="size-3.5 animate-spin" />불러오는 중…</p>}
      {members && (
        <ul className="divide-y rounded-lg border">
          {members.map((member) => {
            const lastOwner = Boolean(roleChangeBlock(members, member.member_id, "member"));
            return (
              <li key={member.member_id} className="flex items-center gap-2 px-3 py-2">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 bg-white text-lg" style={{ borderColor: member.color }}>{member.avatar}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{member.name}{member.is_me && <span className="ml-1.5 text-[11px] font-normal text-teal-700">나</span>}</p>
                  <p className="truncate text-[11px] text-slate-500">{member.title || "직책 미설정"}</p>
                  {team.is_owner && member.is_me && lastOwner && <p className="text-[11px] text-slate-500">팀장은 최소 1명 있어야 합니다.</p>}
                </div>
                {team.is_owner ? (
                  <>
                    <select
                      aria-label={`${member.name} 권한`}
                      value={member.role}
                      disabled={busy}
                      onChange={(event) => void change(member.member_id, { action: "setRole", role: event.target.value as MemberRole })}
                      className="h-8 rounded-md border bg-white px-1.5 text-xs text-slate-700"
                    >
                      {MEMBER_ROLES.map((role) => (
                        <option key={role} value={role} disabled={role !== "owner" && lastOwner}>{ROLE_LABELS[role]}</option>
                      ))}
                    </select>
                    {!member.is_me && member.role !== "owner" && (
                      <Button type="button" variant="ghost" size="icon-sm" disabled={busy} aria-label={`${member.name} 내보내기`} title="내보내기" className="text-red-700" onClick={() => setConfirmRemove(member.member_id)}><UserMinus className="size-3.5" /></Button>
                    )}
                  </>
                ) : (
                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{ROLE_LABELS[member.role]}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {team.is_owner && <p className="text-[11px] leading-5 text-slate-500">팀장: 권한 관리 · 쓰기: 과업·일정 편집 · 읽기: 보기만 가능(새로 참가한 사람). 팀장은 다른 팀장을 내보낼 수 없습니다.</p>}
      {removing && (
        <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="alert">
          <p>{removing.name} 님을 내보내면 이 팀의 과업·사무실·팀 일정을 볼 수 없고, 이 팀의 자리도 비워집니다. 다시 들어오려면 초대코드가 필요하며 읽기 권한으로 시작합니다.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmRemove(null)}>취소</Button>
            <Button type="button" size="sm" disabled={busy} className="bg-red-700 text-white hover:bg-red-800" onClick={() => void change(removing.member_id, { action: "remove" })}>{busy && <LoaderCircle className="size-3.5 animate-spin" />}내보내기</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</p>}
    </section>
  );
}
