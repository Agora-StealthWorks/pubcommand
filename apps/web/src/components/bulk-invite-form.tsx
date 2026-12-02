import { BULK_INVITE_MAX } from "@pubcommand/core";
import { Button, Label, Textarea } from "@pubcommand/ui";

type FormAction = (formData: FormData) => void | Promise<void>;
type RoleChoice = { value: string; label: string; group?: string };

/** Choices in order, bunched under their group heading (ungrouped ones stay loose). */
function groupsOf(roles: RoleChoice[]): [string, RoleChoice[]][] {
  const groups: [string, RoleChoice[]][] = [];
  for (const role of roles) {
    const key = role.group ?? "";
    const last = groups[groups.length - 1];
    if (last && last[0] === key) last[1].push(role);
    else groups.push([key, [role]]);
  }
  return groups;
}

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
  forEveryoneElse = true,
  choosePrompt,
  hidden = {},
  submitLabel = "Send invites",
  note,
  exampleRole,
}: {
  action: FormAction;
  /** value = what the form posts; label = what people see (and may type after an email); group = an optgroup heading. */
  roles: { value: string; label: string; group?: string }[];
  defaultRole?: string;
  roleField?: string;
  roleLabel?: string;
  /** Adds "for everyone else" to the picker's label (off when the picker also names an organization). */
  forEveryoneElse?: boolean;
  /** Starts the picker empty with this prompt and makes a choice required (no silent default). */
  choosePrompt?: string;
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
      <Label className="block" htmlFor={`invite-emails-${roleField}`}>
        Email addresses
      </Label>
      <Textarea
        id={`invite-emails-${roleField}`}
        name="emails"
        required
        rows={4}
        placeholder={`pat@example.com\nsam@example.com, ${example}`}
      />
      <p className="text-xs text-muted">
        One email per line. To give someone a different role, add it after a comma. Up to {BULK_INVITE_MAX}.
      </p>
      <div className="pc-form-row">
        <label className="flex min-h-11 flex-col items-stretch gap-1 text-sm md:flex-row md:items-center md:gap-2">
          <span className="text-muted md:whitespace-nowrap">
            {roleLabel}
            {forEveryoneElse ? " for everyone else" : ""}
          </span>
          <select name={roleField} defaultValue={choosePrompt ? "" : defaultRole} required={Boolean(choosePrompt)} className="pc-control w-full md:w-auto">
            {choosePrompt ? (
              <option value="" disabled>
                {choosePrompt}
              </option>
            ) : null}
            {groupsOf(roles).map(([group, options], index) =>
              group ? (
                <optgroup key={`${index}-${group}`} label={group}>
                  {options.map((role) => (
                    <option key={role.value} value={role.value}>
                      {role.label}
                    </option>
                  ))}
                </optgroup>
              ) : (
                options.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))
              ),
            )}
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
