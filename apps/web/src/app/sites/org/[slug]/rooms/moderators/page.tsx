import { Button } from "@pubcommand/ui";
import { tenantDb } from "@pubcommand/db";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { CHATROOM_LABEL_HELP, CHATROOM_LABEL_MAX, CHATROOM_ROLES, CHATROOM_ROLE_LABELS, isChatroomRole } from "@/features/live-rooms-sso/roles";
import { saveModeratorAction } from "@/features/rooms/moderator-actions";
import { roomsPage } from "@/features/rooms/guard";

/**
 * Live Rooms → Moderators: give the organization's people a chat role (moderator, host, admin, guest
 * expert) and a chat label. Same record as Settings → Users → a person → Live Rooms chat role.
 */
export default async function ModeratorsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx } = access;
  const db = tenantDb(ctx.resolved.id);
  const [members, agents, brands] = await Promise.all([
    db.membership.findMany({
      where: { status: { in: ["ACTIVE", "INVITED"] }, user: { deletedAt: null } },
      select: { id: true, userId: true, brandId: true, chatroomRole: true, chatroomLabel: true, status: true, user: { select: { name: true, email: true } } },
    }),
    db.aiAgent.findMany({ select: { userId: true } }),
    db.brand.findMany({ select: { id: true, name: true } }),
  ]);
  const agentIds = new Set(agents.map((agent) => agent.userId));
  const people = members
    .filter((member) => !agentIds.has(member.userId))
    .sort((a, b) => Number(b.chatroomRole !== "none") - Number(a.chatroomRole !== "none") || (a.user.name || a.user.email).localeCompare(b.user.name || b.user.email));
  const brandName = new Map(brands.map((brand) => [brand.id, brand.name]));
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        People with a chat role are signed in to your rooms&apos; chat as staff when they open a room from PubCommand. Moderators, hosts and admins can moderate and post in locked channels; guest
        experts get a badge. The chat label is the name shown on their messages instead of the role (like &ldquo;Publisher&rdquo;). The same setting is in Settings → Users.
      </p>
      <ul className="max-w-4xl divide-y divide-line rounded-xl border border-line bg-white">
        {people.map((member) => {
          const self = member.userId === ctx.auth.user.id;
          const scope = member.brandId ? `${brandName.get(member.brandId) ?? "One brand"} only` : "All brands";
          return (
            <li key={member.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-semibold [overflow-wrap:anywhere]">{member.user.name || member.user.email}</p>
                <p className="text-xs text-muted [overflow-wrap:anywhere]">
                  {member.user.name ? `${member.user.email} · ` : ""}
                  {scope}
                  {member.status === "INVITED" ? " · Invited" : ""}
                </p>
              </div>
              {self ? (
                <p className="text-sm text-muted">{isChatroomRole(member.chatroomRole) ? CHATROOM_ROLE_LABELS[member.chatroomRole] : "None"} (you can&apos;t change your own)</p>
              ) : (
                <form action={saveModeratorAction} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="userId" value={member.userId} />
                  <select name="chatroomRole" aria-label={`Chat role for ${member.user.name || member.user.email}`} defaultValue={member.chatroomRole} className="pc-control w-40">
                    {CHATROOM_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {CHATROOM_ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                  <input
                    name="chatroomLabel"
                    aria-label={`Chat label for ${member.user.name || member.user.email}`}
                    placeholder="Chat label"
                    title={CHATROOM_LABEL_HELP}
                    maxLength={CHATROOM_LABEL_MAX}
                    defaultValue={member.chatroomLabel}
                    className="pc-control w-36"
                  />
                  <Button type="submit" variant="secondary">
                    Save
                  </Button>
                </form>
              )}
            </li>
          );
        })}
        {people.length === 0 ? <li className="p-4 text-sm text-muted">No one in this organization yet.</li> : null}
      </ul>
    </div>
  );
}
