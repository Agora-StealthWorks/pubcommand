import { BULK_INVITE_MAX } from "@pubcommand/core";
import { Button, Textarea } from "@pubcommand/ui";

type FormAction = (formData: FormData) => void | Promise<void>;

/**
 * One form for inviting one or many people: paste emails (one per line, or separated by commas),
 * pick the role most of them get, and optionally write a different role after an email on its
 * own line. Used in organization Settings → Users and in the console.
 */
export function BulkInviteForm({
  action,
  roles,
  defaultRole,
  roleField = "roleId",
  roleLabel = "Role",
  hidden = {},
  submitLabel = "Send invites",
  note,
  exampleRole,
}: {
  action: FormAction;
  /** value = what the form posts; label = what people see (and may type after an email). */
  roles: { value: string; label: string }[];
  defaultRole?: string;
  roleField?: string;
  roleLabel?: string;
  hidden?: Record<string, string>;
  submitLabel?: string;
  note?: string;
  /** A role name for the example line ("pat@example.com, Admin"). */
  exampleRole?: string;
}) {
  const example = exampleRole ?? roles.find((role) => role.value !== defaultRole)?.label ?? roles[0]?.label ?? "Admin";
  return (
    <form action={action} className="space-y-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="block text-sm font-medium" htmlFor={`invite-emails-${roleField}`}>
        Email addresses
      </label>
      <Textarea
        id={`invite-emails-${roleField}`}
        name="emails"
        required
        rows={4}
        placeholder={`pat@example.com\nsam@example.com, ${example}`}
        className="font-mono text-sm"
      />
      <p className="text-xs text-muted">
        One per line, or separated by commas. To give someone a different role, put it after their email: <span className="font-mono">sam@example.com, {example}</span>. Up to {BULK_INVITE_MAX} at a time.
      </p>
      <div className="pc-form-row">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <span className="whitespace-nowrap text-muted">{roleLabel} for everyone else</span>
          <select name={roleField} aria-label={roleLabel} defaultValue={defaultRole} className="pc-control w-full md:w-auto">
            {roles.map((role) => (
              <option key={role.value} value={role.value}>
                {role.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" className="w-full md:w-auto">
          {submitLabel}
        </Button>
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </form>
  );
}
