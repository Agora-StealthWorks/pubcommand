import { tenantDb } from "@pubcommand/db";
import { Badge, Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { deletePlatform, newVersion, savePlatform } from "@/features/copy-tools/actions";
import { copyToolsContext } from "@/features/copy-tools/context";
import { shortDay } from "@/features/copy-tools/tabs";
import { brandPublications, copywriterOptions, findPlatform, publicationGurus } from "@/features/copy-tools/data";
import { platformView } from "@/features/copy-tools/send";
import { PROMO_FORMATS } from "../../../../../../../../../../modules/editorial/promos";
import { displayDate, missingForSend } from "../../../../../../../../../../modules/copy-tools/platform";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-4">
      <h3 className="mb-3 font-semibold">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Shown({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="pc-break whitespace-pre-line text-sm">{value.trim() ? value : "—"}</p>
    </div>
  );
}

export default async function PlatformPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; platformId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { slug, platformId } = await params;
  const query = await searchParams;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const platform = await findPlatform(viewer, platformId);
  if (!platform) notFound();
  const view = await platformView(viewer, platform);
  const s = view.sections;
  const editable = platform.status === "draft" && platform.authorId === viewer.userId && viewer.canWrite;
  const dateValue = platform.platformDate ? platform.platformDate.toISOString().slice(0, 10) : "";
  const project = platform.projectId
    ? await tenantDb(viewer.organizationId).promoProject.findFirst({ where: { id: platform.projectId }, select: { stage: { select: { name: true } } } })
    : null;
  const versions = platform.projectId
    ? await tenantDb(viewer.organizationId).copyPlatform.findMany({
        where: { projectId: platform.projectId, deletedAt: null, OR: [{ status: "sent" }, { authorId: viewer.userId }] },
        orderBy: [{ versionNo: "asc" }, { createdAt: "asc" }],
        select: { id: true, versionNo: true, status: true, sentAt: true },
      })
    : [];

  const header = (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm">
          <Link href="/copy-tools/platforms" className="text-accent">
            ← Copy platforms
          </Link>
        </p>
        <h2 className="pc-break mt-1 text-lg font-semibold">{view.title || "Untitled copy platform"}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
          {platform.status === "sent" ? <Badge tone="ok">Sent v{platform.versionNo}</Badge> : <Badge tone="warn">Not sent · only you see it</Badge>}
          {platform.sentAt ? <span>Sent {shortDay(platform.sentAt)}</span> : null}
          {project ? <span>· Promo project stage: {project.stage.name}</span> : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {platform.status === "sent" ? (
          <a href={`/copy-tools/platforms/${platform.id}/document`} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
            Download Word document
          </a>
        ) : null}
        {platform.status === "sent" && viewer.canWrite ? (
          <form action={newVersion}>
            <input type="hidden" name="platformId" value={platform.id} />
            <Button type="submit" variant="secondary">
              New version
            </Button>
          </form>
        ) : null}
      </div>
    </div>
  );

  const versionList =
    versions.length > 1 ? (
      <p className="mb-4 text-sm text-muted">
        Versions:{" "}
        {versions.map((v, i) => (
          <span key={v.id}>
            {i ? " · " : ""}
            {v.id === platform.id ? <strong>{v.status === "sent" ? `v${v.versionNo}` : "unsent"}</strong> : <Link href={`/copy-tools/platforms/${v.id}`} className="text-accent">{v.status === "sent" ? `v${v.versionNo}` : "unsent"}</Link>}
          </span>
        ))}
      </p>
    ) : null;

  if (!editable) {
    return (
      <div>
        {header}
        <Flash error={query.error} notice={query.notice} />
        {versionList}
        <div className="grid gap-4 lg:grid-cols-2">
          <Section title="Basics">
            <Shown label="Date" value={displayDate(dateValue)} />
            <Shown label="Copywriter" value={view.copywriter} />
            <Shown label="Promo title" value={view.title} />
            <Shown label="Publication" value={view.publication} />
            <Shown label="Format" value={s.format} />
            <Shown label="Guru(s)" value={view.gurus.join(", ")} />
          </Section>
          <Section title="The Big Idea">
            <Shown label="Premise / What is the big idea?" value={s.premise} />
            <Shown label="Investment(s)" value={s.investments} />
          </Section>
          <Section title="Fulfillment reports">
            <Shown label="Featured report" value={s.featuredReport} />
            <Shown label="Bonus reports" value={s.bonusReports.join("\n")} />
          </Section>
          <Section title="The Offer">
            <Shown label="Refund period" value={s.refundPeriod} />
            <Shown label="Pricing" value={s.pricing} />
            <Shown label="New guarantees" value={s.newGuarantees} />
          </Section>
          <Section title="Important notes">
            <Shown label="Catalyst date" value={displayDate(s.catalystDate)} />
            <Shown label="CUB date" value={displayDate(s.cubDate)} />
            <Shown label="Legal review date" value={displayDate(s.legalReviewDate)} />
            <Shown label="Anything else" value={s.other} />
          </Section>
        </div>
      </div>
    );
  }

  const [publications, people] = await Promise.all([brandPublications(viewer), copywriterOptions(viewer)]);
  const gurus = platform.projectId ? [] : await publicationGurus(publications.map((p) => p.id));
  const chosenGurus = new Set(platform.gurus.map((g) => g.guruId));
  const missing = missingForSend({ workingTitle: platform.workingTitle, publicationId: platform.publicationId, sections: s, hasProject: Boolean(platform.projectId) });

  return (
    <div>
      {header}
      <Flash error={query.error} notice={query.notice} />
      {versionList}
      <form action={savePlatform} className="space-y-4">
        <input type="hidden" name="platformId" value={platform.id} />
        <Section title="Basics">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label htmlFor="cp-date">Date</Label>
              <Input id="cp-date" name="platformDate" type="date" defaultValue={dateValue} />
            </div>
            <div>
              <Label htmlFor="cp-copywriter">Copywriter *</Label>
              <select id="cp-copywriter" name="copywriterUserId" className="pc-control w-full" defaultValue={s.copywriterUserId ?? ""}>
                <option value="">Choose…</option>
                {people.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            {platform.projectId ? (
              <>
                <Shown label="Promo title" value={view.title} />
                <Shown label="Publication" value={view.publication} />
              </>
            ) : (
              <>
                <div>
                  <Label htmlFor="cp-title">Promo title *</Label>
                  <Input id="cp-title" name="workingTitle" maxLength={200} defaultValue={platform.workingTitle ?? ""} placeholder="Working title" />
                </div>
                <div>
                  <Label htmlFor="cp-publication">Publication *</Label>
                  <select id="cp-publication" name="publicationId" className="pc-control w-full" defaultValue={platform.publicationId ?? ""}>
                    <option value="">Choose…</option>
                    {publications.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.code ? ` (${p.code})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            <div>
              <Label htmlFor="cp-format">Format</Label>
              <select id="cp-format" name="format" className="pc-control w-full" defaultValue={s.format}>
                <option value="">Choose…</option>
                {[...new Set([...PROMO_FORMATS, ...(s.format ? [s.format] : [])])].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {platform.projectId ? (
            <Shown label="Guru(s)" value={view.gurus.join(", ")} />
          ) : (
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Guru(s)</legend>
              {gurus.length ? (
                <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border border-line p-2 sm:grid-cols-2">
                  {gurus.map((g) => (
                    <label key={g.id} className="flex min-h-9 items-center gap-2 text-sm">
                      <input type="checkbox" name="guruIds" value={g.id} defaultChecked={chosenGurus.has(g.id)} />
                      {g.name}
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">No gurus are linked to this brand&apos;s publications yet (Console → Publications).</p>
              )}
            </fieldset>
          )}
        </Section>
        <Section title="The Big Idea">
          <div>
            <Label htmlFor="cp-premise">Premise / What is the big idea? *</Label>
            <Textarea id="cp-premise" name="premise" rows={5} maxLength={4000} defaultValue={s.premise} />
          </div>
          <div>
            <Label htmlFor="cp-investments">Investment(s)</Label>
            <Textarea id="cp-investments" name="investments" rows={3} maxLength={4000} defaultValue={s.investments} />
          </div>
        </Section>
        <Section title="Fulfillment reports">
          <div>
            <Label htmlFor="cp-featured">Featured report</Label>
            <Input id="cp-featured" name="featuredReport" maxLength={500} defaultValue={s.featuredReport} />
          </div>
          <div>
            <Label htmlFor="cp-bonus">Bonus reports</Label>
            <Textarea id="cp-bonus" name="bonusReports" rows={3} maxLength={4000} defaultValue={s.bonusReports.join("\n")} placeholder="One report per line" />
          </div>
        </Section>
        <Section title="The Offer">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label htmlFor="cp-refund">Refund period</Label>
              <Input id="cp-refund" name="refundPeriod" maxLength={300} defaultValue={s.refundPeriod} />
            </div>
            <div>
              <Label htmlFor="cp-pricing">Pricing</Label>
              <Input id="cp-pricing" name="pricing" maxLength={4000} defaultValue={s.pricing} />
            </div>
          </div>
          <div>
            <Label htmlFor="cp-guarantees">New guarantees</Label>
            <Textarea id="cp-guarantees" name="newGuarantees" rows={2} maxLength={4000} defaultValue={s.newGuarantees} />
          </div>
        </Section>
        <Section title="Important notes">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="cp-catalyst">Catalyst date</Label>
              <Input id="cp-catalyst" name="catalystDate" type="date" defaultValue={s.catalystDate} />
            </div>
            <div>
              <Label htmlFor="cp-cub">CUB date</Label>
              <Input id="cp-cub" name="cubDate" type="date" defaultValue={s.cubDate} />
            </div>
            <div>
              <Label htmlFor="cp-legal">Legal review date</Label>
              <Input id="cp-legal" name="legalReviewDate" type="date" defaultValue={s.legalReviewDate} />
            </div>
          </div>
          <div>
            <Label htmlFor="cp-other">Anything else</Label>
            <Textarea id="cp-other" name="other" rows={3} maxLength={4000} defaultValue={s.other} />
          </div>
        </Section>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {missing.length ? <p className="mr-auto text-sm text-muted">Needed before sending: {missing.join(", ")}.</p> : null}
          <Button type="submit" variant="secondary">
            Save
          </Button>
          <Button type="submit" name="next" value="review">
            Save and review
          </Button>
        </div>
      </form>
      <form action={deletePlatform} className="mt-6 border-t border-line pt-4">
        <input type="hidden" name="platformId" value={platform.id} />
        <Button type="submit" variant="danger" size="sm">
          Delete this unsent platform
        </Button>
      </form>
    </div>
  );
}
