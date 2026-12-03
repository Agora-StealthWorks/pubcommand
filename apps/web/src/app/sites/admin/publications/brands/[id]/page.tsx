import { loadPublicationTypes } from "@/features/publication-types/store";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentBrandId } from "@/features/publications/one-brand";
import { Badge } from "@pubcommand/ui";
import { Flash } from "@/components/ui";
import { countsAsGuru } from "@/features/publications/guru-roles";
import { recordNoteId } from "@/features/publications/brain-notes";
import { BrandEditForm, BrandMoveForm } from "@/features/publications/forms";
import { loadMoveTargets } from "@/features/publications/move-brand";
import { funnelLabel, loadBrandProfile, setupStatusLabel } from "@/features/publications/records";
import { EmailList, Facts, ProfileHeader, PromoList, RefChips, Section, btnSm, feedLabel, linkCls, typeLabel } from "@/features/publications/ui";
import { recordLinks, recordPath } from "@/features/publications/urls";

export const metadata = { title: "Publications · Brand" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Publications → a brand: its publisher, linked PubCommand brand, publications, gurus, emails, promos. */
export default async function BrandProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const types = await loadPublicationTypes();
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const [b, links, noteId, targets] = await Promise.all([loadBrandProfile(id), recordLinks(), recordNoteId("brand", id), loadMoveTargets(id)]);
  if (!b) {
    // An old id (the brand took its organization brand's id: one brand record) lands on the brand's page.
    const now = await currentBrandId(id);
    if (now) redirect(`${recordPath.brand(now)}${query.notice ? `?notice=${encodeURIComponent(query.notice)}` : query.error ? `?error=${encodeURIComponent(query.error)}` : ""}`);
    notFound();
  }
  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <ProfileHeader
        kind="Brand"
        title={b.brand.name}
        sub={<>Brand of <Link href={recordPath.publisher(b.publisher.id)} className={linkCls}>{b.publisher.name}</Link> · {typeLabel(b.publisher.type)} · {feedLabel(b.publisher.feed)}</>}
        actions={
          <>
            {noteId ? <Link href={`/brain/${noteId}`} className={btnSm}>Brain note</Link> : null}
            <Link href={`/publications/manage?feed=${b.publisher.feed}&q=${encodeURIComponent(b.publisher.name)}`} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-muted underline hover:text-ink">Advanced: Manage</Link>
          </>
        }
      />
      <BrandEditForm brand={b.brand} linkedBrandId={b.linkedBrand?.id ?? null} orgBrands={b.organization?.brands ?? null} />
      <BrandMoveForm brand={b.brand} count={b.publications.length} linked={Boolean(b.linkedBrand)} targets={targets} />

      <Section title="Record">
        <Facts
          items={[
            ["Also called", b.brand.aliases.join(", ") || "—"],
            ["PubCommand brand", b.linkedBrand ? `${b.linkedBrand.name}${b.linkedBrand.organization ? ` (${b.linkedBrand.organization.name})` : ""}` : "Not linked"],
            [
              "Organization",
              b.organization ? (
                <span key="o" className="flex flex-wrap gap-2">
                  <Link href={`/orgs/${b.organization.id}`} className={linkCls}>{b.organization.name}</Link>
                  <a href={links.orgUrl(b.organization.slug, "/wiki/publications")} target="_blank" rel="noreferrer" className={linkCls}>Open wiki</a>
                </span>
              ) : "—",
            ],
          ]}
        />
      </Section>

      <Section title="Publications" count={b.publications.length}>
        {b.publications.length ? (
          <ul className="divide-y divide-line">
            {b.publications.map((x) => (
              <li key={x.id}>
                <Link href={recordPath.publication(x.id)} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 hover:bg-canvas">
                  <span className="font-semibold">{x.name}</span>
                  {x.code ? <Badge tone="accent">{x.code}</Badge> : null}
                  <span className="text-xs text-muted">{[funnelLabel(x.funnel, types), setupStatusLabel(x.setupStatus), `${x.gurus} gurus`].join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No publications yet.</p>
        )}
      </Section>

      <Section title="Editors" count={b.gurus.filter(countsAsGuru).length} note="Gurus who edit a publication. Contributors (email attribution only) do not count as gurus.">
        <RefChips items={b.gurus.filter(countsAsGuru)} href={recordPath.guru} />
      </Section>

      <EmailList emails={b.emails.recent} count={b.emails.count} />
      <PromoList promos={b.promos.recent} count={b.promos.count} links={links} />
    </div>
  );
}
