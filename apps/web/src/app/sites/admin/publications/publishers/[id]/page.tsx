import { loadPublicationTypes } from "@/features/publication-types/store";
import Link from "next/link";
import { notFound } from "next/navigation";
import { publisherFeeds } from "../../../../../../../../../modules/ispy/index";
import { Badge } from "@pubcommand/ui";
import { Flash } from "@/components/ui";
import { countsAsGuru } from "@/features/publications/guru-roles";
import { recordNoteId } from "@/features/publications/brain-notes";
import { PublisherEditForm } from "@/features/publications/forms";
import { funnelLabel, loadPublisherProfile, setupStatusLabel } from "@/features/publications/records";
import { EmailList, Facts, ProfileHeader, PromoList, RefChips, Section, btnSm, feedLabel, linkCls, typeLabel } from "@/features/publications/ui";
import { recordLinks, recordPath } from "@/features/publications/urls";

export const metadata = { title: "Publications · Publisher" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Publications → a publisher: its record, linked organization, brands, publications, gurus, emails, promos. */
export default async function PublisherProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const types = await loadPublicationTypes();
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const [p, links, noteId] = await Promise.all([loadPublisherProfile(id), recordLinks(), recordNoteId("publisher", id)]);
  if (!p) notFound();
  const org = p.organization;
  // A group can publish in several niches (Agora: FinPub + Health).
  const niches = publisherFeeds(p.publisher).map(feedLabel).join(" + ");
  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <ProfileHeader
        kind="Publisher"
        title={p.publisher.name}
        sub={[typeLabel(p.publisher.type), niches, p.parent ? `in ${p.parent.name}` : null].filter(Boolean).join(" · ")}
        actions={
          <>
            {noteId ? <Link href={`/brain/${noteId}`} className={btnSm}>Brain note</Link> : null}
            <Link href={`/publications/manage?feed=${p.publisher.feed}&q=${encodeURIComponent(p.publisher.name)}`} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-muted underline hover:text-ink">Advanced: Manage</Link>
          </>
        }
      />
      <PublisherEditForm publisher={p.publisher} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Record">
          <Facts
            items={[
              ["Type", typeLabel(p.publisher.type)],
              [publisherFeeds(p.publisher).length > 1 ? "Niches" : "Feed", niches],
              ["Publishing group", p.parent ? <Link href={recordPath.publisher(p.parent.id)} className={linkCls}>{p.parent.name}</Link> : "—"],
              ["Sending domains", p.publisher.domains.join(", ") || "—"],
              ["Website", p.publisher.website],
              ["Lists", p.lists],
              ["Hidden from other organizations", p.publisher.hideFromOtherOrgs ? "Yes" : null],
              ["Notes", p.publisher.notes],
            ]}
          />
          {p.children.length ? (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold text-muted">Publishers in this group</p>
              <RefChips items={p.children} href={recordPath.publisher} />
            </div>
          ) : null}
        </Section>

        <Section id="organization" title="Linked organization">
          {org ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>
                <Link href={`/orgs/${org.id}#publisher`} className={linkCls}>{org.name}</Link> is this publisher in PubCommand. Its brands and Publication Setup records are in Publications under it.
              </p>
              <p className="text-muted">
                {org.brands.length} brand{org.brands.length === 1 ? "" : "s"}: {org.brands.map((b) => b.name).join(", ") || "none"} · {org.setupRecords} Publication Setup record{org.setupRecords === 1 ? "" : "s"}
              </p>
              <div className="flex flex-wrap gap-2">
                <a href={links.orgUrl(org.slug, "/")} target="_blank" rel="noreferrer" className={btnSm}>Open org app</a>
                <a href={links.orgUrl(org.slug, "/wiki/publications")} target="_blank" rel="noreferrer" className={btnSm}>Open wiki</a>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Not linked to a PubCommand organization. Link one from Organizations → the organization → <strong>Link to publisher</strong>.</p>
          )}
        </Section>
      </div>

      <Section title="Brands" count={p.brands.length}>
        <RefChips items={p.brands.map((b) => ({ id: b.id, name: b.name, extra: `${b.publications} pubs${b.linkedBrand ? " · PubCommand" : ""}` }))} href={recordPath.brand} />
      </Section>

      <Section title="Publications" count={p.publications.length}>
        {p.publications.length ? (
          <ul className="divide-y divide-line">
            {p.publications.map((x) => (
              <li key={x.id}>
                <Link href={recordPath.publication(x.id)} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 hover:bg-canvas">
                  <span className="font-semibold">{x.name}</span>
                  {x.code ? <Badge tone="accent">{x.code}</Badge> : null}
                  <span className="text-xs text-muted">{[x.brand?.name, funnelLabel(x.funnel, types), setupStatusLabel(x.setupStatus), `${x.gurus} gurus`].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No publications yet.</p>
        )}
      </Section>

      <Section title="Editors" count={p.gurus.filter(countsAsGuru).length} note="Gurus who edit a publication. Contributors (email attribution only) do not count as gurus.">
        <RefChips items={p.gurus.filter(countsAsGuru)} href={recordPath.guru} />
      </Section>

      <EmailList emails={p.emails.recent} count={p.emails.count} />
      <PromoList promos={p.promos.recent} count={p.promos.count} links={links} />
    </div>
  );
}
