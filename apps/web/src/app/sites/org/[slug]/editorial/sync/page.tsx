import { can } from "@pubcommand/core";
import { rawPrisma } from "@pubcommand/db";
import { Button } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { calendarPage } from "@/features/calendar/context";
import { Section } from "@/features/calendar/ui";
import {
  createFeedLinkAction,
  disconnectSyncAction,
  pauseSyncAction,
  regenerateFeedLinkAction,
  revokeFeedLinkAction,
  saveSyncTargetAction,
  startConnectAction,
  syncNowAction,
} from "@/features/calendar/sync/actions";
import { findConnection, listConnections, remoteCalendars, type ConnectionView } from "@/features/calendar/sync/connections";
import { readableBrands, type SyncBrand } from "@/features/calendar/sync/entries";
import { FeedLinkForm, RegenerateLinkForm } from "@/features/calendar/sync/feed-link-form";
import { listFeedTokens } from "@/features/calendar/sync/feed-tokens";
import { PROVIDER_LABEL, providerEnv, SYNC_PROVIDERS, type SyncProvider } from "../../../../../../../../../modules/editorial/sync-providers";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Syncing", tone: "bg-[#ecfdf3] text-[#067647]" },
  choose_calendar: { label: "Pick a calendar", tone: "bg-[#fffaeb] text-[#b54708]" },
  paused: { label: "Paused", tone: "bg-canvas text-muted" },
  needs_reconnect: { label: "Connect again", tone: "bg-[#fef3f2] text-[#b42318]" },
};

