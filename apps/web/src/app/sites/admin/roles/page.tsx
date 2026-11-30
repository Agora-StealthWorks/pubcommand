import { LOCKED_ROLE_SLUGS, PLATFORM_PERMISSIONS, ROLE_APP_LEVEL_LABELS, platformCan } from "@pubcommand/core";
import { loadRoleTemplates, platformTx } from "@pubcommand/db";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { RoleAccessTable, type RoleColumn } from "@/components/role-access-table";
import { CONSOLE_ROLES_TABS, SubTabs } from "@/components/sub-tabs";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { readSession, readStaff } from "@/lib/auth";
import { allModuleIds, groupAppSections } from "@/features/roles/group-access";
import { roleAccessSections } from "@/lib/role-access";
import { createPlatformGroup, createRoleTemplate, deleteRoleTemplate, saveTemplateAccess, updateRoleTemplate } from "@/server/role-template-actions";

const BUILT_IN_ORDER = ["owner", "admin", "editor", "user"];

export default async function ConsoleRolesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; error?: string; notice?: string; saved?: string }>;
}) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.manageStaff)) return <Denied title="Only super admins can change platform roles and groups" />;
  const tab = query.tab === "groups" ? "groups" : "roles";
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Roles & groups"
        description="Platform roles apply to every organization: each one gets a role that follows these settings, app by app, unless its admins customize an app. Groups add app access on top of someone's role."
      />
      <SubTabs tabs={CONSOLE_ROLES_TABS} active={tab} />
      <Flash error={query.error} notice={query.saved ? undefined : query.notice} />
      {tab === "groups" ? <GroupsTab /> : <RolesTab saved={query.saved} notice={query.notice} />}
    </div>
  );
}

