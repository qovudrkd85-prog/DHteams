"use client";

import { useState } from "react";
import { Copy, DoorOpen, LoaderCircle, Mail, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAccount } from "@/components/account/provider";
import { TeamMembers } from "@/components/account/team-members";
import { Button } from "@/components/ui/button";
import { buildInviteMailto, buildInviteMessage, formatInviteCode } from "@/lib/account/invite-message";
import type { TeamSpace } from "@/lib/account/types";

interface TeamSettingsProps {
  team: TeamSpace;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}

export function TeamSettings({ team, busy, setBusy }: TeamSettingsProps) {
  const { account, teamAction, setSettingsOpen } = useAccount();
  const otherTeams = (account?.teams ?? []).filter((item) => item.id !== team.id).length;
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: "regenerate" | "leave") {
    setBusy(true);
    setError(null);
    try {
      await teamAction({ action, expectedTeamId: team.id });
      if (action === "leave") {
        setSettingsOpen(false);
        toast.success(otherTeams > 0
          ? `${team.name} 팀에서 나왔습니다. 남은 다른 팀으로 이동했습니다.`
          : `${team.name} 팀에서 나왔습니다. 내 개인 일정은 그대로 남아 있습니다.`);
      } else {
        toast.success("새 초대코드를 만들었습니다. 이전 코드로는 더 이상 참가할 수 없습니다.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "팀 요청을 처리하지 못했습니다.");
    } finally {
      setBusy(false);
      setConfirmLeave(false);
    }
  }

  const inviteInput = { teamName: team.name, inviteCode: team.invite_code, origin: typeof window === "undefined" ? "" : window.location.origin };

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(buildInviteMessage(inviteInput));
      toast.success("초대 문구를 복사했습니다. 메신저나 메일에 붙여넣어 보내세요.");
    } catch {
      setError("복사하지 못했습니다. 코드를 직접 적어 전달해 주세요.");
    }
  }

  return (
    <div className="space-y-4 pb-1">
      <div className="rounded-xl bg-[#f1f6f1] p-3">
        <p className="text-xs text-slate-500">현재 팀</p>
        <p className="mt-1 truncate text-sm font-semibold text-teal-900">{team.name}{team.is_owner && <span className="ml-2 rounded bg-teal-100 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">팀장</span>}{team.can_write === false && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">읽기 전용</span>}</p>
      </div>
      <div className="space-y-2">
        <p className="text-sm font-medium">초대코드</p>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg bg-slate-50 px-3 py-2 text-center font-mono text-base tracking-[0.3em] text-slate-800" data-testid="team-invite-code">{formatInviteCode(team.invite_code)}</code>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void copyInvite()} title="접속 주소·참가 방법이 담긴 초대 문구 전체를 복사합니다"><Copy className="size-3.5" />복사</Button>
        </div>
        <a href={buildInviteMailto(inviteInput)} className="inline-flex items-center gap-1 text-xs text-teal-800 underline-offset-2 hover:underline" data-testid="team-invite-mail"><Mail className="size-3.5" />메일로 보내기</a>
        <p className="text-[11px] leading-5 text-slate-500">이 코드를 아는 사람은 누구나 팀에 참가할 수 있습니다. 코드가 퍼졌다면 새 코드를 만드세요.</p>
        {team.can_rotate_code && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run("regenerate")}>{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}새 초대코드 만들기</Button>}
      </div>
      <TeamMembers team={team} busy={busy} setBusy={setBusy} />
      <div className="space-y-2 border-t pt-4" data-testid="team-leave">
        {confirmLeave ? (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="alert">
            <p>팀을 나가면 이 팀의 과업·사무실·팀 일정을 볼 수 없고, 이 팀의 내 자리도 비워집니다. 다시 들어오려면 초대코드가 필요합니다. 내 개인 일정은 남습니다.{otherTeams > 0 ? " 나간 뒤에는 남은 다른 팀으로 이동합니다." : ""}{team.is_owner ? " 팀장이 나가면 가장 오래된 팀원이 팀장이 됩니다." : ""}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setConfirmLeave(false)}>취소</Button>
              <Button type="button" size="sm" disabled={busy} className="bg-red-700 text-white hover:bg-red-800" onClick={() => void run("leave")}>{busy && <LoaderCircle className="size-3.5 animate-spin" />}팀 나가기</Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" disabled={busy} className="text-red-700" onClick={() => setConfirmLeave(true)}><DoorOpen className="size-3.5" />팀 나가기</Button>
        )}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs leading-6 text-red-700">{error}</p>}
    </div>
  );
}
