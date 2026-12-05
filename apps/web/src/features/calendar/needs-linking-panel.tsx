import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { fmtDayFull } from "../../../../../modules/editorial/dates";
import type { PublicationView } from "./data";
import type { NeedsLinkingItem } from "./needs-linking";
import { ignoreUnknownCodeAction, keepAsTypedAction, linkEventHostAction, linkIssuePublicationAction, linkIssueWriterAction } from "./needs-linking-actions";
import { guruChoices, setupPublicationLabel, type CalendarRegistry } from "./registry-links-core";
import { Section } from "./ui";

const GURUS = "nl-gurus";
const PUBLICATIONS = "nl-publications";

/**
 * Settings → Calendar → Needs linking (features/calendar/needs-linking.ts). The gurus and publications are drawn once, as shared
 * <datalist>s every row's picker uses, so a long list stays light. The save resolves the picked label (or id).
 */
export function NeedsLinkingPanel({ items, registry, publications, canWrite }: { items: NeedsLinkingItem[]; registry: CalendarRegistry; publications: PublicationView[]; canWrite: boolean }) {
  const gurus = guruChoices(registry);
  const label = new Map(gurus.map((g) => [g.id, g.label]));
  const likely = (ids: string[]) => ids.map((id) => label.get(id)).filter((l): l is string => Boolean(l));
  return (
    <Section title={`Needs linking · ${items.length}`}>
      <p className="mb-3 text-sm text-muted">
        Names on events and issues that aren't linked to one of your gurus or publications yet. Pick the right one and click Link. A guest host, or a writer who isn't a guru? Click Keep as
        typed. Someone missing? Ask an admin to add them to your publications.
      </p>
      {canWrite && items.length ? (
        <>
          <datalist id={GURUS}>
            {gurus.map((g) => (
              <option key={g.id} value={g.label} />
            ))}
          </datalist>
          <datalist id={PUBLICATIONS}>
            {publications.map((p) => (
              <option key={p.id} value={setupPublicationLabel(p)} />
            ))}
          </datalist>
        </>
      ) : null}
      {items.length === 0 ? (
        <p className="rounded-lg bg-canvas p-4 text-sm text-muted">Nothing to link. Everything on the calendar points at your records.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {items.map((item) => {
            const hasNames = item.kind === "event" ? item.names.length > 0 : Boolean(item.writer);
            return (
              <li key={`${item.kind}:${item.id}`} className="space-y-3 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="mr-2 rounded bg-canvas px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{item.kind === "event" ? "Event" : "Issue"}</span>
                    <Link href={`/editorial/${item.kind === "event" ? "events" : "issues"}/${item.id}`} className="break-words [overflow-wrap:anywhere] font-medium text-accent">
                      {item.title}
                    </Link>
                    {item.day ? <span className="ml-2 text-xs text-muted">{fmtDayFull(item.day)}</span> : null}
                  </div>
                  {canWrite && hasNames ? (
                    <form action={keepAsTypedAction}>
                      <input type="hidden" name="kind" value={item.kind} />
                      <input type="hidden" name="id" value={item.id} />
                      <Button type="submit" variant="secondary">
                        Keep as typed
                      </Button>
                    </form>
                  ) : null}
                </div>
                {item.kind === "event"
                  ? item.names.map((n) => (
                      <LinkRow key={n.name} label={`Host "${n.name}"`} canWrite={canWrite} action={linkEventHostAction} hidden={{ eventId: item.id, name: n.name }} field="guru" list={GURUS} likely={likely(n.candidates)} />
                    ))
                  : null}
                {item.kind === "issue" && item.writer ? (
                  <LinkRow
                    label={`Writer "${item.writer.name}"${item.writer.guru ? ` (guru: ${item.writer.guru})` : ""}`}
                    canWrite={canWrite}
                    action={linkIssueWriterAction}
                    hidden={{ issueId: item.id }}
                    field="guru"
                    list={GURUS}
                    likely={likely(item.writer.candidates)}
                  />
                ) : null}
                {item.kind === "issue" && item.unknownCode ? (
                  <LinkRow
                    label={`Unknown publication code "${item.unknownCode}"`}
                    canWrite={canWrite}
                    action={linkIssuePublicationAction}
                    hidden={{ issueId: item.id }}
                    field="publication"
                    list={PUBLICATIONS}
                    likely={[]}
                    extra={
                      <form action={ignoreUnknownCodeAction}>
                        <input type="hidden" name="issueId" value={item.id} />
                        <Button type="submit" variant="secondary">
                          Ignore
                        </Button>
                      </form>
                    }
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function LinkRow({
  label,
  canWrite,
  action,
  hidden,
  field,
  list,
  likely,
  extra,
}: {
  label: string;
  canWrite: boolean;
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  field: string;
  list: string;
  likely: string[];
  extra?: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 text-sm">
      <p className="break-words [overflow-wrap:anywhere]">
        {label}
        {likely.length > 1 ? <span className="ml-1 text-xs text-muted">Possible matches: {likely.join(", ")}</span> : null}
      </p>
      {canWrite ? (
        <div className="flex flex-wrap items-center gap-2">
          {/* The picker and its Link button stay on one line, phones included. */}
          <form action={action} className="flex min-w-0 flex-1 basis-64 items-center gap-2">
            {Object.entries(hidden).map(([key, value]) => (
              <input key={key} type="hidden" name={key} value={value} />
            ))}
            <input
              name={field}
              list={list}
              required
              autoComplete="off"
              defaultValue={likely.length === 1 ? likely[0] : ""}
              placeholder={field === "guru" ? "Type or pick a guru" : "Type or pick a publication"}
              aria-label={`Link ${label}`}
              className="pc-control min-w-0 flex-1"
            />
            <Button type="submit" className="shrink-0">
              Link
            </Button>
          </form>
          {extra}
        </div>
      ) : null}
    </div>
  );
}