async function RolesTab({ saved, notice }: { saved?: string; notice?: string }) {
  const [templates, usage] = await Promise.all([
    loadRoleTemplates(),
    platformTx((tx) =>
      tx.role.findMany({
        where: { templateId: { not: null } },
        select: { templateId: true, _count: { select: { memberships: true, appOverrides: true } } },
      }),
    ),
  ]);
  const rank = (slug: string) => {
    const index = BUILT_IN_ORDER.indexOf(slug);
    return index === -1 ? BUILT_IN_ORDER.length : index;
  };
  const sorted = [...templates].sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name));
  const stats = (templateId: string) => {
    const rows = usage.filter((row) => row.templateId === templateId);
    return {
      organizations: rows.length,
      people: rows.reduce((sum, row) => sum + row._count.memberships, 0),
      customized: rows.filter((row) => row._count.appOverrides > 0).length,
    };
  };
  const columns: RoleColumn[] = sorted.map((template) => ({
    id: template.id,
    name: template.name,
    locked: LOCKED_ROLE_SLUGS.includes(template.slug),
    // Admin always keeps user and role management (pinned like an admin's own role).
    mine: template.slug === "admin",
    note: LOCKED_ROLE_SLUGS.includes(template.slug) ? "Always everything" : template.isSystem ? "Built in" : undefined,
  }));
  const { included } = roleAccessSections(allModuleIds());

  return (
    <>
      <details className="rounded-xl border border-line bg-white p-4">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent">Add or manage platform roles</summary>
        <form action={createRoleTemplate} className="pc-form-row mt-3">
          <Input name="name" required maxLength={60} placeholder="Role name, e.g. Copywriter" aria-label="New role name" className="md:max-w-xs" />
          <Input name="description" maxLength={300} placeholder="What it is for (optional)" aria-label="Description" className="md:max-w-sm" />
          <Button type="submit" variant="secondary" className="w-full md:w-auto">
            Add role
          </Button>
        </form>
        <p className="mt-2 text-sm text-muted">A new role is added to every organization with no access. Set its apps in the tables below.</p>
        <ul className="mt-3 divide-y divide-line">
          {sorted.map((template) => {
            const used = stats(template.id);
            return (
              <li key={template.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-center">
                <form action={updateRoleTemplate} className="pc-form-row md:flex-1">
                  <input type="hidden" name="templateId" value={template.id} />
                  <Input
                    name="name"
                    required
                    maxLength={60}
                    defaultValue={template.name}
                    readOnly={template.isSystem}
                    aria-label={`Name of ${template.name}`}
                    className="md:max-w-[12rem]"
                  />
                  <Input name="description" maxLength={300} defaultValue={template.description} aria-label={`Description of ${template.name}`} className="md:max-w-sm" />
                  <Button type="submit" variant="secondary" className="w-full md:w-auto">
                    Save
                  </Button>
                </form>
                <span className="text-sm text-muted">
                  {used.organizations} orgs · {used.people} {used.people === 1 ? "person" : "people"}
                  {used.customized > 0 ? ` · customized in ${used.customized}` : ""}
                </span>
                {template.isSystem ? (
                  <span className="text-xs text-muted">Built in</span>
                ) : (
                  <form action={deleteRoleTemplate}>
                    <input type="hidden" name="templateId" value={template.id} />
                    <button className="inline-flex min-h-11 items-center text-sm font-semibold text-[#b42318]">Delete</button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-muted">
          Deleting a role removes it from organizations where nobody has it; where people still have it, it stays as that organization&apos;s own role.
        </p>
      </details>

      {included.map((section) => {
        const keys = new Set(section.permissions.map((permission) => permission.key));
        const granted = Object.fromEntries(sorted.map((template) => [template.id, template.permissions.filter((key) => keys.has(key))]));
        const version = sorted.map((template) => `${template.id}:${granted[template.id]!.join(",")}`).join(";");
        return (
          <RoleAccessTable
            key={`${section.id}-${version}`}
            section={section}
            roles={columns}
            granted={granted}
            action={saveTemplateAccess}
            savedMessage={saved === section.id ? (notice ?? undefined) : undefined}
          />
        );
      })}
    </>
  );
}

async function GroupsTab() {
  const groups = await platformTx((tx) =>
    tx.platformUserGroup.findMany({ include: { apps: true, _count: { select: { members: true } } }, orderBy: { name: "asc" } }),
  );
  const sections = groupAppSections(allModuleIds());
  const summary = (apps: readonly { moduleId: string; level: keyof typeof ROLE_APP_LEVEL_LABELS }[]) =>
    apps
      .map((app) => {
        const section = sections.find((item) => item.id === app.moduleId);
        return section ? `${section.name}: ${ROLE_APP_LEVEL_LABELS[app.level]}` : null;
      })
      .filter(Boolean)
      .join(" · ") || "No apps yet";
  return (
    <section className="rounded-xl border border-line bg-white p-4">
      <h2 className="text-base font-semibold">Platform groups</h2>
      <p className="mt-1 text-sm text-muted">
        A platform group applies in every organization its members belong to, and only to apps that organization has. Organizations can also make their own groups.
      </p>
      <form action={createPlatformGroup} className="pc-form-row mt-3">
        <Input name="name" required maxLength={60} placeholder="Group name, e.g. Editors – MTA" aria-label="New group name" className="md:max-w-xs" />
        <Input name="description" maxLength={300} placeholder="What it is for (optional)" aria-label="Description" className="md:max-w-sm" />
        <Button type="submit" variant="secondary" className="w-full md:w-auto">
          Add group
        </Button>
      </form>
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No platform groups yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {groups.map((group) => (
            <li key={group.id} className="py-3">
              <Link href={`/roles/groups/${group.id}`} className="inline-flex min-h-11 items-center font-semibold text-accent">
                {group.name}
              </Link>
              <span className="ml-2 text-sm text-muted">
                {group._count.members} {group._count.members === 1 ? "person" : "people"}
              </span>
              {group.description ? <p className="text-sm text-muted">{group.description}</p> : null}
              <p className="text-sm">{summary(group.apps)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
