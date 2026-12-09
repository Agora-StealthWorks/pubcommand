import { tenantDb } from "@pubcommand/db";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { ROOMS_TARGET_PATH, roomsTargetValue } from "@/features/domains/targets";
import { StatusPill } from "@/features/domains/ui";
import { keepCurrentRoomAddressAction, useOrgRoomAddressAction } from "@/features/rooms/address-actions";
import { brandHostMap, brandHostOf, hostOf, orgRoomsHost, originForBrand } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { NotConnected } from "@/features/rooms/ui";
import { rootDomain } from "@/lib/auth";
import type { DomainStatus } from "../../../../../../../../../modules/settings/domains/status";
import { roomsAt } from "../../../../../../../../../modules/rooms/rooms";

/**
 * Live Rooms → Room address: where this brand's rooms open. By default the organization's PubCommand
 * address (https://<org>.<root>/live/<room>, forwarded to Webinar Rooms by the middleware), saved
 * for every brand at boot (features/rooms/boot-defaults.ts); Free Market Society keeps
 * ROOMS_PUBLIC_URL's host. A brand's own domain is connected in Settings → Domains (target Live
 * Rooms) and becomes its address once Active. Organization admins (rooms.manage).
 */
export default async function RoomAddressPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug, "rooms.manage");
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const [map, domains] = await Promise.all([
    brandHostMap(api),
    tenantDb(ctx.resolved.id).customDomain.findMany({
      where: { brandId: ctx.brand.id, targetPath: ROOMS_TARGET_PATH, redirectToHost: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, hostname: true, status: true },
    }),
  ]);
  const current = originForBrand(map, ctx.brand.id, api.config.publicUrl);
  const ownHost = brandHostOf(map, ctx.brand.id);
  const orgHost = orgRoomsHost(ctx.resolved.slug, rootDomain());
  const orgLive = orgHost ? roomsAt(`https://${orgHost}`, "/") : null;
  const onOrg = !!ownHost && ownHost === orgHost;
  const publicHost = hostOf(api.config.publicUrl);
  const onDomain = domains.find((d) => d.hostname === ownHost && d.status === "ACTIVE");
  const waiting = domains.filter((d) => d.status !== "ACTIVE");
  const example = `${roomsAt(current, "/")}/<room>`;
  const connectHref = `/settings/domains?${new URLSearchParams({ target: roomsTargetValue(ctx.brand.id) }).toString()}#connect`;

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
            : onDomain
              ? "Your own domain, connected in Settings → Domains. To change it, change or remove the domain there."
              : ownHost
                ? ownHost === publicHost
                  ? `Kept on ${ownHost}.`
                  : "This brand's own domain."
                : `No address saved yet: rooms open on ${publicHost ?? "the Live Rooms address"}.`}
        </p>
        {!map.supported ? <p className="text-sm text-[#b54708]">Webinar Rooms can&apos;t be reached or needs its latest update before brands have their own address.</p> : null}
        {ownHost && !onOrg && !onDomain && orgLive ? (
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

      {map.supported && !ownHost && publicHost ? (
        <section className="max-w-3xl space-y-3 rounded-xl border border-[#fedf89] bg-[#fffcf5] p-4 sm:p-5">
          <h2 className="text-base font-semibold">No address saved for {ctx.brand.name} yet</h2>
          <p className="text-sm text-muted">
            PubCommand saves every brand&apos;s address on its own when it starts. It hasn&apos;t for this brand yet, so its rooms open on {publicHost}. If {publicHost} is{" "}
            {ctx.brand.name}&apos;s own domain, keep the rooms there.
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
                  Use {orgLive.replace(/^https:\/\//, "")}
                </Button>
              </form>
            ) : null}
          </div>
        </section>
      ) : null}

      {waiting.length ? (
        <section className="max-w-3xl space-y-2 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">Being connected</h2>
          <ul className="space-y-1 text-sm">
            {waiting.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2">
                <span className="break-all font-mono">{d.hostname}</span>
                <StatusPill status={d.status as DomainStatus} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            Rooms move there once the domain is Active. Follow its DNS steps in{" "}
            <Link href="/settings/domains" className="text-accent hover:underline">
              Settings → Domains
            </Link>
            .
          </p>
        </section>
      ) : null}

      {map.supported && !onDomain && !waiting.length && ownHost !== publicHost ? (
        <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">Use your own domain</h2>
          <p className="text-sm text-muted">
            Connect a domain like live.yourbrand.com in Settings → Domains and choose {ctx.brand.name}&apos;s rooms as its page. Rooms keep working on the current address until the
            domain is Active.
          </p>
          <Link
            href={connectHref}
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-accent bg-accent px-4 text-sm font-semibold text-white hover:bg-[#1e40af]"
          >
            Use your own domain
          </Link>
        </section>
      ) : null}
    </div>
  );
}
