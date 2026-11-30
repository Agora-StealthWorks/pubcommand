import { defaultPlanChoice, NICHE_LABELS, NICHES, organizationPublicUrl } from "@pubcommand/core";
import { Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { MemberRow } from "./member-row";
import { OrgSlugField } from "./org-slug-field";
import { TableScroll } from "./table-scroll";

const secondaryLink =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink";

type FormAction = (formData: FormData) => void | Promise<void>;

export type OrganizationListItem = {
  id: string;
  name: string;
  slug: string;
  planId: string;
  planName: string;
  seatsUsed: number;
  seatLimit: number;
  brands: number;
  workspaces: number;
  suspended: boolean;
  deleted?: boolean;
  /** Active and invited people (agents not counted). Defaults to seatsUsed. */
  members?: number;
  /** Apps the organization can use right now (Settings not counted). */
  appsEnabled?: number;
  createdAt?: string | null;
  /** The organization's own site (buildSiteUrl), opened in a new tab. */
  openUrl?: string;
  /** Its logo (the first branded brand's), from features/orgs/org-logo.ts. */
  logo?: { src: string; background: string | null; alt: string } | null;
};

/** An organization's logo, or its initial in a tile when it has none. */
function OrgLogoTile({ organization, size }: { organization: Pick<OrganizationListItem, "name" | "logo">; size: "sm" | "lg" }) {
  const box = size === "lg" ? "h-14 w-28" : "h-9 w-16";
  if (organization.logo) {
    return (
      <span className={`flex shrink-0 items-center justify-center rounded-md border border-line px-1.5 ${box}`} style={organization.logo.background ? { background: organization.logo.background } : { background: "#ffffff" }}>
        <img src={organization.logo.src} alt={organization.logo.alt} className="max-h-full max-w-full object-contain" loading="lazy" />
      </span>
    );
  }
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-md bg-[#1f2a44] font-semibold text-white ${box}`}>
      {organization.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

const primaryLink =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md border border-accent bg-accent px-4 text-sm font-semibold text-white sm:w-auto";
const rowButton = "inline-flex min-h-11 items-center justify-center rounded-md border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-canvas";

function statusOf(organization: OrganizationListItem): { text: string; tone: string } {
  if (organization.deleted) return { text: "Deleted", tone: "bg-[#fef3f2] text-[#b42318]" };
  if (organization.suspended) return { text: "Suspended", tone: "bg-[#fffaeb] text-[#b54708]" };
  return { text: "Active", tone: "bg-[#ecfdf3] text-[#067647]" };
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Admin → Organizations: one row per organization, with Edit (the console page) and Open org (its own site). */
export function OrganizationsList({
  organizations,
  rootDomain,
  canCreate,
  query = "",
  listPath = "/orgs",
  hiddenParams = {},
  newHref = "/orgs/new",
  detailHref = (id: string) => `/orgs/${id}`,
  tabs,
}: {
  organizations: OrganizationListItem[];
  rootDomain: string;
  canCreate: boolean;
  query?: string;
  listPath?: string;
  /** Kept on search (e.g. show=deleted). */
  hiddenParams?: Record<string, string>;
  newHref?: string;
  detailHref?: (id: string) => string;
  /** Active / Deleted tabs (SubTabs), shown under the heading. */
  tabs?: React.ReactNode;
}) {
  return (
    <div>
      <div className={`${tabs ? "mb-4" : "mb-6"} flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between`}>
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold tracking-tight text-ink">Organizations</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Every organization on PubCommand. Edit opens its console page; Open org opens its own site in a new tab.</p>
        </div>
        {canCreate ? (
          <Link href={newHref} className={primaryLink}>
            New organization
          </Link>
        ) : null}
      </div>
      {tabs}
      <form action={listPath} method="get" className="pc-form-row mb-4">
        {Object.entries(hiddenParams).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Input name="q" defaultValue={query} aria-label="Search organizations" placeholder="Search name or slug" autoComplete="off" className="sm:max-w-sm" />
        <Button type="submit" className="w-full sm:w-auto">
          Search
        </Button>
      </form>
      {organizations.length === 0 ? (
        <div className="rounded-lg border border-line bg-white px-3 py-8 text-center">
          <p className="font-semibold text-ink">{query ? "No organizations match" : "No organizations yet"}</p>
          {query ? null : <p className="mx-auto mt-1 max-w-sm text-sm text-muted">Create one to give it a subdomain, a plan, and a first admin.</p>}
          {canCreate && !query ? (
            <Link href={newHref} className={`${primaryLink} mt-4`}>
              Create
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-white">
          <TableScroll>
            <table className="w-full min-w-[56rem] border-collapse text-sm" aria-label="Organizations">
              <thead className="text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Name</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Slug</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Brands</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Members</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Apps on</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Created</th>
                  <th scope="col" className="px-2 py-2 font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {organizations.map((organization) => {
                  const status = statusOf(organization);
                  const openUrl = organization.openUrl ?? organizationPublicUrl(organization.slug, rootDomain);
                  return (
                    <tr key={organization.id} className="border-t border-line align-middle">
                      <td className="px-3 py-2">
                        <Link href={detailHref(organization.id)} className="inline-flex min-h-11 items-center gap-3 break-words font-semibold text-ink">
                          <OrgLogoTile organization={organization} size="sm" />
                          {organization.name}
                        </Link>
                      </td>
                      <td className="pc-break px-2 py-2 font-mono text-xs text-muted">{organization.slug}</td>
                      <td className="px-2 py-2">{organization.brands}</td>
                      <td className="px-2 py-2">{organization.members ?? organization.seatsUsed}</td>
                      <td className="px-2 py-2">{organization.appsEnabled ?? ""}</td>
                      <td className="px-2 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${status.tone}`}>{status.text}</span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-xs text-muted">{shortDate(organization.createdAt)}</td>
                      <td className="px-2 py-2">
                        <div className="flex justify-end gap-2">
                          <Link href={detailHref(organization.id)} className={rowButton}>
                            Edit
                          </Link>
                          {organization.deleted ? null : (
                            <a href={openUrl} target="_blank" rel="noopener noreferrer" className={rowButton}>
                              Open org
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}
    </div>
  );
}

export function NewOrganizationForm({
  action,
  plans,
  rootDomain,
  listHref = "/orgs",
}: {
  action?: FormAction;
  plans: { id: string; name: string; key?: string }[];
  rootDomain: string;
  listHref?: string;
}) {
  const keyed = plans.flatMap((plan) => (plan.key ? [{ id: plan.id, key: plan.key }] : []));
  const selectedId = defaultPlanChoice(keyed)?.id ?? plans[0]?.id ?? "";
  return (
    <div className="mx-auto w-full max-w-lg">
      <Link href={listHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
        Organizations
      </Link>
      <h1 className="break-words text-2xl font-semibold tracking-tight text-ink">New organization</h1>
      <p className="mt-1 text-sm text-muted">
        The subdomain is lowercase and must be unique. Reserved names such as admin, app, www, and api are blocked.
      </p>
      {plans.length === 0 ? (
        <div className="mt-6 rounded-lg border border-line bg-white p-4">
          <p className="text-sm">No plans exist yet. PubCommand creates its default plans when it starts; restart the service, then come back to this form.</p>
        </div>
      ) : (
        <form action={action} className="mt-6 space-y-4 rounded-lg border border-line bg-white p-4">
          <div>
            <Label htmlFor="org-name">Organization name</Label>
            <Input id="org-name" name="name" required autoComplete="organization" className="mt-1" />
          </div>
          <OrgSlugField rootDomain={rootDomain} />
          <div>
            <Label htmlFor="org-plan">Plan</Label>
            <select id="org-plan" name="planId" required className="pc-control mt-1 w-full" defaultValue={selectedId}>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="org-niche">Niche</Label>
            <select id="org-niche" name="niche" required className="pc-control mt-1 w-full" defaultValue="finance">
              {NICHES.map((niche) => (
                <option key={niche} value={niche}>
                  {NICHE_LABELS[niche]}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">Sets the first brand&apos;s niche: its default apps, AI compliance rules and which Master Brain knowledge it gets. Health and finance knowledge never mix.</p>
          </div>
          <div>
            <Label htmlFor="org-admin-email">First admin email</Label>
            <Input id="org-admin-email" name="adminEmail" type="email" required autoComplete="email" className="mt-1" />
          </div>
          <Button type={action ? "submit" : "button"} className="w-full">
            Create organization
          </Button>
        </form>
      )}
    </div>
  );
}

export type OrganizationMemberRow = {
  id: string;
  email: string;
  roleId: string;
  roleName: string;
  status: "ACTIVE" | "INVITED" | "DISABLED";
};

function statusLabel(status: OrganizationMemberRow["status"]) {
  if (status === "ACTIVE") return "Active";
  if (status === "INVITED") return "Invited";
  return "Removed";
}

export function OrganizationDetail({
  organization,
  plans,
  roles,
  members,
  rootDomain,
  selfIsAdmin,
  canManage,
  canPlan,
  canSuspend,
  canImpersonate,
  listHref = "/orgs",
  workspace,
  actions,
  children,
}: {
  organization: OrganizationListItem;
  plans: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  members: OrganizationMemberRow[];
  rootDomain: string;
  selfIsAdmin: boolean;
  canManage: boolean;
  canPlan: boolean;
  canSuspend: boolean;
  canImpersonate: boolean;
  listHref?: string;
  /**
   * "Open workspace" for the staff member looking at this page. `member`: they belong to it.
   * `super_admin`: the platform super admin may open any organization. `none`: they must add
   * themselves as admin or view as a member first (nothing is granted from this link).
   */
  workspace?: { href: string; access: "member" | "super_admin" | "none" };
  children?: React.ReactNode;
  actions?: {
    addMember?: FormAction;
    removeMember?: FormAction;
    changeRole?: FormAction;
    addSelf?: FormAction;
    changePlan?: FormAction;
    suspend?: FormAction;
    impersonate?: FormAction;
  };
}) {
  const publicUrl = organizationPublicUrl(organization.slug, rootDomain);
  const detailPath = `/orgs/${organization.id}`;
  // Impersonate, Suspend and "Add me as admin" sit in a collapsed "More actions" section.
  const showMore = canManage || ((canImpersonate || canSuspend) && !organization.deleted);
  return (
    <div className="space-y-4">
      <Link href={listHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
        Organizations
      </Link>
      <header>
        <div className="flex min-w-0 items-center gap-3">
          <OrgLogoTile organization={organization} size="lg" />
          <h1 className="break-words text-2xl font-semibold tracking-tight text-ink">{organization.name}</h1>
        </div>
        <p className="mt-1 text-sm text-muted">
          {organization.deleted ? "Deleted. " : organization.suspended ? "Suspended. " : ""}
          {organization.seatsUsed}/{organization.seatLimit} seats · {organization.brands} brands · {organization.workspaces} workspaces
        </p>
      </header>
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Subdomain</h2>
        <a href={publicUrl} className="pc-break mt-2 block text-sm font-semibold text-accent">
          {publicUrl}
        </a>
        {workspace && workspace.access !== "none" && !organization.deleted ? (
          <div className="mt-3">
            <a href={workspace.href} className={primaryLink} data-testid="open-workspace">
              Open org
            </a>
            <p className="mt-2 text-xs text-muted">
              {workspace.access === "member" ? "You are a member. Use the organization switcher at the top right to come back here." : "You are not a member. As super admin you can still open any organization."}
            </p>
          </div>
        ) : workspace && !organization.deleted ? (
          <p className="mt-3 text-sm text-muted" data-testid="open-workspace-none">
            You are not a member, so you cannot open it yet.{" "}
            {canManage ? (
              <>
                <a href="#add-self" className="font-semibold text-accent">Add yourself as admin</a>
                {canImpersonate ? " or " : "."}
              </>
            ) : null}
            {canImpersonate ? (
              <>
                <a href="#impersonate" className="font-semibold text-accent">view it as a member</a>.
              </>
            ) : null}
            {!canManage && !canImpersonate ? "Ask a super admin to add you." : null}
          </p>
        ) : (
          <a href={publicUrl} className={`${secondaryLink} mt-3 w-full sm:w-auto`}>
            Open org
          </a>
        )}
      </section>
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Plan</h2>
        <p className="mt-2 font-semibold">{organization.planName}</p>
        {canPlan && plans.length > 0 ? (
          <form action={actions?.changePlan} className="pc-form-row mt-3">
            <input type="hidden" name="organizationId" value={organization.id} />
            <select name="planId" aria-label="Plan" className="pc-control w-full" defaultValue={organization.planId}>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </select>
            <Button type={actions?.changePlan ? "submit" : "button"} className="w-full sm:w-auto">
              Change plan
            </Button>
          </form>
        ) : null}
      </section>
      <section id="members" className="scroll-mt-4 rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Members</h2>
        {members.length === 0 ? <p className="mt-2 text-sm text-muted">No members yet.</p> : null}
        <ul className="mt-2">
          {members.map((member) => (
            <MemberRow
              key={member.id}
              title={member.email}
              detail={`${member.roleName} · ${statusLabel(member.status)}`}
              organizationId={organization.id}
              membershipId={member.id}
              roleId={member.roleId}
              roles={roles}
              roleLabel={`Role for ${member.email}`}
              editable={canManage && member.status !== "DISABLED"}
              actions={{ changeRole: actions?.changeRole, removeMember: actions?.removeMember }}
            />
          ))}
        </ul>
        {canManage && roles.length > 0 ? (
          <form action={actions?.addMember} className="pc-form-row mt-4 border-t border-line pt-4">
            <input type="hidden" name="organizationId" value={organization.id} />
            <Input name="email" type="email" required placeholder="person@example.com" aria-label="Member email" />
            <select name="roleId" aria-label="Role" className="pc-control w-full" defaultValue={roles[0]?.id}>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            <Button type={actions?.addMember ? "submit" : "button"} className="w-full sm:w-auto">
              Add member
            </Button>
          </form>
        ) : null}
      </section>
      {showMore ? (
        <details id="more-actions" className="scroll-mt-4 rounded-lg border border-line bg-white" open={workspace?.access === "none" && !organization.deleted}>
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">More actions</summary>
          <div className="divide-y divide-line border-t border-line">
            {canManage ? (
              <div id="add-self" className="scroll-mt-4 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Add me as admin</h2>
                {selfIsAdmin ? (
                  <p className="mt-2 text-sm text-muted">You already administer this organization.</p>
                ) : (
                  <form action={actions?.addSelf} className="mt-3">
                    <input type="hidden" name="organizationId" value={organization.id} />
                    <Button type={actions?.addSelf ? "submit" : "button"} variant="secondary" className="w-full sm:w-auto">
                      Add me as admin
                    </Button>
                  </form>
                )}
              </div>
            ) : null}
            {canImpersonate && !organization.deleted ? (
              <div id="impersonate" className="scroll-mt-4 p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Impersonate</h2>
                <form action={actions?.impersonate} className="pc-form-row mt-3">
                  <input type="hidden" name="organizationId" value={organization.id} />
                  <Input name="email" type="email" required placeholder="member@example.com" aria-label="Member email to impersonate" />
                  <Button type={actions?.impersonate ? "submit" : "button"} className="w-full sm:w-auto">
                    Impersonate
                  </Button>
                </form>
              </div>
            ) : null}
            {canSuspend && !organization.deleted ? (
              <div className="p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Access</h2>
                <p className="mt-2 text-sm text-muted">
                  {organization.suspended ? "Members cannot open this organization while it is suspended." : "Suspending blocks every member until you reactivate it."}
                </p>
                <form action={actions?.suspend} className="mt-3">
                  <input type="hidden" name="organizationId" value={organization.id} />
                  <input type="hidden" name="suspend" value={organization.suspended ? "0" : "1"} />
                  <input type="hidden" name="next" value={detailPath} />
                  <Button type={actions?.suspend ? "submit" : "button"} variant="danger" className="w-full sm:w-auto">
                    {organization.suspended ? "Reactivate" : "Suspend"}
                  </Button>
                </form>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
      {children}
    </div>
  );
}