function when(date: Date | null): string {
  if (!date) return "never";
  const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return date.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function ProviderMark({ provider }: { provider: SyncProvider }) {
  return provider === "microsoft" ? (
    <span className="grid h-5 w-5 place-items-center rounded bg-[#0078d4] text-[11px] font-bold text-white">M</span>
  ) : (
    <span className="grid h-5 w-5 place-items-center rounded border border-line bg-white text-[11px] font-extrabold text-[#4285f4]">G</span>
  );
}

/** Calendar and brand picker of one connection. Reads the account's calendars live. */
async function TargetForm({ organizationId, connection, brands }: { organizationId: string; connection: ConnectionView; brands: SyncBrand[] }) {
  const row = await findConnection(organizationId, connection.id);
  let calendars: Awaited<ReturnType<typeof remoteCalendars>> = [];
  let problem: string | null = null;
  try {
    calendars = row ? await remoteCalendars(row) : [];
  } catch (error) {
    problem = error instanceof Error ? error.message : "The calendars could not be read.";
  }
  if (problem) return <p className="text-sm text-[#912018]">{problem}</p>;
  return (
    <form action={saveSyncTargetAction} className="space-y-3">
      <input type="hidden" name="connectionId" value={connection.id} />
      <label className="block min-w-0">
        <span className="text-sm font-medium">Calendar to add the dates to</span>
        <select name="calendarId" defaultValue={connection.calendarId ?? ""} className="pc-control mt-1 w-full" required>
          <option value="" disabled>
            Pick a calendar…
          </option>
          {calendars.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.owner ? ` (${c.owner})` : ""}
              {c.primary ? " (your main calendar)" : ""}
            </option>
          ))}
        </select>
        <span className="mt-1 block text-xs text-muted">Tip: use a shared team calendar (or make one called “PubCommand”) so your own calendar stays clear.</span>
      </label>
      <fieldset>
        <legend className="text-sm font-medium">Brands</legend>
        <label className="mt-1 flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="allBrands" value="1" defaultChecked={connection.allBrands} /> All brands {brands.length > 1 ? `(${brands.length})` : ""}
        </label>
        {brands.length > 1 ? (
          <div className="flex flex-wrap gap-x-4">
            {brands.map((b) => (
              <label key={b.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="brandIds" value={b.id} defaultChecked={connection.brandIds.includes(b.id)} /> {b.name}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>
      <Button type="submit">{connection.calendarId ? "Save" : "Start syncing"}</Button>
    </form>
  );
}

export default async function CalendarSyncPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string; edit?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const organizationId = ctx.resolved.id;
  const userId = ctx.auth.user.id;
  const admin = can(ctx.subject, "settings.manage", { organizationId });
  const [connections, tokens, myBrands] = await Promise.all([listConnections(organizationId, admin ? null : userId), listFeedTokens(organizationId, userId), readableBrands(organizationId, userId)]);
  const brandName = new Map(myBrands.map((b) => [b.id, b.name]));
  const ownerIds = [...new Set(connections.map((c) => c.userId).filter((id) => id !== userId))];
  const owners = ownerIds.length ? new Map((await rawPrisma().user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name || u.email])) : new Map<string, string>();
  const ownerBrands = new Map<string, SyncBrand[]>([[userId, myBrands]]);
  for (const id of ownerIds) ownerBrands.set(id, await readableBrands(organizationId, id));
  const setUp = Object.fromEntries(SYNC_PROVIDERS.map((p) => [p, Boolean(providerEnv(p, process.env))])) as Record<SyncProvider, boolean>;

  return (
    <div className="max-w-4xl space-y-5">
      <Flash error={query.error} notice={query.notice} />
      <div>
        <h2 className="text-lg font-semibold">Sync to your calendar</h2>
        <p className="text-sm text-muted">See the Calendar’s events, issues and promo launch dates in Outlook, Google or Apple Calendar. It updates by itself; you never type a date twice.</p>
      </div>

      <Section title="Microsoft 365 or Google calendar (recommended)">
        <p className="mb-3 text-sm text-muted">Connect once and pick a calendar (a shared team calendar works well). New dates, changes and deletions show up there within a minute.</p>
        <div className="flex flex-wrap gap-2">
          {SYNC_PROVIDERS.map((provider) =>
            setUp[provider] ? (
              <form key={provider} action={startConnectAction}>
                <input type="hidden" name="provider" value={provider} />
                <Button type="submit" variant="secondary" className="gap-2">
                  <ProviderMark provider={provider} /> Connect {PROVIDER_LABEL[provider]} calendar
                </Button>
              </form>
            ) : (
              <span key={provider} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-dashed border-line px-3 text-sm text-muted" title="A platform admin has to register the app first (see DEPLOY.md).">
                <ProviderMark provider={provider} /> {PROVIDER_LABEL[provider]}: not set up yet
              </span>
            ),
          )}
        </div>
        {!setUp.microsoft || !setUp.google ? <p className="mt-2 text-xs text-muted">Not set up yet means PubCommand’s connection to that service is still being registered. The subscribe link below works in the meantime.</p> : null}

        {connections.length ? (
          <ul className="mt-4 space-y-3">
            {connections.map((c) => {
              const status = STATUS[c.status] ?? STATUS.paused!;
              const editing = c.status === "choose_calendar" || query.edit === c.id;
              const brands = ownerBrands.get(c.userId) ?? [];
              const synced = c.allBrands ? "All brands" : brands.filter((b) => c.brandIds.includes(b.id)).map((b) => b.name).join(", ") || "No brands";
              return (
                <li key={c.id} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <ProviderMark provider={c.provider} />
                      <span className="min-w-0 break-all text-sm font-semibold">{c.accountEmail}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
                    </div>
                    {c.userId !== userId ? <span className="text-xs text-muted">Connected by {owners.get(c.userId) ?? "someone"}</span> : null}
                  </div>
                  {c.calendarId ? (
                    <p className="mt-1 text-sm text-muted">
                      To “{c.calendarName}” · {synced} · last synced {when(c.lastSyncedAt)}
                      {c.lastCounts && (c.lastCounts.created || c.lastCounts.updated || c.lastCounts.deleted) ? ` (${c.lastCounts.created ?? 0} added, ${c.lastCounts.updated ?? 0} changed, ${c.lastCounts.deleted ?? 0} removed)` : ""}
                    </p>
                  ) : null}
                  {c.lastError ? <p className="mt-1 text-sm text-[#912018]">{c.lastError}</p> : null}
                  {c.status === "needs_reconnect" ? (
                    <form action={startConnectAction} className="mt-2">
                      <input type="hidden" name="provider" value={c.provider} />
                      <Button type="submit" size="sm">
                        Connect {PROVIDER_LABEL[c.provider]} again
                      </Button>
                    </form>
                  ) : editing ? (
                    <div className="mt-3">
                      <TargetForm organizationId={organizationId} connection={c} brands={brands} />
                    </div>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {c.status === "active" ? (
                      <form action={syncNowAction}>
                        <input type="hidden" name="connectionId" value={c.id} />
                        <Button type="submit" variant="secondary" size="sm">
                          Sync now
                        </Button>
                      </form>
                    ) : null}
                    {c.calendarId && !editing && c.status !== "needs_reconnect" ? (
                      <a href={`/editorial/sync?edit=${c.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                        Change calendar or brands
                      </a>
                    ) : null}
                    {c.status === "active" || c.status === "paused" ? (
                      <form action={pauseSyncAction}>
                        <input type="hidden" name="connectionId" value={c.id} />
                        <Button type="submit" variant="ghost" size="sm">
                          {c.status === "active" ? "Pause" : "Resume"}
                        </Button>
                      </form>
                    ) : null}
                    <form action={disconnectSyncAction}>
                      <input type="hidden" name="connectionId" value={c.id} />
                      <Button type="submit" variant="danger" size="sm">
                        Disconnect
                      </Button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </Section>

      <Section title="Subscribe link (any calendar app)">
        <p className="mb-3 text-sm text-muted">
          A private link that Outlook, Google Calendar and Apple Calendar can subscribe to. Those apps check it every few hours, so changes take longer to show than with a connected calendar. Keep it private: anyone with the link can see these dates.
        </p>
        <FeedLinkForm action={createFeedLinkAction} brandName={ctx.brand.name} />
        {tokens.length ? (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">{t.brandId ? (brandName.get(t.brandId) ?? "A brand you no longer see") : "All brands I can see"}</p>
                  <p className="text-xs text-muted">
                    Link {t.prefix}… · made {t.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · last used {when(t.lastUsedAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <RegenerateLinkForm action={regenerateFeedLinkAction} tokenId={t.id} />
                  <form action={revokeFeedLinkAction}>
                    <input type="hidden" name="tokenId" value={t.id} />
                    <Button type="submit" variant="danger" size="sm">
                      Turn off
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <p className="font-semibold">Outlook</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
              <li>Copy the link.</li>
              <li>In Outlook, open the calendar and choose Add calendar → Subscribe from web.</li>
              <li>Paste the link, give it a name, press Import.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold">Google Calendar</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
              <li>Copy the link.</li>
              <li>On calendar.google.com, press + next to Other calendars → From URL.</li>
              <li>Paste the link, press Add calendar.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold">Apple Calendar</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-muted">
              <li>Press “Open in Apple Calendar or Outlook”, or copy the link.</li>
              <li>On a Mac: File → New Calendar Subscription, paste, Subscribe.</li>
              <li>Pick “Every hour” under Auto-refresh.</li>
            </ol>
          </div>
        </div>
      </Section>
    </div>
  );
}
