// Invite text for a team: copied to the clipboard or opened in the sender's mail program (mailto).
// No server email: the app does not know members' real addresses.

export interface InviteInput {
  teamName: string;
  inviteCode: string;
  /** Site address, usually window.location.origin. Empty when unknown. */
  origin: string;
}

export function formatInviteCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function buildInviteSubject(teamName: string): string {
  return `[Teams] ${teamName} 팀 초대`;
}

export function buildInviteMessage({ teamName, inviteCode, origin }: InviteInput): string {
  const address = origin.trim().replace(/\/+$/, "");
  const lines = [
    `${teamName} 팀에 초대합니다.`,
    "",
    ...(address ? [`접속 주소: ${address}`] : []),
    `초대코드: ${formatInviteCode(inviteCode)}`,
    "",
    "참가 방법",
    `1. ${address ? "접속 주소에서" : "Teams에서"} 회원가입(이미 계정이 있으면 로그인)`,
    "2. 이름·직책 설정",
    "3. 팀 참가 → 위 초대코드 입력",
    "",
    "처음에는 읽기 권한으로 참가합니다. 팀장이 쓰기 권한을 줍니다.",
  ];
  return lines.join("\n");
}

/** mailto link without a recipient; line breaks are CRLF as RFC 6068 asks. */
export function buildInviteMailto(input: InviteInput): string {
  const subject = encodeURIComponent(buildInviteSubject(input.teamName));
  const body = encodeURIComponent(buildInviteMessage(input).replace(/\n/g, "\r\n"));
  return `mailto:?subject=${subject}&body=${body}`;
}
