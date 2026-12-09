import { ASSIGNABLE_PLATFORM_ROLES, PLATFORM_STAFF_MANAGER_EMAIL, adminSuperAdminBlock, assignablePlatformRoles, type PlatformRole } from "@pubcommand/core";
import { Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { Avatar, avatarSrc } from "./avatar";
import { BulkInviteForm } from "./bulk-invite-form";
import { chatroomRoleLabel } from "@/features/live-rooms-sso/roles";
import { MemberRow } from "./member-row";
import { TableScroll } from "./table-scroll";

type FormAction = (formData: FormData) => void | Promise<void>;

export type UserListRow = {
  id: string;
  email: string;
  name: string | null;
  disabled: boolean;
  deleted?: boolean;
  /** Active platform staff role, or null. */
  staffRole: string | null;
  /** Organizations (active and invited memberships) with their role there, primary (first joined) first. */
  organizations: { name: string; role: string }[];
  /** Profile picture version (UserAvatar.updatedAt in ms), or null for initials. */
  avatarVersion?: number | null;
  /** Latest session activity (ISO), or null when never signed in / signed out everywhere. */
  lastActiveAt?: string | null;
};

export type UsersFilter = { query: string; staffOnly: boolean; disabledOnly: boolean };

const linkClass = "inline-flex min-h-11 items-center break-words font-semibold text-ink";

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** SUPER_ADMIN → "Super admin" (the stored value stays the enum). */
function staffRoleLabel(role: string): string {
  if (role === "BILLING") return "Billing (retired)";
  const words = role.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Super admins and admins reach every organization from the console. */
function platformAdmin(role: string | null | undefined): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

const staffBadge: Record<string, string> = {
  SUPER_ADMIN: "bg-[#f4f3ff] text-[#5925dc]",
  ADMIN: "bg-[#f5f3ff] text-[#6d28d9]",
  SUPPORT: "bg-[#eff8ff] text-[#175cd3]",
  BILLING: "bg-[#fdf2fa] text-[#c11574]",
  OPS: "bg-[#ecfdf3] text-[#067647]",
};

/**
 * Admin → Users: every account in one table (people and PubCommand staff). Search, "Staff only"
 * and "Disabled" filters; staff roles can be changed in the row by whoever may manage staff.
 */
export function UsersList({
  users,
  filter,
  listPath = "/users",
  detailHref = (id: string) => `/users/${id}`,
  viewerId,
  viewerRole,
  canManageStaff = false,
  staffTwoFactor = false,
  actions,
  organizationChoices,
}: {
  users: UserListRow[];
  filter: UsersFilter;
  listPath?: string;
  detailHref?: (id: string) => string;
  viewerId?: string;
  /** The viewer's staff role: admins get no Super admin option and cannot edit super admins. */
  viewerRole?: PlatformRole | null;
  canManageStaff?: boolean;
  /** Staff 2FA is required (the invite note mentions enrollment only then). */
  staffTwoFactor?: boolean;
  actions?: { saveStaff?: FormAction; inviteStaff?: FormAction; inviteToOrganization?: FormAction };
  /** "organizationId|roleId" choices for "Invite people to an organization" (console staff who manage organizations). */
  organizationChoices?: { value: string; label: string }[];
}) {
  const filtered = Boolean(filter.query || filter.staffOnly || filter.disabledOnly);
  const chip = "inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-white px-3 text-sm";
  return (
    <div className="min-w-0">
      <form action={listPath} method="get" className="mb-4 flex flex-wrap items-center gap-2">
        <Input
          name="q"
          defaultValue={filter.query}
          aria-label="Search users"
          placeholder="Search name, email or organization"
          autoComplete="off"
          className="min-w-0 flex-1 sm:max-w-sm"
        />
        <label className={chip}>
          <input type="checkbox" name="staff" value="1" defaultChecked={filter.staffOnly} className="h-5 w-5" />
          Staff only
        </label>
        <label className={chip}>
          <input type="checkbox" name="disabled" value="1" defaultChecked={filter.disabledOnly} className="h-5 w-5" />
          Disabled or deleted
        </label>
        <Button type="submit" className="w-full sm:w-auto">
          Search
        </Button>
        {filtered ? (
          <Link href={listPath} className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-muted hover:text-ink">
            Clear
          </Link>
        ) : null}
      </form>
      {canManageStaff && actions?.inviteStaff ? (
        <details className="mb-4 rounded-lg border border-line bg-white">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Add staff members</summary>
          <div className="border-t border-line p-3">
            <BulkInviteForm
              action={actions.inviteStaff}
              roles={assignablePlatformRoles(viewerRole).map((role) => ({ value: role, label: staffRoleLabel(role) }))}
              defaultRole="SUPPORT"
              roleField="role"
              roleLabel="Staff role"
              submitLabel="Add staff"
              exampleRole="Admin"
              note={`They get a sign-in link by email${staffTwoFactor ? " and must set up 2FA" : ""}.`}
            />
          </div>
        </details>
      ) : null}
      {actions?.inviteToOrganization && organizationChoices?.length ? (
        <details className="mb-4 rounded-lg border border-line bg-white">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">Invite people to an organization</summary>
          <div className="border-t border-line p-3">
            <BulkInviteForm
              action={actions.inviteToOrganization}
              roles={organizationChoices}
              roleField="placement"
              roleLabel="Invite to"
              forEveryoneElse={false}
              choosePrompt="Choose an organization and role…"
              submitLabel="Send invites"
              exampleRole="Admin"
              note="New people get a sign-in link (good for 7 days)."
            />
          </div>
        </details>
      ) : null}
      <p className="mb-2 text-sm text-muted">
        {users.length} {users.length === 1 ? "account" : "accounts"}
      </p>
      {users.length === 0 ? (
        <p className="rounded-lg border border-line bg-white p-4 text-sm">{filtered ? "No users match." : "No users yet."}</p>
      ) : (
        <div className="rounded-lg border border-line bg-white">
          <TableScroll>
            <table className="w-full min-w-[46rem] border-collapse text-sm" aria-label="Users">
              <thead className="whitespace-nowrap text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Person</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Organizations</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Staff role</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Last active</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const orgs = user.organizations;
                  const status = user.deleted ? "Deleted" : user.disabled ? "Disabled" : "Active";
                  const editableStaff = Boolean(
                    canManageStaff &&
                      actions?.saveStaff &&
                      user.id !== viewerId &&
                      !user.deleted &&
                      !adminSuperAdminBlock({ actorRole: viewerRole ?? null, targetRole: (user.staffRole as PlatformRole | null) ?? null }),
                  );
                  return (
                    <tr key={user.id} className="border-t border-line align-top">
                      <td className="px-3 py-2">
                        <div className="flex min-w-0 items-center gap-3">
                          <Avatar src={avatarSrc(user.id, user.avatarVersion)} name={user.name} email={user.email} size="md" />
                          <div className="min-w-0">
                            <Link href={detailHref(user.id)} className={linkClass}>
                              {user.name || user.email}
                            </Link>
                            <p className="pc-break text-xs text-muted">{user.name ? user.email : "No name"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-xs">
                        {platformAdmin(user.staffRole) ? (
                          <span className="mb-1 inline-flex items-center whitespace-nowrap rounded-full bg-[#ecfdf3] px-2 py-0.5 font-semibold text-[#067647]">Platform Admin (All)</span>
                        ) : null}
                        {orgs.length ? (
                          <ul className="space-y-0.5">
                            {orgs.slice(0, 2).map((org, index) => (
                              <li key={`${org.name}-${index}`} className="pc-break">
                                <span className="font-medium text-ink">{org.name}</span>
                                <span className="text-muted"> · {org.role}</span>
                              </li>
                            ))}
                            {orgs.length > 2 ? <li className="text-muted">+{orgs.length - 2} more</li> : null}
                          </ul>
                        ) : platformAdmin(user.staffRole) ? null : (
                          <span className="text-muted">None</span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {editableStaff ? (
                          <form action={actions?.saveStaff} className="flex items-center gap-1">
                            <input type="hidden" name="userId" value={user.id} />
                            <input type="hidden" name="next" value="list" />
                            <select
                              name="role"
                              aria-label={`Staff role for ${user.email}`}
                              defaultValue={user.staffRole ?? ""}
                              className="min-h-9 rounded-md border border-line bg-white px-2 text-xs"
                            >
                              <option value="" disabled>
                                Not staff
                              </option>
                              {assignablePlatformRoles(viewerRole).map((role) => (
                                <option key={role} value={role}>{staffRoleLabel(role)}</option>
                              ))}
                              {user.staffRole === "BILLING" ? (
                                <option value="BILLING" disabled>
                                  Billing (retired)
                                </option>
                              ) : null}
                            </select>
                            <button type="submit" className="min-h-9 rounded-md px-2 text-xs font-semibold text-accent hover:underline">
                              Save
                            </button>
                          </form>
                        ) : user.staffRole ? (
                          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${staffBadge[user.staffRole] ?? "bg-canvas text-muted"}`}>{staffRoleLabel(user.staffRole)}</span>
                        ) : (
                          <span className="text-xs text-muted">Not staff</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-xs">{shortDate(user.lastActiveAt)}</td>
                      <td className="px-2 py-2 text-xs">
                        <span className={status === "Active" ? "text-[#067647]" : "font-semibold text-[#b42318]"}>{status}</span>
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

export type UserMembership = {
  id: string;
  organizationId: string;
  organizationName: string;
  roleId: string;
  roleName: string;
  status: "ACTIVE" | "INVITED" | "DISABLED";
  roles: { id: string; name: string }[];
  /** Live Rooms chat role in this organization (none, moderator, host, admin, guest_expert). */
  chatroomRole: string;
  chatroomLabel: string;
};

export type UserPlacement = {
  organizationId: string;
  organizationName: string;
  roleId: string;
  roleName: string;
};

export function UserDetail({
  user,
  memberships,
  placements,
  canEdit,
  canStaff,
  staffRoles,
  self,
  actions,
  listHref = "/users",
}: {
  user: {
    id: string;
    email: string;
    name: string | null;
    disabled: boolean;
    staffManager: boolean;
    sessionCount: number;
    staff: { role: string; removed: boolean; totp: "enrolled" | "pending" } | null;
  };
  memberships: UserMembership[];
  placements: UserPlacement[];
  canEdit: boolean;
  canStaff: boolean;
  /** Roles the viewer may assign (admins cannot assign SUPER_ADMIN). Defaults to all. */
  staffRoles?: readonly PlatformRole[];
  self: boolean;
  actions?: {
    saveProfile?: FormAction;
    savePassword?: FormAction;
    resetTotp?: FormAction;
    signOut?: FormAction;
    setAccess?: FormAction;
    changeRole?: FormAction;
    removeMember?: FormAction;
    changeChatroomRole?: FormAction;
    addOrganization?: FormAction;
    saveStaff?: FormAction;
  };
  listHref?: string;
}) {
  const submit = (action: FormAction | undefined) => (action ? "submit" : "button") as "submit" | "button";
  return (
    <div className="min-w-0 space-y-4">
      <Link href={listHref} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">Users</Link>
      <header>
        <h1 className="pc-break text-2xl font-semibold tracking-tight">{user.email}</h1>
        <p className="mt-1 text-sm text-muted">
          {user.name ?? "No name"} · {user.disabled ? "Disabled" : "Active"} · {user.sessionCount} {user.sessionCount === 1 ? "session" : "sessions"}
        </p>
      </header>
      <section className="space-y-4 rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Profile</h2>
        {canEdit ? (
          <form action={actions?.saveProfile} className="space-y-4">
            <input type="hidden" name="userId" value={user.id} />
            <div>
              <Label htmlFor="user-name">Name</Label>
              <Input id="user-name" name="name" defaultValue={user.name ?? ""} className="mt-1" />
            </div>
            <div>
              <Label htmlFor="user-email">Email</Label>
              <Input id="user-email" name="email" type="email" required defaultValue={user.email} readOnly={user.staffManager} className="mt-1" />
              {user.staffManager ? <p className="mt-1 text-sm text-muted">This email stays on the staff manager account.</p> : null}
            </div>
            <Button type={submit(actions?.saveProfile)} className="w-full sm:w-auto">Save profile</Button>
          </form>
        ) : (
          <p className="text-sm text-muted">You can view this account. A super admin can edit it.</p>
        )}
      </section>
      {canEdit ? (
        <section className="space-y-4 rounded-lg border border-line bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Password</h2>
          <form action={actions?.savePassword} className="space-y-3">
            <input type="hidden" name="userId" value={user.id} />
            <Label htmlFor="user-password">New password</Label>
            <Input id="user-password" name="password" type="password" autoComplete="new-password" minLength={8} required />
            <Button type={submit(actions?.savePassword)} className="w-full sm:w-auto">Set password</Button>
          </form>
          <form action={actions?.savePassword}>
            <input type="hidden" name="userId" value={user.id} />
            <input type="hidden" name="clear" value="1" />
            <Button type={submit(actions?.savePassword)} variant="secondary" className="w-full sm:w-auto">Clear password</Button>
          </form>
        </section>
      ) : null}
      {canEdit ? (
        <section className="space-y-3 rounded-lg border border-line bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Access</h2>
          <p className="text-sm text-muted">
            Two-factor: {user.staff ? user.staff.totp : "not staff"}
          </p>
          {user.staff ? (
            <form action={actions?.resetTotp}>
              <input type="hidden" name="userId" value={user.id} />
              <Button type={submit(actions?.resetTotp)} variant="secondary" className="w-full sm:w-auto">Reset 2FA</Button>
            </form>
          ) : null}
          <form action={actions?.signOut}>
            <input type="hidden" name="userId" value={user.id} />
            <Button type={submit(actions?.signOut)} variant="secondary" className="w-full sm:w-auto">Sign out of all sessions</Button>
          </form>
          {self || user.staffManager ? (
            <p className="text-sm text-muted">{self ? "You cannot disable your own account." : "The staff manager account cannot be disabled."}</p>
          ) : (
            <form action={actions?.setAccess}>
              <input type="hidden" name="userId" value={user.id} />
              <input type="hidden" name="disabled" value={user.disabled ? "0" : "1"} />
              <Button type={submit(actions?.setAccess)} variant="danger" className="w-full sm:w-auto">
                {user.disabled ? "Re-enable" : "Disable account"}
              </Button>
            </form>
          )}
        </section>
      ) : null}
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Organizations</h2>
        {memberships.length === 0 ? <p className="mt-2 text-sm text-muted">No organization memberships.</p> : null}
        <ul className="mt-2">
          {memberships.map((membership) => (
            <MemberRow
              key={membership.id}
              title={membership.organizationName}
              detail={`${membership.roleName} · ${membership.status === "ACTIVE" ? "Active" : membership.status === "INVITED" ? "Invited" : "Removed"} · Live Rooms chat: ${chatroomRoleLabel(membership.chatroomRole)}${membership.chatroomLabel ? ` ("${membership.chatroomLabel}")` : ""}`}
              organizationId={membership.organizationId}
              membershipId={membership.id}
              roleId={membership.roleId}
              roles={membership.roles}
              roleLabel={`Role at ${membership.organizationName}`}
              next={`/users/${user.id}`}
              editable={canEdit && membership.status !== "DISABLED"}
              chatroomRole={membership.chatroomRole}
              chatroomLabel={membership.chatroomLabel}
              actions={{ changeRole: actions?.changeRole, removeMember: actions?.removeMember, changeChatroomRole: actions?.changeChatroomRole }}
            />
          ))}
        </ul>
        {canEdit && placements.length > 0 ? (
          <form action={actions?.addOrganization} className="pc-form-row mt-4 border-t border-line pt-4">
            <input type="hidden" name="userId" value={user.id} />
            <select name="placement" aria-label="Organization and role" className="pc-control w-full" defaultValue={`${placements[0]?.organizationId}|${placements[0]?.roleId}`}>
              {placements.map((placement) => (
                <option key={`${placement.organizationId}-${placement.roleId}`} value={`${placement.organizationId}|${placement.roleId}`}>
                  {placement.organizationName} · {placement.roleName}
                </option>
              ))}
            </select>
            <Button type={submit(actions?.addOrganization)} className="w-full sm:w-auto">Add to organization</Button>
          </form>
        ) : null}
      </section>
      <section className="space-y-3 rounded-lg border border-line bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Staff</h2>
        <p className="text-sm text-muted">
          {user.staff && !user.staff.removed ? `${staffRoleLabel(user.staff.role)} · 2FA ${user.staff.totp}` : "Not staff"}
        </p>
        {canStaff && !self ? (
          <div className="space-y-3">
            <form action={actions?.saveStaff} className="pc-form-row">
              <input type="hidden" name="userId" value={user.id} />
              <select name="role" aria-label="Staff role" className="pc-control w-full" defaultValue={user.staff && !user.staff.removed ? user.staff.role : "SUPPORT"}>
                {(staffRoles ?? ASSIGNABLE_PLATFORM_ROLES).map((role) => (
                  <option key={role} value={role}>{staffRoleLabel(role)}</option>
                ))}
                {user.staff?.role === "BILLING" ? (
                  <option value="BILLING" disabled>
                    Billing (retired)
                  </option>
                ) : null}
              </select>
              <Button type={submit(actions?.saveStaff)} className="w-full sm:w-auto">Save staff</Button>
            </form>
            {user.staff && !user.staff.removed ? (
              <form action={actions?.saveStaff}>
                <input type="hidden" name="userId" value={user.id} />
                <input type="hidden" name="remove" value="1" />
                <Button type={submit(actions?.saveStaff)} variant="danger" className="w-full sm:w-auto">Remove staff</Button>
              </form>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted">
            {canStaff
              ? "You cannot change your own super admin access."
              : `Only ${PLATFORM_STAFF_MANAGER_EMAIL} can add, remove, or change staff roles.`}
          </p>
        )}
      </section>
    </div>
  );
}
