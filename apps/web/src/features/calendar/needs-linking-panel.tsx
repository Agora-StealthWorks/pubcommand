import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { fmtDayFull } from "../../../../../modules/editorial/dates";
import type { PublicationView } from "./data";
import type { NeedsLinkingItem } from "./needs-linking";
import { keepAsTypedAction, linkEventHostAction, linkIssuePublicationAction, linkIssueWriterAction } from "./needs-linking-actions";
import type { CalendarRegistry } from "./registry-links-core";
import { Section } from "./ui";

/** Setup → Needs linking (features/calendar/needs-linking.ts). */
export function NeedsLinkingPanel({ items, registry, publications, canWrite }: { items: NeedsLinkingItem[]; registry: CalendarRegistry; publications: PublicationView[]; canWrite: boolean }) {
  return (
    <Section title={`Needs linking · ${items.length}`}>
      <p className="mb-3 text-sm text-muted">
        Names typed on events and issues that are not linked to one of your gurus or publications yet. Pick the right one, or keep the name as typed (a guest host, or a writer who is not a guru).
        New gurus and publications are added in Publication Setup, never here.
      </p>
      {items.length === 0 ? (
        <p className="rounded-lg bg-canvas p-4 text-sm text-muted">Nothing to link. Everything on the calendar points at your records.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {items.map((item) => (
            <li key={`${item.kind}:${item.id}`} className="space-y-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="mr-2 rounded bg-canvas px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{item.kind === "event" ? "Event" : "Issue"}</span>
                  <Link href={`/editorial/${item.kind === "event" ? "events" : "issues"}/${item.id}`} className="break-words [overflow-wrap:anywhere] font-medium text-accent">
                    {item.title}
                  </Link>
                  {item.day ? <span className="ml-2 text-xs text-muted">{fmtDayFull(item.day)}</span> : null}
                </div>
                {canWrite ? (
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
                    <LinkRow key={n.name} label={`Host "${n.name}"`} canWrite={canWrite} action={linkEventHostAction} hidden={{ eventId: item.id, name: n.name }} field="guruId" options={guruOptions(registry, n.candidates)} />
                  ))
                : null}
              {item.kind === "issue" && item.writer ? (
                <LinkRow
                  label={`Writer "${item.writer.name}"${item.writer.guru ? ` (guru: ${item.writer.guru})` : ""}`}
                  canWrite={canWrite}
                  action={linkIssueWriterAction}
                  hidden={{ issueId: item.id }}
                  field="guruId"
                  options={guruOptions(registry, item.writer.candidates)}
                />
              ) : null}
              {item.kind === "issue" && item.unknownCode ? (
                <LinkRow
                  label={`Publication code "${item.unknownCode}" is not one of this brand's publications`}
                  canWrite={canWrite}
                  action={linkIssuePublicationAction}
                  hidden={{ issueId: item.id }}
                  field="calendarPublicationId"
                  options={{ likely: [], rest: publications.map((p) => ({ id: p.id, name: `${p.code} · ${p.name}` })) }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

type Options = { likely: { id: string; name: string }[]; rest: { id: string; name: string }[] };

function guruOptions(registry: CalendarRegistry, candidates: string[]): Options {
  const all = registry.gurus.map((g) => ({ id: g.id, name: g.name }));
  return { likely: all.filter((g) => candidates.includes(g.id)), rest: all.filter((g) => !candidates.includes(g.id)) };
}

function LinkRow({ label, canWrite, action, hidden, field, options }: { label: string; canWrite: boolean; action: (formData: FormData) => Promise<void>; hidden: Record<string, string>; field: string; options: Options }) {
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 text-sm">
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <span className="min-w-0 flex-1 basis-48 break-words [overflow-wrap:anywhere]">{label}</span>
      {canWrite ? (
        <>
          <select name={field} required className="pc-control min-w-0 basis-56" defaultValue={options.likely.length === 1 ? options.likely[0]!.id : ""} aria-label={`Link ${label}`}>
            <option value="">Pick…</option>
            {options.likely.length ? (
              <optgroup label="Possible matches">
                {options.likely.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label={options.likely.length ? "Everyone else" : "All"}>
              {options.rest.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </optgroup>
          </select>
          <Button type="submit">Link</Button>
        </>
      ) : null}
    </form>
  );
}
