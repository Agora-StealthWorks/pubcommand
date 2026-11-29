import { can, ROLE_APP_LEVEL_LABELS, type GroupAppLevel } from "@pubcommand/core";
import { platformTx, tenantDb } from "@pubcommand/db";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ORG_ROLES_TABS, SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { groupAppSections } from "@/features/roles/group-access";
import { getOrgContext } from "@/lib/org";
import { createOrgGroup } from "@/server/org-group-actions";

export default async function OrgGroupsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!can(ctx.subject, "settings.roles.manage", ctx.scope)) return <Denied />;
  const db = tenantDb(ctx.resolved.id);
  const [groups, members, apps, memberships] = await Promise.all([
    db.userGroup.findMany({ orderBy: { name: "asc" } }),
    db.userGroupMember.findMany({ select: { groupId: true } }),
    db.userGroupApp.findMany({ select: { groupId: true, moduleId: true, level: true } }),
    db.membership.findMany({ where: { status: { in: ["ACTIVE", "INVITED"] } }, select: { userId: true, user: { select: { email: true, name: true } } } }),
  ]);
  const userIds = memberships.map((row) => row.userId);
  const platformGroups =
    userIds.length === 0
      ? []
      : await platformTx((tx) =>
          tx.platformUserGroup.findMany({
            where: { members: { some: { userId: { in: userIds } } } },
            select: { id: true, name: true, description: true, members: { where: { userId: { in: userIds } }, select: { userId: true } }, apps: true },
            orderBy: { name: "asc" },
          }),
        );
  // Only apps this organization has are shown; a platform group's other apps do nothing here.
  const sections = groupAppSections(ctx.subject.entitledModuleIds);
  const summary = (rows: readonly { moduleId: string; level: GroupAppLevel }[]) =>
    rows
      .map((row) => {
        const section = sections.find((item) => item.id === row.moduleId);
        return section ? `${section.name}: ${ROLE_APP_LEVEL_LABELS[row.level]}` : null;
      })
      .filter(Boolean)
      .join(" · ") || "No apps yet";
  const person = (userId: string) => {
    const user = memberships.find((row) => row.userId === userId)?.user;
    return user?.name || user?.email || "Someone";
  };

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Roles & access"
        description="Groups give their members extra app access on top of their role. Someone's own app access in Users still wins, and a group never reaches an app this organization does not have."
      />
      <SubTabs tabs={ORG_ROLES_TABS} active="groups" />
      <Flash error={query.error} notice={query.notice} />

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">This organization&apos;s groups</h2>
        <form action={createOrgGroup} className="pc-form-row mt-3">
          <Input name="name" required maxLength={60} placeholder="Group name, e.g. Copywriters" aria-label="New group name" className="md:max-w-xs" />
          <Input name="description" maxLength={300} placeholder="What it is for (optional)" aria-label="Description" className="md:max-w-sm" />
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Add group
          </Button>
        </form>
        {groups.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No groups yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {groups.map((group) => {
              const count = members.filter((row) => row.groupId === group.id).length;
              return (
                <li key={group.id} className="py-3">
                  <Link href={`/settings/roles/groups/${group.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent">
                    {group.name}
                  </Link>
                  <span className="ml-2 text-sm text-muted">
                    {count} {count === 1 ? "person" : "people"}
                  </span>
                  {group.description ? <p className="text-sm text-muted">{group.description}</p> : null}
                  <p className="text-sm">{summary(apps.filter((row) => row.groupId === group.id))}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {platformGroups.length > 0 ? (
        <section className="rounded-xl border border-line bg-white p-4">
          <h2 className="text-base font-semibold">Platform groups</h2>
          <p className="mt-1 text-sm text-muted">Set by PubCommand for people in several organizations. Shown here for the people in this organization; you cannot change them.</p>
          <ul className="mt-3 divide-y divide-line">
            {platformGroups.map((group) => (
              <li key={group.id} className="py-3">
                <span className="font-semibold">{group.name}</span>{" "}
                <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Platform</span>
                {group.description ? <p className="text-sm text-muted">{group.description}</p> : null}
                <p className="text-sm">{summary(group.apps)}</p>
                <p className="text-sm text-muted">Members here: {group.members.map((row) => person(row.userId)).join(", ")}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
