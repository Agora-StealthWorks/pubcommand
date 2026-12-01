import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { recordNoteId } from "@/features/publications/brain-notes";
import { PublicationIdentityForm, SetupEditForm } from "@/features/publications/forms";
import { funnelLabel, loadPublicationProfile, setupStatusLabel } from "@/features/publications/records";
import { EmailList, Facts, ProfileHeader, PromoList, RefChips, Section, btnSm, feedLabel, linkCls } from "@/features/publications/ui";
import { recordLinks, recordPath } from "@/features/publications/urls";

export const metadata = { title: "Publications · Publication" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Publications → a publication: identity, its Publication Setup (wiki) details, lists, gurus, emails, promos. */
export default async function PublicationProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const [p, links, noteId] = await Promise.all([loadPublicationProfile(id), recordLinks(), recordNoteId("publication", id)]);
  if (!p) notFound();
  const s = p.setup;
  const wiki = s?.organization ? links.orgUrl(s.organization.slug, `/wiki/publications/${encodeURIComponent(s.slug ?? s.id)}`) : null;
  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <ProfileHeader
        kind="Publication"
        title={`${p.publication.name}${p.publication.code ? ` (${p.publication.code})` : ""}`}
        sub={<><Link href={recordPath.publisher(p.publisher.id)} className={linkCls}>{p.publisher.name}</Link>{p.brand ? <> · <Link href={recordPath.brand(p.brand.id)} className={linkCls}>{p.brand.name}</Link></> : null} · {feedLabel(p.publisher.feed)}</>}
        actions={
          <>
            {wiki ? <a href={wiki} target="_blank" rel="noreferrer" className={btnSm}>Open in {s!.organization!.name} wiki</a> : null}
            {noteId ? <Link href={`/brain/${noteId}`} className={btnSm}>Brain note</Link> : null}
            <Link href={`/publications/manage?feed=${p.publisher.feed}&q=${encodeURIComponent(p.publication.name)}`} className={btnSm}>Edit in Manage</Link>
          </>
        }
      />
      <PublicationIdentityForm publication={p.publication} />

      <Section title="Record">
        <Facts
          items={[
            ["Pub code", p.publication.code ?? "—"],
            ["Funnel", funnelLabel(p.publication.funnel)],
            ["Also called", p.publication.aliases.join(", ") || "—"],
            ["Publisher", <Link key="p" href={recordPath.publisher(p.publisher.id)} className={linkCls}>{p.publisher.name}</Link>],
            ["Brand", p.brand ? <Link key="b" href={recordPath.brand(p.brand.id)} className={linkCls}>{p.brand.name}</Link> : "—"],
            ["Organization", p.organization ? <Link key="o" href={`/orgs/${p.organization.id}`} className={linkCls}>{p.organization.name}</Link> : "—"],
            ["Notes", p.publication.notes],
          ]}
        />
      </Section>

      <Section id="setup" title="Publication Setup (wiki)" note={s ? <>From {s.organization?.name ?? "its organization"}&apos;s Publication Setup record{s.brand ? ` (${s.brand.name})` : ""}. Edited here updates that wiki too.</> : undefined}>
        {s ? (
          <div className="flex flex-col gap-3">
            <Facts
              items={[
                ["Status", setupStatusLabel(s.deleted ? "deleted" : s.status)],
                ["Tagline", s.tagline],
                ["Frequency", s.frequency],
                ["Codes", [s.code, s.dedicatedCode ? `dedicated ${s.dedicatedCode}` : null].filter(Boolean).join(", ")],
                ["Description", s.description],
                ["Long description", s.longDescription ? <span key="l" className="whitespace-pre-line">{s.longDescription}</span> : null],
                ["Positioning", s.positioning],
                ["Audience", s.audience],
                ["Website", s.websiteUrl ? <a key="w" href={s.websiteUrl} target="_blank" rel="noreferrer" className={linkCls}>{s.websiteUrl}</a> : null],
                ["Sign-up page", s.signupUrl ? <a key="su" href={s.signupUrl} target="_blank" rel="noreferrer" className={linkCls}>{s.signupUrl}</a> : null],
                ["Offers", s.offers.length ? s.offers.map((o) => [o.label, o.price, o.term].filter(Boolean).join(" ")).join("; ") : null],
                ["Editors", s.editors.length ? s.editors.map((e) => `${e.name} (${e.role})`).join(", ") : null],
              ]}
            />
            {!s.deleted ? <SetupEditForm publicationId={p.publication.id} setup={s} /> : null}
          </div>
        ) : (
          <p className="text-sm text-muted">Not in Publication Setup. A competitor&apos;s publication has no Setup record; for one of ours, link it in Manage (Settings → Publication Setup record) or link its organization to the publisher.</p>
        )}
      </Section>

      <Section title="Lists" count={p.lists.length}>
        {p.lists.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {p.lists.map((l) => (
              <li key={l.id} className={l.isIgnored ? "text-muted line-through" : ""}>
                {l.name} <span className="text-xs text-muted">({l.kind === "DEDICATED" ? "dedicated" : "editorial"}{l.editorialPubCode ? ` · ${l.editorialPubCode}` : ""}{l.dedicatedPubCode ? ` · ${l.dedicatedPubCode}` : ""})</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No lists yet.</p>
        )}
      </Section>

      <Section title="Gurus" count={p.gurus.length}>
        <RefChips items={p.gurus.map((g) => ({ id: g.id, name: g.name, extra: g.role }))} href={recordPath.guru} />
      </Section>

      <EmailList emails={p.emails.recent} count={p.emails.count} />
      <PromoList promos={p.promos.recent} count={p.promos.count} links={links} />
    </div>
  );
}
