import { ROLE_APP_LEVEL_LABELS, type GroupAppLevel } from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import type { GroupAppSection } from "@/features/roles/group-access";

/** A group's access, one select per app. Read-only when `action` is missing (platform groups in an organization). */
export function GroupAccessForm({
  groupId,
  sections,
  current,
  action,
}: {
  groupId: string;
  sections: readonly GroupAppSection[];
  current: Readonly<Record<string, GroupAppLevel>>;
  action?: (formData: FormData) => void | Promise<void>;
}) {
  if (sections.length === 0) return <p className="text-sm text-muted">No apps to set yet.</p>;
  const rows = (
    <ul className="divide-y divide-line">
      {sections.map((section) => (
        <li key={section.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2 text-sm font-medium">
            <span aria-hidden>{section.icon}</span>
            {section.name}
          </span>
          {action ? (
            <select name={`app:${section.id}`} defaultValue={current[section.id] ?? "NONE"} aria-label={`${section.name} access`} className="pc-control w-full sm:w-44">
              <option value="NONE">Nothing extra</option>
              {section.levels.map((level) => (
                <option key={level} value={level}>
                  {ROLE_APP_LEVEL_LABELS[level]}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-sm text-muted">{current[section.id] ? ROLE_APP_LEVEL_LABELS[current[section.id]!] : "Nothing extra"}</span>
          )}
        </li>
      ))}
    </ul>
  );
  if (!action) return rows;
  return (
    <form action={action}>
      <input type="hidden" name="groupId" value={groupId} />
      {rows}
      <Button type="submit" className="mt-3 w-full sm:w-auto">
        Save access
      </Button>
    </form>
  );
}
