import { fmtDayFull, isDay } from "../../../../../modules/editorial/dates";

const ROLE_LABEL: Record<string, string> = { copywriter: "Copywriter", editor: "Editor", viewer: "Shared with" };

/** One line of a project's history, in plain words. */
export function historyLine(a: { kind: string; field: string | null; fromValue: string | null; toValue: string | null; note: string | null }, who: string): string {
  const show = (v: string | null) => (v && isDay(v) ? fmtDayFull(v) : v);
  // Notes are stored with 2027-01-31 dates: show them the way the rest of the page does.
  const note = a.note ? a.note.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => (isDay(d) ? fmtDayFull(d) : d)) : null;
  switch (a.kind) {
    case "created":
      return `${who} created the project${a.toValue ? ` in ${a.toValue}` : ""}`;
    case "imported":
      return note ?? "Moved here from the old Calendar promo list.";
    case "stage_changed":
      return `${who} moved it from ${a.fromValue ?? "—"} to ${a.toValue ?? "—"}${note ? ` (${note})` : ""}`;
    case "platform_sent":
      return `${who} sent copy platform ${a.toValue ?? ""}`.trim();
    case "shared":
      return `${who} added ${a.toValue ?? "someone"} (${ROLE_LABEL[a.field ?? ""] ?? a.field})`;
    case "draft_added":
    case "draft_removed":
    case "draft_analyzed":
    case "launched":
      return note ?? `${who} changed the drafts`;
    case "unshared":
      return `${who} took ${a.fromValue ?? "someone"} off the project`;
    default:
      if (note) return note;
      return a.field ? `${who} changed ${a.field}${a.toValue ? ` to ${show(a.toValue)}` : ""}` : `${who} changed the project`;
  }
}
