import { Button } from "@pubcommand/ui";

type FormAction = (formData: FormData) => void | Promise<void>;

/**
 * One organization membership with its "Save role" and "Remove" controls. Used by the console's
 * user page (one row per organization) and an organization's Members list (one row per person).
 * Both post to changeOrganizationMemberRole / removeOrganizationMember with organizationId,
 * membershipId and, when given, next.
 */
export function MemberRow({
  title,
  detail,
  organizationId,
  membershipId,
  roleId,
  roles,
  roleLabel,
  next,
  editable,
  actions,
}: {
  /** The bold line: the person's email, or the organization's name. */
  title: string;
  /** The muted line under it, e.g. "Owner · Active". */
  detail: string;
  organizationId: string;
  membershipId: string;
  roleId: string;
  roles: { id: string; name: string }[];
  /** Accessible name for the role select, e.g. "Role for person@example.com". */
  roleLabel: string;
  /** Where the actions send the person back to (omitted: the action's default). */
  next?: string;
  /** Show Save role / Remove. */
  editable: boolean;
  actions?: { changeRole?: FormAction; removeMember?: FormAction };
}) {
  const hidden = (
    <>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="membershipId" value={membershipId} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
    </>
  );
  return (
    <li className="min-w-0 border-t border-line py-3">
      <p className="pc-break font-semibold">{title}</p>
      <p className="text-sm text-muted">{detail}</p>
      {editable ? (
        <div className="mt-2 flex min-w-0 flex-col gap-2 md:flex-row md:items-center">
          <form action={actions?.changeRole} className="pc-form-row md:flex-1">
            {hidden}
            <select name="roleId" aria-label={roleLabel} className="pc-control w-full" defaultValue={roleId}>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>{role.name}</option>
              ))}
            </select>
            <Button type={actions?.changeRole ? "submit" : "button"} variant="secondary" className="w-full sm:w-auto">
              Save role
            </Button>
          </form>
          <form action={actions?.removeMember}>
            {hidden}
            <Button type={actions?.removeMember ? "submit" : "button"} variant="danger" className="w-full sm:w-auto">
              Remove
            </Button>
          </form>
        </div>
      ) : null}
    </li>
  );
}
