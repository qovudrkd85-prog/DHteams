// Team member roles: owner (팀장) / member (쓰기) / viewer (읽기). The database (schema-member-roles.sql) enforces them;
// these helpers only shape data for the session and the members list.

export const MEMBER_ROLES = ["owner", "member", "viewer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const ROLE_LABELS: Record<MemberRole, string> = { owner: "팀장", member: "쓰기", viewer: "읽기" };

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === "string" && (MEMBER_ROLES as readonly string[]).includes(value);
}

export function canWriteRole(role: unknown): boolean {
  return role === "owner" || role === "member";
}

/** Screen write switch: only an explicit can_write=false (viewer) is read-only; no team or legacy stays writable. */
export function canEditTeam(team: { can_write?: boolean } | null | undefined): boolean {
  return team?.can_write !== false;
}

export interface TeamRoleFlags {
  role: MemberRole;
  can_write: boolean;
}

/** Legacy DB (no memberships table) has no roles: everyone keeps write access. */
export function teamRoleFlags(role: unknown, legacy: boolean, isOwner = false): TeamRoleFlags {
  if (legacy) return { role: isOwner ? "owner" : "member", can_write: true };
  const known: MemberRole = isMemberRole(role) ? role : "viewer";
  return { role: known, can_write: canWriteRole(known) };
}

export interface MembershipRow {
  member_id: string;
  role: string;
  joined_at: string;
}

export interface MemberProfileRow {
  id: string;
  name: string;
  role: string;
  avatar: string;
  color: string;
}

export interface TeamMemberEntry {
  member_id: string;
  name: string;
  /** Job title (team_members.role), not a permission. */
  title: string;
  avatar: string;
  color: string;
  role: MemberRole;
  joined_at: string;
  is_me: boolean;
}

const roleOrder: Record<MemberRole, number> = { owner: 0, member: 1, viewer: 2 };

export function toMemberEntries(memberships: MembershipRow[], profiles: MemberProfileRow[], meId: string): TeamMemberEntry[] {
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  return memberships.flatMap((row) => {
    const profile = byId.get(row.member_id);
    if (!profile) return [];
    const role: MemberRole = isMemberRole(row.role) ? row.role : "viewer";
    return [{
      member_id: row.member_id, name: profile.name, title: profile.role, avatar: profile.avatar, color: profile.color,
      role, joined_at: row.joined_at, is_me: row.member_id === meId,
    }];
  }).sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.joined_at.localeCompare(b.joined_at));
}

/** Reason the change is refused up front, or null. */
export function roleChangeBlock(entries: TeamMemberEntry[], memberId: string, nextRole: MemberRole): string | null {
  const target = entries.find((entry) => entry.member_id === memberId);
  if (!target || target.role !== "owner" || nextRole === "owner") return null;
  return entries.some((entry) => entry.role === "owner" && entry.member_id !== memberId) ? null : "팀장은 최소 1명 있어야 합니다.";
}
