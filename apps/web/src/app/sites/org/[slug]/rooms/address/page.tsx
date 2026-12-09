import { Button, Input, Label } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { RecordsTable, StatusPill } from "@/features/domains/ui";
import {
  cancelRoomDomainAction,
  checkRoomAddressAction,
  connectRoomAddressAction,
  keepCurrentRoomAddressAction,
  saveRoomAddressTargetAction,
  useOrgRoomAddressAction,
} from "@/features/rooms/address-actions";
import { brandHostMap, brandHostOf, hostOf, orgRoomsHost, originForBrand } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { cnameTarget, roomDomainFor, roomsRailwayFromEnv } from "@/features/rooms/room-address";
import { NotConnected } from "@/features/rooms/ui";
import { rootDomain } from "@/lib/auth";
import { roomsAt } from "../../../../../../../../../modules/rooms/rooms";

/**
 * Live Rooms → Room address: where this brand's rooms open. By default the organization's PubCommand
 * address (https://<org>.<root>/live/<room>, forwarded to Webinar Rooms by the middleware); or the
 * brand's own domain (a CNAME to the Webinar Rooms service). A brand that has not chosen yet (rooms
 * still on ROOMS_PUBLIC_URL, like Free Market Society) is asked, never moved on its own.
 * Organization admins (rooms.manage).
 */
export default async function RoomAddressPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const [map, pending] = await Promise.all([brandHostMap(api), roomDomainFor(ctx.resolved.id, ctx.brand.id)]);
  const current = originForBrand(map, ctx.brand.id, api.config.publicUrl);
  const ownHost = brandHostOf(map, ctx.brand.id);
  const orgHost = orgRoomsHost(ctx.resolved.slug, rootDomain());
  const orgLive = orgHost ? roomsAt(`https://${orgHost}`, "/") : null;
  const onOrg = !!ownHost && ownHost === orgHost;
  const publicHost = hostOf(api.config.publicUrl);
  const undecided = map.supported && !ownHost;
  const railway = roomsRailwayFromEnv();
  const target = pending ? cnameTarget(pending.records) : null;
  const live = !!pending && ownHost === pending.hostname;
  const example = `${roomsAt(current, "/")}/<room>`;

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        Where {ctx.brand.name}&apos;s rooms open. Every room link, short link and staff sign-in uses this address: your PubCommand address, or your own domain (for example live.
        {ctx.brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}.com).
      </p>

      <section className="max-w-3xl space-y-2 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Your rooms</h2>
        <p className="break-all font-mono text-sm">{example}</p>
        <p className="text-xs text-muted">
          {onOrg
            ? "Your organization's PubCommand address."
            : ownHost
              ? ownHost === publicHost
                ? `Kept on ${ownHost}.`
                : "This brand's own domain."
              : `Not chosen yet: rooms open on ${publicHost ?? "the Live Rooms address"}.`}
        </p>
        {!map.supported ? <p className="text-sm text-[#b54708]">Webinar Rooms needs its latest update before brands can have their own address.</p> : null}
        {ownHost && !onOrg && orgLive ? (
          <form action={useOrgRoomAddressAction} className="flex flex-wrap items-center gap-2 pt-1">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" required className="h-4 w-4" />
              Room links move to {orgLive}
            </label>
            <Button type="submit" size="sm" variant="secondary">
              Go back to the PubCommand address
            </Button>
          </form>
        ) : null}
      </section>

      {undecided && publicHost ? (
        <section className="max-w-3xl space-y-3 rounded-xl border border-[#fedf89] bg-[#fffcf5] p-4 sm:p-5">
          <h2 className="text-base font-semibold">Your rooms are on {publicHost}</h2>
          <p className="text-sm text-muted">
            Pick where {ctx.brand.name}&apos;s rooms open. Nothing moves until you press a button. If {publicHost} is {ctx.brand.name}&apos;s own domain, keep the rooms there: it already
            works, so no DNS change is needed.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <form action={keepCurrentRoomAddressAction}>
              <Button type="submit" size="sm">
                Keep rooms on {publicHost}
              </Button>
            </form>
            {orgLive ? (
              <form action={useOrgRoomAddressAction}>
                <Button type="submit" size="sm" variant="secondary">
                  Move rooms to {orgLive.replace(/^https:\/\//, "")}
                </Button>
              </form>
            ) : null}
          </div>
          <p className="text-xs text-muted">Moving changes every room link of this brand. Links already sent out on {publicHost} keep working: they forward to the new address.</p>
        </section>
      ) : null}

      {map.supported && !pending && (!ownHost || onOrg) ? (
        <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">Use your own domain</h2>
          <p className="text-sm text-muted">Use a subdomain of your website, like live.yourbrand.com. Rooms keep working on the current address until the new one is ready.</p>
          <form action={connectRoomAddressAction} className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Label htmlFor="room-host">Domain</Label>
              <Input id="room-host" name="host" required maxLength={253} placeholder="live.yourbrand.com" autoComplete="off" />
            </div>
            <Button type="submit">Connect domain</Button>
          </form>
        </section>
      ) : null}

      {pending && !live ? (
        <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold [overflow-wrap:anywhere]">{pending.hostname}</h2>
            <StatusPill status={pending.status} />
          </div>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {!pending.railwayDomainId ? (
              <li>
                <span className="font-semibold">A PubCommand platform admin adds the domain in Railway.</span>{" "}
                <span className="text-muted">
                  Railway → the Webinar Rooms project → the <span className="font-mono">web</span> service → Settings → Networking → Custom Domain → type {pending.hostname}, port 3110. Railway then shows
                  a CNAME target: save it below.
                  {railway.missing.length ? ` (PubCommand can do this itself once ${railway.missing.join(", ")} ${railway.missing.length > 1 ? "are" : "is"} set.)` : ""}
                </span>
                <form action={saveRoomAddressTargetAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Label htmlFor="room-target">CNAME target from Railway</Label>
                    <Input id="room-target" name="target" required maxLength={253} placeholder="abc123.up.railway.app" defaultValue={target ?? ""} autoComplete="off" />
                  </div>
                  <Button type="submit" size="sm" variant="secondary">
                    Save target
                  </Button>
                </form>
              </li>
            ) : null}
            <li>
              <span className="font-semibold">At your DNS provider, add a CNAME record: </span>
              <span className="break-all font-mono">
                {pending.hostname} → {target ?? "(the target Railway shows)"}
              </span>
              <span className="block text-muted">Turn any proxy or CDN off (DNS only) so the certificate can be issued.</span>
            </li>
            <li>
              <span className="font-semibold">Press Check again.</span>{" "}
              <span className="text-muted">Once the domain answers with a working certificate, {ctx.brand.name}&apos;s rooms move there. DNS can take up to an hour.</span>
            </li>
          </ol>
          {pending.records.length > 0 ? <RecordsTable records={pending.records} managed={false} /> : null}
          {pending.error ? <p className="text-sm text-[#b54708] [overflow-wrap:anywhere]">{pending.error}</p> : null}
          <p className="text-xs text-muted">{pending.lastCheckedAt ? `Last checked ${pending.lastCheckedAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC.` : "Not checked yet."}</p>
          <div className="flex flex-wrap items-center gap-2">
            <form action={checkRoomAddressAction}>
              <Button type="submit" size="sm">
                Check again
              </Button>
            </form>
            <form action={cancelRoomDomainAction}>
              <Button type="submit" size="sm" variant="secondary">
                Cancel this domain
              </Button>
            </form>
          </div>
        </section>
      ) : null}
    </div>
  );
}
