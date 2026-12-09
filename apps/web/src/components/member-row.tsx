import { Button } from "@pubcommand/ui";
import { CHATROOM_ROLES, CHATROOM_ROLE_LABELS } from "@/features/live-rooms-sso/roles";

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
  chatroomRole,
  chatroomLabel,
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
  /** The Live Rooms chat role (none, moderator…). Given: a "Save chat role" control too (console user page). */
  chatroomRole?: string;
  /** Shown on their chat messages instead of the role name. */
  chatroomLabel?: string;
  actions?: { changeRole?: FormAction; removeMember?: FormAction; changeChatroomRole?: FormAction };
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
      {editable && chatroomRole !== undefined ? (
        <form action={actions?.changeChatroomRole} className="pc-form-row mt-2">
          {hidden}
          <select name="chatroomRole" aria-label={`Live Rooms chat role (${title})`} className="pc-control w-full sm:w-56" defaultValue={chatroomRole}>
            {CHATROOM_ROLES.map((role) => (
              <option key={role} value={role}>{CHATROOM_ROLE_LABELS[role]}</option>
            ))}
          </select>
          <input name="chatroomLabel" aria-label={`Chat label (${title})`} placeholder="Chat label, e.g. Publisher" maxLength={24} defaultValue={chatroomLabel ?? ""} className="pc-control w-full sm:w-44" />
          <Button type={actions?.changeChatroomRole ? "submit" : "button"} variant="secondary" className="w-full sm:w-auto">
            Save chat role
          </Button>
        </form>
      ) : null}
    </li>
  );
}
