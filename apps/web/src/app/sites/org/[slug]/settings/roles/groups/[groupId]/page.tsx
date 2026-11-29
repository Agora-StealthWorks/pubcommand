import { can, type GroupAppLevel } from "@pubcommand/core";
import { tenantDb } from "@pubcommand/db";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GroupAccessForm } from "@/components/group-access-form";
import { ORG_ROLES_TABS, SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { groupAppSections } from "@/features/roles/group-access";
import { getOrgContext } from "@/lib/org";
import { addOrgGroupMember, deleteOrgGroup, removeOrgGroupMember, saveOrgGroupApps, updateOrgGroup } from "@/server/org-group-actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrgGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; groupId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug, groupId } = await params;
  const query = await searchParams;
  const ctx = await getOrgContext(slug);
  if (ctx.kind !== "ok") notFound();
  if (!can(ctx.subject, "settings.roles.manage", ctx.scope)) return <Denied />;
  if (!UUID.test(groupId)) notFound();
  const db = tenantDb(ctx.resolved.id);
  const group = await db.userGroup.findFirst({ where: { id: groupId } });
  if (!group) notFound();
  const [members, apps, memberships] = await Promise.all([
    db.userGroupMember.findMany({ where: { groupId }, select: { userId: true } }),
    db.userGroupApp.findMany({ where: { groupId } }),
    db.membership.findMany({
      where: { status: { in: ["ACTIVE", "INVITED"] } },
      select: { userId: true, user: { select: { email: true, name: true } } },
    }),
  ]);
  const inGroup = new Set(members.map((row) => row.userId));
  const people = memberships
    .map((row) => ({ userId: row.userId, label: row.user.name ? `${row.user.name} (${row.user.email})` : row.user.email }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const current: Record<string, GroupAppLevel> = Object.fromEntries(apps.map((row) => [row.moduleId, row.level]));

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title={group.name} description={group.description || "An organization group: its apps are added to each member's role."} />
      <SubTabs tabs={ORG_ROLES_TABS} active="groups" />
      <Link href="/settings/roles/groups" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
        ← All groups
      </Link>
      <Flash error={query.error} notice={query.notice} />

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">Apps</h2>
        <p className="mt-1 text-sm text-muted">Extra access members get in each app. Only apps this organization has are listed.</p>
        <div className="mt-3">
          <GroupAccessForm groupId={group.id} sections={groupAppSections(ctx.subject.entitledModuleIds)} current={current} action={saveOrgGroupApps} />
        </div>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">Members ({members.length})</h2>
        <form action={addOrgGroupMember} className="pc-form-row mt-3">
          <input type="hidden" name="groupId" value={group.id} />
          <select name="userId" required aria-label="Person to add" className="pc-control w-full md:max-w-sm">
            <option value="">Choose someone…</option>
            {people
              .filter((row) => !inGroup.has(row.userId))
              .map((row) => (
                <option key={row.userId} value={row.userId}>
                  {row.label}
                </option>
              ))}
          </select>
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Add to group
          </Button>
        </form>
        {members.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nobody yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {people
              .filter((row) => inGroup.has(row.userId))
              .map((row) => (
                <li key={row.userId} className="flex items-center justify-between gap-2 py-2">
                  <span className="pc-break text-sm">{row.label}</span>
                  <form action={removeOrgGroupMember}>
                    <input type="hidden" name="groupId" value={group.id} />
                    <input type="hidden" name="userId" value={row.userId} />
                    <button className="inline-flex min-h-11 items-center text-sm font-semibold text-[#b42318]">Remove</button>
                  </form>
                </li>
              ))}
          </ul>
        )}
      </section>

      <details className="rounded-xl border border-line bg-white p-4">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent">Rename or delete</summary>
        <form action={updateOrgGroup} className="pc-form-row mt-3">
          <input type="hidden" name="groupId" value={group.id} />
          <Input name="name" required maxLength={60} defaultValue={group.name} aria-label="Group name" className="md:max-w-xs" />
          <Input name="description" maxLength={300} defaultValue={group.description} aria-label="Description" className="md:max-w-sm" />
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Save
          </Button>
        </form>
        <form action={deleteOrgGroup} className="mt-3">
          <input type="hidden" name="groupId" value={group.id} />
          <button className="inline-flex min-h-11 items-center text-sm font-semibold text-[#b42318]">Delete this group</button>
        </form>
      </details>
    </div>
  );
}
