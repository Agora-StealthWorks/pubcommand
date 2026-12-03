/** Plain-language lines for what BrainChat did ("Checked the Track Record (mta)"), shared by the live and saved views. */
export type Activity = { tool: string; input: Record<string, unknown>; ok: boolean; result: string };

const quoted = (value: unknown) => (typeof value === "string" && value.trim() ? ` “${value.trim()}”` : "");
const inOrg = (input: Record<string, unknown>) => (typeof input.organization === "string" && input.organization ? ` (${input.organization})` : "");

const LABELS: Record<string, (entry: Activity) => string> = {
  jev_router: (e) => `Planned the answer: ${e.result}`,
  search_brain: (e) => `Searched${quoted(e.input.query)}`,
  read_note: (e) => (e.ok ? `Read ${/^# (.+)$/m.exec(e.result)?.[1] ?? "a note"}` : "Tried to read a note"),
  list_brain: (e) => (e.input.folder ? `Looked at “${String(e.input.folder)}”` : "Looked at the Brain’s folders"),
  save_note: (e) => (e.ok ? `Saved “${String(e.input.title ?? "")}” to the Master Brain` : `Could not save “${String(e.input.title ?? "")}”`),
  list_organizations: () => "Looked up the organizations",
  track_record_publications: (e) => `Checked the Track Record${inOrg(e.input)}`,
  track_record_trades: (e) => `Read ${String(e.input.publication ?? "a publication")}’s trades${inOrg(e.input)}`,
  promo_search: (e) => `Searched promos${quoted(e.input.query)}${inOrg(e.input)}`,
  promo_get: () => "Read a promo: prediction, results and copy factors",
  promo_results: (e) => `Read how promos sold on the same lists${inOrg(e.input)}`,
  promo_best_performers: (e) => `Looked at the best-performing promos${inOrg(e.input)}`,
  promo_lessons: (e) => `Read the copy lessons${inOrg(e.input)}`,
  sales_report: (e) => `Read Agora sales${e.input.from ? ` from ${String(e.input.from)}` : ""}${e.input.to ? ` to ${String(e.input.to)}` : ""}`,
  sales_breakdown: (e) => `Broke down sales for ${String(e.input.key ?? "a row")}`,
  mailings_report: (e) => `Read Agora mailing results${e.input.from ? ` from ${String(e.input.from)}` : ""}${e.input.to ? ` to ${String(e.input.to)}` : ""}`,
  mailing_send: () => "Opened one Agora send",
  publication_fields: () => "Looked at the publication fields",
  list_publications: (e) => `Listed publications${inOrg(e.input)}`,
  get_publication: () => "Read a publication",
  list_gurus: (e) => `Listed editors${inOrg(e.input)}`,
  get_guru: () => "Read an editor’s profile",
  ispy_feed: () => "Read the iSpy feed",
  ispy_trends: () => "Checked iSpy trends",
  ispy_email: () => "Read an iSpy email",
  ispy_copy: () => "Read an iSpy copy",
  ispy_promo: () => "Read an iSpy promo",
  ispy_promos: () => "Looked at iSpy promos",
  ispy_alerts: () => "Checked iSpy alerts",
  ispy_registry: () => "Looked up publishers in iSpy",
  support_tutorials_search: (e) => `Searched the tutorials${quoted(e.input.query)}`,
  support_tutorial_get: () => "Read a tutorial",
  changelog_list: () => "Read the changelog",
};

export function activityText(entry: Activity): string {
  const label = LABELS[entry.tool];
  return label ? label(entry) : entry.tool.replace(/_/g, " ");
}
