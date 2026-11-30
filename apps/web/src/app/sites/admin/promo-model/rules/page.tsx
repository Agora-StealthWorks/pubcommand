import { platformCan, PLATFORM_PERMISSIONS } from "@pubcommand/core";
import Link from "next/link";
import { Denied } from "@/components/ui";
import { TableScroll } from "@/components/table-scroll";
import { mainBrain } from "@/features/main-brain/db";
import { ruleKey } from "@/features/promo-model/brain-notes";
import { formatR, RULE_GROUP_LABELS, RULE_SCOPE_LABELS, RULE_STATUS_LABELS, RULES, ruleStatusNow, type RuleGroup, type RuleHistoryPoint, type RuleStatus } from "@/features/promo-model/rules";
import { loadTracking } from "@/features/promo-model/run-brain";
import { VERDICT_LABELS } from "@/features/promo-model/tracking";
import { readSession, readStaff } from "@/lib/auth";

export const dynamic = "force-dynamic";

const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "px-3 py-2 align-top";

const STATUS_CLASS: Record<RuleStatus, string> = {
  held: "bg-[#ecfdf3] text-[#067647]",
  not_held: "bg-canvas text-muted",
  reversed: "bg-[#fef3f2] text-[#912018]",
  unproven: "bg-[#fffaeb] text-[#b54708]",
  retired: "bg-canvas text-muted line-through",
};

export default async function PromoModelRulesPage() {
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewReporting)) return <Denied />;
  const [{ evidence }, notes] = await Promise.all([
    loadTracking(),
    mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { in: RULES.map((rule) => ruleKey(rule.id)) } }, select: { id: true, key: true, originMeta: true, deletedAt: true } })),
  ]);
  const noteByKey = new Map(notes.map((note) => [note.key, note]));
  const groups = Object.keys(RULE_GROUP_LABELS) as RuleGroup[];
  return (
    <div className="min-w-0 space-y-4">
      <p className="max-w-3xl text-sm text-muted">
        What held up and what did not when the model was tested on 158 promos, and how each rule is doing on promos scored before mailing. r is the correlation with the 30-day result rank (negative: more of it, worse results). A rule near zero for two quarters is retired. These rules are written into the Master Brain for staff and BrainChat; they are never shown to the AI readers.
      </p>
      {groups.map((group) => {
        const rules = RULES.filter((rule) => rule.group === group);
        if (!rules.length) return null;
        return (
          <section key={group} className="rounded-xl border border-line bg-white">
            <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">{RULE_GROUP_LABELS[group]}</h2>
            <TableScroll>
              <table className="w-full min-w-[44rem] border-collapse text-sm">
                <thead className="border-b border-line bg-canvas">
                  <tr>
                    <th scope="col" className={th}>Rule</th>
                    <th scope="col" className={th}>Scope</th>
                    <th scope="col" className={`${th} text-right`}>r</th>
                    <th scope="col" className={`${th} text-right`}>n</th>
                    <th scope="col" className={th}>Status</th>
                    <th scope="col" className={th}>Live check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rules.map((rule) => {
                    const note = noteByKey.get(ruleKey(rule.id));
                    const history = ((note?.originMeta as { history?: RuleHistoryPoint[] } | null)?.history ?? []) as RuleHistoryPoint[];
                    const status = ruleStatusNow(rule, history);
                    const live = evidence.get(rule.id);
                    return (
                      <tr key={rule.id}>
                        <td className={td}>
                          {note && !note.deletedAt ? <Link href={`/brain/${note.id}`} className="font-medium hover:text-accent">{rule.title}</Link> : <span className="font-medium">{rule.title}</span>}
                          {rule.answerKeys.length ? <div className="mt-0.5 text-xs text-muted">{rule.answerKeys.join(", ")}</div> : null}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>{RULE_SCOPE_LABELS[rule.scope]}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatR(rule.r)}</td>
                        <td className={`${td} text-right tabular-nums`}>{rule.n}</td>
                        <td className={td}>
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_CLASS[status]}`}>{RULE_STATUS_LABELS[status]}</span>
                        </td>
                        <td className={`${td} whitespace-nowrap text-muted`}>
                          {live ? (live.correlation.status === "ok" ? `${VERDICT_LABELS[live.verdict]} · ${formatR(live.correlation.r)}, n = ${live.correlation.n}` : live.verdict === "not_measured" ? VERDICT_LABELS.not_measured : `Not enough yet (${live.correlation.n} of 30)`) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableScroll>
          </section>
        );
      })}
      <section className="rounded-xl border border-line bg-white px-4 py-3 text-sm">
        <p className="font-medium">OxfordHub lessons (804) and the vault Promo Lessons</p>
        <p className="mt-0.5 text-muted">Unverified, outcome-derived: written after results were known. Kept for history; never used by the model or its readers.</p>
      </section>
    </div>
  );
}
