import { buildSiteUrl, PLATFORM_PERMISSIONS, platformCan } from "@pubcommand/core";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { readSession, readStaff, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { connectionPubCodes, loadConnection } from "@/features/trackrecord/record/connection";
import { trackRecordBrandIds } from "@/features/trackrecord/record/scope";
import { ServiceSettingsForm } from "@/features/trackrecord/record/settings-form";
import { SyncState } from "@/features/trackrecord/record/ui";
import { saveServiceFromConsole, syncOneFromConsole } from "@/server/track-record-actions";

export const metadata = { title: "Track Record settings" };
export const dynamic = "force-dynamic";

/** Admin → Track Record → one publication: the same settings form organizations see, for staff. */
export default async function ConsolePublicationSettings({ params, searchParams }: { params: Promise<{ publicationId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { publicationId } = await params;
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !platformCan(staff.role, PLATFORM_PERMISSIONS.viewOrgs)) return <Denied title="Only platform staff can see the master Track Record" />;
  const canEdit = platformCan(staff.role, PLATFORM_PERMISSIONS.manageModules);
  if (!/^[0-9a-f-]{36}$/i.test(publicationId)) notFound();
  const db = rawPrisma();
  const publication = await db.calendarPublication.findUnique({ where: { id: publicationId }, select: { id: true, code: true, name: true, organizationId: true, brandId: true } });
  if (!publication || !(await trackRecordBrandIds()).has(publication.brandId)) notFound();
  const [organization, brand, connection, services] = await Promise.all([
    db.organization.findUnique({ where: { id: publication.organizationId }, select: { name: true, slug: true } }),
    db.brand.findUnique({ where: { id: publication.brandId }, select: { name: true } }),
    loadConnection(),
    tenantDb(publication.organizationId).trackRecordService.findMany({ where: { source: "AIRTABLE" } }),
  ]);
  const service = (await tenantDb(publication.organizationId).trackRecordService.findFirst({ where: { publicationId } })) ?? null;
  const others = await tenantDb(publication.organizationId).calendarPublication.findMany({ where: { id: { in: services.map((s) => s.publicationId) } }, select: { id: true, code: true } });
  const codeOf = new Map(others.map((p) => [p.id, p]));
  const usedBy = new Map(services.filter((s) => s.publicationId !== publicationId && s.airtablePubCode && codeOf.has(s.publicationId)).map((s) => [s.airtablePubCode!, codeOf.get(s.publicationId)!]));
  const request = await currentRequest();
  const openHref = organization ? buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "org", slug: organization.slug }, pathname: `/performance/open/${publication.id}` }) : null;

  return (
    <div className="max-w-4xl space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <Link href="/track-record" className="text-sm font-semibold text-accent">
        ← Track Record
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-[#dbe7ff] px-2 py-1 text-xs font-bold text-[#1e3a8a]">{publication.code}</span>
        <h1 className="text-xl font-semibold [overflow-wrap:anywhere]">{publication.name}</h1>
        <span className="text-sm text-muted">
          {organization?.name} · {brand?.name}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          {service && service.source !== "NONE" ? <SyncState ok={service.lastSyncOk} at={service.lastSyncAt} message={service.lastSyncMessage} /> : null}
          {openHref ? (
            <a href={openHref} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 font-semibold">
              Open track record ↗
            </a>
          ) : null}
          {canEdit && service && service.source !== "NONE" ? (
            <form action={syncOneFromConsole}>
              <input type="hidden" name="publicationId" value={publication.id} />
              <button className="inline-flex min-h-10 items-center rounded-lg border border-line bg-white px-3 font-semibold">Sync now</button>
            </form>
          ) : null}
        </span>
      </div>
      {service?.lastSyncMessage ? <p className="text-sm text-muted">Last sync: {service.lastSyncMessage}</p> : null}
      {canEdit ? (
        <ServiceSettingsForm
          action={saveServiceFromConsole}
          publication={publication}
          service={service}
          codes={connectionPubCodes(connection)}
          usedBy={usedBy}
          googleClientEmail={connection?.googleClientEmail ?? null}
          cancelHref="/track-record"
        />
      ) : (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">Only staff who manage apps can change a publication&apos;s Track Record settings.</p>
      )}
    </div>
  );
}
