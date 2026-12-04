import { NextResponse, type NextRequest } from "next/server";

import { AccountError, accountFailure, createAuthContext, jsonError, requireSameOrigin } from "@/lib/server-auth";

const TABLES = new Set(["projects", "nodes", "file_logs", "schedules", "project_memos", "office_layouts", "department_events", "team_members", "team_attendance", "team_presence", "project_members", "project_checklist_items", "project_memo_items"]);
const REQUEST_HEADERS = ["content-type", "accept", "prefer", "range", "range-unit", "if-match", "if-none-match"];
// The team the screen shows. The database answers nothing for a stale screen (another device switched teams).
const TEAM_HEADER = "x-teams-team";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESPONSE_HEADERS = ["content-type", "content-range", "range-unit", "preference-applied", "etag"];
// No screen writes anywhere near this much; refuse before reading or forwarding.
const MAX_BODY_BYTES = 1024 * 1024;
const TOO_LARGE = "요청이 너무 큽니다. 내용을 줄여서 다시 시도해 주세요.";

function staleScreen(): NextResponse {
  const response = jsonError("다른 기기에서 팀을 바꿨습니다. 새로고침한 뒤 다시 시도해 주세요.", 409);
  // Tells the browser client this 409 is a team mismatch, not a row conflict.
  response.headers.set("x-teams-team-check", "1");
  return response;
}

// Counts bytes while reading so a chunked body (no content-length) cannot fill memory. null = too large.
async function readCappedBody(request: NextRequest): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function handle(request: NextRequest, path: string[]) {
  const denied = requireSameOrigin(request);
  if (denied) return denied;
  // Never proxy auth, storage, arbitrary RPCs, schemas or user-supplied hosts.
  if (path.length !== 3 || path[0] !== "rest" || path[1] !== "v1" || !TABLES.has(path[2])) return jsonError("지원하지 않는 데이터 요청입니다.", 404);
  for (const header of ["accept-profile", "content-profile"]) {
    if (request.headers.has(header) && request.headers.get(header) !== "public") return jsonError("지원하지 않는 데이터 영역입니다.", 403);
  }
  const screenTeam = request.headers.get(TEAM_HEADER);
  if (screenTeam !== null && !uuidPattern.test(screenTeam)) return jsonError("화면의 팀 정보를 확인하지 못했습니다. 새로고침해 주세요.", 400);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return jsonError(TOO_LARGE, 413);
  let auth: ReturnType<typeof createAuthContext> | undefined;
  try {
    auth = createAuthContext(request);
    // Verify with Auth first. The cookie's embedded user is never authorization.
    const { data: userData, error: userError } = await auth.supabase.auth.getUser();
    if (userError || !userData.user) {
      if (userError && (userError.status === 0 || (userError.status ?? 0) >= 500)) throw new AccountError("로그인 서버에 연결하지 못했습니다.", 503);
      auth.clearSessionCookies();
      throw new AccountError("다시 로그인해 주세요.", 401);
    }
    if (screenTeam) {
      // A screen still showing another team (switched on another device) is told so plainly.
      // On lookup failure fall through: the database's own team rules still guard the row.
      const { data: member, error: memberError } = await auth.supabase.from("team_members")
        .select("team_id").eq("user_id", userData.user.id).maybeSingle();
      if (!memberError && member?.team_id && member.team_id !== screenTeam.toLowerCase()) return auth.applyCookies(staleScreen());
    }
    const { data: sessionData, error: sessionError } = await auth.supabase.auth.getSession();
    if (sessionError || !sessionData.session?.access_token) throw new AccountError("다시 로그인해 주세요.", 401);
    const headers = new Headers({ apikey: auth.config.key, authorization: `Bearer ${sessionData.session.access_token}` });
    REQUEST_HEADERS.forEach((name) => {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    });
    if (screenTeam) headers.set(TEAM_HEADER, screenTeam.toLowerCase());
    const raw = ["GET", "HEAD"].includes(request.method) ? "" : await readCappedBody(request);
    if (raw === null) return auth.applyCookies(jsonError(TOO_LARGE, 413));
    const upstream = await fetch(`${auth.config.url}/rest/v1/${path[2]}${request.nextUrl.search}`, {
      method: request.method, headers, body: raw || undefined, cache: "no-store", redirect: "error",
    });
    const responseHeaders = new Headers();
    RESPONSE_HEADERS.forEach((name) => {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    });
    const empty = request.method === "HEAD" || [204, 205, 304].includes(upstream.status);
    return auth.applyCookies(new NextResponse(empty ? null : await upstream.text(), { status: upstream.status, headers: responseHeaders }));
  } catch (error) {
    const response = accountFailure(error);
    return auth ? auth.applyCookies(response) : response;
  }
}

type Context = RouteContext<"/api/db/[...path]">;
export async function GET(request: NextRequest, context: Context) { return handle(request, (await context.params).path); }
export async function HEAD(request: NextRequest, context: Context) { return handle(request, (await context.params).path); }
export async function POST(request: NextRequest, context: Context) { return handle(request, (await context.params).path); }
export async function PATCH(request: NextRequest, context: Context) { return handle(request, (await context.params).path); }
export async function DELETE(request: NextRequest, context: Context) { return handle(request, (await context.params).path); }
