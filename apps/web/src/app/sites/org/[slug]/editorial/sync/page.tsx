import { can } from "@pubcommand/core";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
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
import { listConnectionRows, mayActOn, remoteCalendars, toView, type ConnectionRow, type ConnectionView } from "@/features/calendar/sync/connections";
import { readableBrands, type SyncBrand } from "@/features/calendar/sync/entries";
import { FeedLinkForm, FeedLinkRow } from "@/features/calendar/sync/feed-link-form";
import { listFeedTokens } from "@/features/calendar/sync/feed-tokens";
import { ProviderMark } from "@/features/calendar/sync/provider-mark";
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

/** Calendar and brand picker of the person's own connection. Reads their account's calendars live, with their sign-in. */
async function TargetForm({ row, userId, connection, brands }: { row: ConnectionRow; userId: string; connection: ConnectionView; brands: SyncBrand[] }) {
  let calendars: Awaited<ReturnType<typeof remoteCalendars>> = [];
  let problem: string | null = null;
  try {
    calendars = await remoteCalendars(row, userId);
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

/** Admins only: which providers still need the platform's app registration (DEPLOY.md). */
function AdminSetupNote({ missing }: { missing: SyncProvider[] }) {
  return <p className="mt-2 text-xs text-muted">Admin note: {missing.map((p) => PROVIDER_LABEL[p]).join(" and ")} sync is not set up for the platform yet, so staff see only the subscribe link.</p>;
}

export default async function CalendarSyncPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string; edit?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const ctx = await calendarPage(slug);
  if (!ctx) notFound();
  const organizationId = ctx.resolved.id;
  const userId = ctx.auth.user.id;
  const admin = can(ctx.subject, "settings.manage", { organizationId });
  // Loaded once: the rows (own, or the whole organization for admins), the person's links and brands, and the names
  // of the organization's brands and of other people who connected (for the summary lines).
  const [rows, tokens, myBrands, orgBrands] = await Promise.all([
    listConnectionRows(organizationId, admin ? null : userId),
    listFeedTokens(organizationId, userId),
    readableBrands(organizationId, userId),
    tenantDb(organizationId).brand.findMany({ select: { id: true, name: true } }),
  ]);
  const brandName = new Map(orgBrands.map((b) => [b.id, b.name]));
  const ownerIds = [...new Set(rows.map((c) => c.userId).filter((id) => id !== userId))];
  const owners = ownerIds.length ? new Map((await rawPrisma().user.findMany({ where: { id: { in: ownerIds } }, select: { id: true, name: true, email: true } })).map((u) => [u.id, u.name || u.email])) : new Map<string, string>();
  const setUp = Object.fromEntries(SYNC_PROVIDERS.map((p) => [p, Boolean(providerEnv(p, process.env))])) as Record<SyncProvider, boolean>;
  const shown = SYNC_PROVIDERS.filter((p) => setUp[p]);
  const missing = SYNC_PROVIDERS.filter((p) => !setUp[p]);
  const currentBrand = myBrands.find((b) => b.id === ctx.brand.id) ?? myBrands[0] ?? ctx.brand;

  return (
    <div className="max-w-4xl space-y-5">
      <Flash error={query.error} notice={query.notice} />
      <div>
        <Link href="/editorial/calendar" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
          ‹ Back to the Calendar
        </Link>
        <h2 className="text-lg font-semibold">Sync to your calendar</h2>
        <p className="text-sm text-muted">See the Calendar’s events, issues and promo launches in Outlook, Google or Apple Calendar. It updates by itself.</p>
      </div>

      {shown.length || rows.length ? (
        <Section title="Connect your calendar (recommended)">
          <p className="mb-3 text-sm text-muted">Connect once and pick a calendar. Changes show up there within a minute.</p>
          {shown.length ? (
            <div className="flex flex-wrap gap-2">
              {shown.map((provider) => (
                <form key={provider} action={startConnectAction}>
                  <input type="hidden" name="provider" value={provider} />
                  <Button type="submit" variant="secondary" className="gap-2">
                    <ProviderMark provider={provider} /> Connect {PROVIDER_LABEL[provider]} calendar
                  </Button>
                </form>
              ))}
            </div>
          ) : null}
          {admin && missing.length ? <AdminSetupNote missing={missing} /> : null}

          {rows.length ? (
            <ul className="mt-4 space-y-3">
              {rows.map((row) => {
                const c = toView(row);
                const own = c.userId === userId;
                const status = STATUS[c.status] ?? STATUS.paused!;
                const editing = own && (c.status === "choose_calendar" || query.edit === c.id);
                const synced = c.allBrands ? "All brands" : c.brandIds.map((id) => brandName.get(id)).filter(Boolean).join(", ") || "No brands";
                const mayPause = mayActOn(c, userId, admin, "pause") && (c.status === "active" || c.status === "paused");
                const waiting = c.status === "active" && c.retryAfter && c.retryAfter > new Date() ? c.retryAfter : null;
                return (
                  <li key={c.id} className="rounded-lg border border-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderMark provider={c.provider} />
                        <span className="min-w-0 break-all text-sm font-semibold">{c.accountEmail}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.tone}`}>{status.label}</span>
                      </div>
                      {!own ? <span className="text-xs text-muted">Connected by {owners.get(c.userId) ?? "someone"}</span> : null}
                    </div>
                    {c.calendarId ? (
                      <p className="mt-1 text-sm text-muted">
                        To “{c.calendarName}” · {synced} · last synced {when(c.lastSyncedAt)}
                        {c.lastCounts && (c.lastCounts.created || c.lastCounts.updated || c.lastCounts.deleted) ? ` (${c.lastCounts.created ?? 0} added, ${c.lastCounts.updated ?? 0} changed, ${c.lastCounts.deleted ?? 0} removed)` : ""}
                      </p>
                    ) : null}
                    {c.lastError ? <p className="mt-1 text-sm text-[#912018]">{c.lastError}</p> : null}
                    {waiting ? <p className="mt-1 text-xs text-muted">Next try after {waiting.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET.</p> : null}
                    {own && c.status === "needs_reconnect" && setUp[c.provider] ? (
                      <form action={startConnectAction} className="mt-2">
                        <input type="hidden" name="provider" value={c.provider} />
                        <Button type="submit" size="sm">
                          Connect {PROVIDER_LABEL[c.provider]} again
                        </Button>
                      </form>
                    ) : editing ? (
                      <div className="mt-3">
                        <TargetForm row={row} userId={userId} connection={c} brands={myBrands} />
                      </div>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {own && c.status === "active" ? (
                        <form action={syncNowAction}>
                          <input type="hidden" name="connectionId" value={c.id} />
                          <Button type="submit" variant="secondary" size="sm">
                            Sync now
                          </Button>
                        </form>
                      ) : null}
                      {own && c.calendarId && !editing && c.status !== "needs_reconnect" ? (
                        <a href={`/editorial/sync?edit=${c.id}`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
                          Change calendar or brands
                        </a>
                      ) : null}
                      {mayPause ? (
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
      ) : admin ? (
        <AdminSetupNote missing={missing} />
      ) : null}

      <Section title="Or get a subscribe link (any calendar app)">
        <p id="subscribe" className="mb-3 scroll-mt-4 text-sm text-muted">
          Works in Outlook, Google and Apple Calendar, but they check it only every few hours. Keep it private: anyone with the link can see these dates.
        </p>
        <FeedLinkForm action={createFeedLinkAction} brandName={currentBrand.name} brandCount={myBrands.length} hasThis={tokens.some((t) => t.brandId === currentBrand.id)} hasAll={tokens.some((t) => t.brandId === null)} />
        {tokens.length ? (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
            {tokens.map((t) => (
              <FeedLinkRow
                key={t.id}
                action={regenerateFeedLinkAction}
                tokenId={t.id}
                actions={
                  <form action={revokeFeedLinkAction}>
                    <input type="hidden" name="tokenId" value={t.id} />
                    <Button type="submit" variant="danger" size="sm">
                      Turn off
                    </Button>
                  </form>
                }
              >
                <p className="font-semibold">{t.brandId ? (myBrands.some((b) => b.id === t.brandId) ? brandName.get(t.brandId) : "A brand you no longer see") : "All brands I can see"}</p>
                <p className="text-xs text-muted">
                  Link {t.prefix}… · made {t.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · last used {when(t.lastUsedAt)}
                </p>
              </FeedLinkRow>
            ))}
          </ul>
        ) : null}
        <details className="mt-4 text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent">How to add the link by hand</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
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
        </details>
      </Section>
    </div>
  );
}
