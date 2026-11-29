import { PLATFORM_PERMISSIONS, platformCan, type GroupAppLevel } from "@pubcommand/core";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GroupAccessForm } from "@/components/group-access-form";
import { CONSOLE_ROLES_TABS, SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { allModuleIds, groupAppSections } from "@/features/roles/group-access";
import {
  addPlatformGroupMember,
  deletePlatformGroup,
  removePlatformGroupMember,
  savePlatformGroupApps,
  updatePlatformGroup,
} from "@/server/role-template-actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PlatformGroupPage({
  params,
  searchParams,
}: {
  params: Promise<{ groupId: string }>;
  searchParams: Promise<{ q?: string; error?: string; notice?: string }>;
}) {
  const { groupId } = await params;
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageStaff)) return <Denied title="Only super admins can change platform groups" />;
  if (!UUID.test(groupId)) notFound();
  const group = await platformTx((tx) => tx.platformUserGroup.findUnique({ where: { id: groupId }, include: { members: true, apps: true } }));
  if (!group) notFound();
  const memberIds = group.members.map((row) => row.userId);
  const search = (query.q ?? "").trim().slice(0, 100);
  const [members, matches] = await Promise.all([
    rawPrisma().user.findMany({
      where: { id: { in: memberIds } },
      select: { id: true, email: true, name: true, _count: { select: { memberships: true } } },
      orderBy: { email: "asc" },
    }),
    search.length >= 2
      ? rawPrisma().user.findMany({
          where: {
            deletedAt: null,
            id: { notIn: memberIds },
            OR: [{ email: { contains: search, mode: "insensitive" } }, { name: { contains: search, mode: "insensitive" } }],
          },
          select: { id: true, email: true, name: true },
          orderBy: { email: "asc" },
          take: 20,
        })
      : Promise.resolve([]),
  ]);
  const current: Record<string, GroupAppLevel> = Object.fromEntries(group.apps.map((row) => [row.moduleId, row.level]));

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title={group.name} description={group.description || "A platform group: its apps are added to each member's role in every organization they belong to."} />
      <SubTabs tabs={CONSOLE_ROLES_TABS} active="groups" />
      <Link href="/roles?tab=groups" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
        ← All groups
      </Link>
      <Flash error={query.error} notice={query.notice} />

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">Apps</h2>
        <p className="mt-1 text-sm text-muted">Extra access members get in each app. In an organization that does not have an app, it does nothing.</p>
        <div className="mt-3">
          <GroupAccessForm groupId={group.id} sections={groupAppSections(allModuleIds())} current={current} action={savePlatformGroupApps} />
        </div>
      </section>

      <section className="rounded-xl border border-line bg-white p-4">
        <h2 className="text-base font-semibold">Members ({members.length})</h2>
        <form method="get" className="pc-form-row mt-3">
          <Input name="q" defaultValue={search} placeholder="Find people by email or name" aria-label="Find people" className="md:max-w-sm" />
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Search
          </Button>
        </form>
        {search.length >= 2 ? (
          matches.length === 0 ? (
            <p className="mt-2 text-sm text-muted">Nobody else matches “{search}”.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {matches.map((user) => (
                <li key={user.id} className="flex items-center justify-between gap-2 py-2">
                  <span className="pc-break text-sm">{user.name ? `${user.name} (${user.email})` : user.email}</span>
                  <form action={addPlatformGroupMember}>
                    <input type="hidden" name="groupId" value={group.id} />
                    <input type="hidden" name="userId" value={user.id} />
                    <Button type="submit" variant="secondary">
                      Add
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )
        ) : null}
        {members.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nobody yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {members.map((user) => (
              <li key={user.id} className="flex items-center justify-between gap-2 py-2">
                <span className="pc-break text-sm">
                  <Link href={`/users/${user.id}`} className="text-accent">
                    {user.name ? `${user.name} (${user.email})` : user.email}
                  </Link>
                  <span className="ml-2 text-muted">
                    {user._count.memberships} {user._count.memberships === 1 ? "organization" : "organizations"}
                  </span>
                </span>
                <form action={removePlatformGroupMember}>
                  <input type="hidden" name="groupId" value={group.id} />
                  <input type="hidden" name="userId" value={user.id} />
                  <button className="inline-flex min-h-11 items-center text-sm font-semibold text-[#b42318]">Remove</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <details className="rounded-xl border border-line bg-white p-4">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent">Rename or delete</summary>
        <form action={updatePlatformGroup} className="pc-form-row mt-3">
          <input type="hidden" name="groupId" value={group.id} />
          <Input name="name" required maxLength={60} defaultValue={group.name} aria-label="Group name" className="md:max-w-xs" />
          <Input name="description" maxLength={300} defaultValue={group.description} aria-label="Description" className="md:max-w-sm" />
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Save
          </Button>
        </form>
        <form action={deletePlatformGroup} className="mt-3">
          <input type="hidden" name="groupId" value={group.id} />
          <button className="inline-flex min-h-11 items-center text-sm font-semibold text-[#b42318]">Delete this group</button>
        </form>
      </details>
    </div>
  );
}
