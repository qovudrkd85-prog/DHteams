import { NextResponse, type NextRequest } from "next/server";

import { isMemberRole, toMemberEntries, type MemberProfileRow, type MemberRole, type MembershipRow } from "@/lib/account/member-roles";
import { AccountError, accountFailure, createAuthContext, readJson, requireSameOrigin, sessionPayload } from "@/lib/server-auth";

type TeamAction = "create" | "join" | "leave" | "regenerate" | "switch" | "setRole" | "remove";
const actions: readonly TeamAction[] = ["create", "join", "leave", "regenerate", "switch", "setRole", "remove"];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readAction(value: unknown): TeamAction {
  if (typeof value === "string" && (actions as readonly string[]).includes(value)) return value as TeamAction;
  throw new AccountError("요청을 확인해 주세요.");
}

function readName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || Array.from(name).length > 40) throw new AccountError("팀 이름은 1~40자로 입력해 주세요.");
  return name;
}

function readCode(value: unknown): string {
  const code = typeof value === "string" ? value.replace(/[\s-]/g, "").toUpperCase() : "";
  if (!/^[A-HJKMNP-Z2-9]{8}$/.test(code)) throw new AccountError("초대코드 8자리를 확인해 주세요.");
  return code;
}

function readTeamId(value: unknown): string {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new AccountError("바꿀 팀을 다시 선택해 주세요.");
  return value.toLowerCase();
}

function readMemberId(value: unknown): string {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new AccountError("팀원을 다시 선택해 주세요.");
  return value.toLowerCase();
}

function readRole(value: unknown): MemberRole {
  if (!isMemberRole(value)) throw new AccountError("권한은 팀장·쓰기·읽기 중에서 골라 주세요.");
  return value;
}

// Members of the team I am looking at (RLS: memberships of my active team, profiles of my team mates).
export async function GET(request: NextRequest) {
  let auth: ReturnType<typeof createAuthContext> | undefined;
  try {
    auth = createAuthContext(request);
    const account = await auth.getAccount();
    if (!account.team) return auth.applyCookies(NextResponse.json({ members: [] }));
    const teamId = account.team.id;
    const { data: memberships, error } = await auth.supabase.from("team_memberships")
      .select("member_id,role,joined_at").eq("team_id", teamId).order("joined_at");
    if (error) throw new AccountError("팀원 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 503);
    const rows = (memberships ?? []) as MembershipRow[];
    const ids = rows.map((row) => row.member_id);
    const { data: profiles, error: profileError } = ids.length
      ? await auth.supabase.from("team_members").select("id,name,role,avatar,color").in("id", ids)
      : { data: [], error: null };
    if (profileError) throw new AccountError("팀원 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", 503);
    const members = toMemberEntries(rows, (profiles ?? []) as MemberProfileRow[], account.member.id);
    return auth.applyCookies(NextResponse.json({ teamId, members }));
  } catch (error) {
    const response = accountFailure(error);
    return auth ? auth.applyCookies(response) : response;
  }
}

export async function POST(request: NextRequest) {
  const denied = requireSameOrigin(request);
  if (denied) return denied;
  let auth: ReturnType<typeof createAuthContext> | undefined;
  try {
    auth = createAuthContext(request);
    await auth.getAccount();
    const body = await readJson(request);
    const action = readAction(body.action);
    // Leave and code rotation act on the active team: send the team on screen so a stale screen is refused.
    // Role changes and removals always name the team on screen.
    if ((action === "setRole" || action === "remove") && body.expectedTeamId === undefined) throw new AccountError("팀 화면을 새로고침한 뒤 다시 시도해 주세요.");
    const screenTeam = body.expectedTeamId === undefined ? null : readTeamId(body.expectedTeamId);
    const guarded = <T extends { setHeader: (name: string, value: string) => T }>(builder: T): T =>
      screenTeam ? builder.setHeader("x-teams-team", screenTeam) : builder;
    const call =
      action === "create" ? auth.supabase.rpc("create_team", { p_name: readName(body.name) })
        : action === "join" ? auth.supabase.rpc("join_team", { p_code: readCode(body.code) })
          : action === "switch" ? auth.supabase.rpc("switch_team", { p_team: readTeamId(body.teamId) })
            : action === "leave" ? guarded(auth.supabase.rpc("leave_team"))
              : action === "setRole" ? guarded(auth.supabase.rpc("set_member_role", { p_member: readMemberId(body.memberId), p_role: readRole(body.role) }))
                : action === "remove" ? guarded(auth.supabase.rpc("remove_team_member", { p_member: readMemberId(body.memberId) }))
                  : guarded(auth.supabase.rpc("regenerate_team_code"));
    const { error } = await call;
    if (error) {
      if (["PGRST202", "42883", "42703", "42P01"].includes(error.code)) {
        throw new AccountError("팀 저장소가 준비되지 않았습니다. 관리자에게 팀 SQL 설치를 요청해 주세요.", 503);
      }
      const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : ["22023", "23514"].includes(error.code) ? 400 : 503;
      throw new AccountError(status === 503 ? "팀 정보를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요." : error.message, status);
    }
    return auth.applyCookies(NextResponse.json(sessionPayload(await auth.getAccount())));
  } catch (error) {
    const response = accountFailure(error);
    return auth ? auth.applyCookies(response) : response;
  }
}
