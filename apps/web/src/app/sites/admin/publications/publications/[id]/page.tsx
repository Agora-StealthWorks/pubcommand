import { loadPublicationTypes } from "@/features/publication-types/store";
import { pickerTypes } from "@/features/publication-types/core";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { recordNoteId } from "@/features/publications/brain-notes";
import { PublicationIdentityForm, RoleSwitch, SetupEditForm } from "@/features/publications/forms";
import { guruRoleLabel } from "@/features/publications/guru-roles";
import { funnelLabel, loadPublicationProfile, setupStatusLabel } from "@/features/publications/records";
import { latestPubSize } from "@/features/reporting/pub-sizes";
import { EmailList, Facts, ProfileHeader, PromoList, Section, btnSm, feedLabel, linkCls } from "@/features/publications/ui";
import { recordLinks, recordPath } from "@/features/publications/urls";

export const metadata = { title: "Publications · Publication" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Publications → a publication: identity, its Publication Setup (wiki) details, lists, gurus, emails, promos. */
export default async function PublicationProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const types = await loadPublicationTypes();
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const [p, links, noteId] = await Promise.all([loadPublicationProfile(id), recordLinks(), recordNoteId("publication", id)]);
  if (!p) notFound();
  // Today's list size from Reporting → Publication size, by this publication's pub code.
  const size = await latestPubSize(p.publication.code);
  const s = p.setup;
  // Editors (the main gurus) first, as records; contributors (support staff in its emails) as plain names.
  const editors = p.gurus.filter((g) => g.role === "editor");
  const contributors = p.gurus.filter((g) => g.role !== "editor");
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
            <Link href={`/publications/manage?feed=${p.publisher.feed}&q=${encodeURIComponent(p.publication.name)}`} className="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-muted underline hover:text-ink">Advanced: Manage</Link>
          </>
        }
      />
      <PublicationIdentityForm publication={p.publication} types={pickerTypes(types, p.publication.funnel)} />

      <Section title="Record">
        <Facts
          items={[
            ["Pub code", p.publication.code ?? "—"],
            ["Publication type", funnelLabel(p.publication.funnel, types)],
            ["List size", size ? <Link key="s" href="/reporting/publications" className={linkCls}>{`${size.size.toLocaleString("en-US")} active customers (${size.date})`}</Link> : "—"],
            ["Also called", p.publication.aliases.join(", ") || "—"],
            ["Organization", p.organization ? <Link key="o" href={`/orgs/${p.organization.id}`} className={linkCls}>{p.organization.name}</Link> : "—"],
            ["Notes", p.publication.notes],
          ]}
        />
      </Section>

      {s ? (
      <Section id="setup" title="Publication Setup (wiki)" note={s ? <>From {s.organization?.name ?? "its organization"}&apos;s Publication Setup record{s.brand ? ` (${s.brand.name})` : ""}. Edits here also update that wiki.</> : undefined}>
        {(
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
                ["Editors", s.editors.length ? s.editors.map((e) => `${e.name} (${guruRoleLabel(e.role)})`).join(", ") : null],
              ]}
            />
            {!s.deleted ? <SetupEditForm publicationId={p.publication.id} setup={s} /> : null}
          </div>
        )}
      </Section>
      ) : (
        <p id="setup" className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          <strong className="text-ink">Publication Setup:</strong> no record. Competitors&apos; publications have none. For one of ours, link its organization to the publisher, or pick the record in Manage.
        </p>
      )}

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

      <Section title="Editors" count={editors.length} note="The publication's main gurus. Switch a guru to Contributor (or back) here; each change is logged.">
        {editors.length ? (
          <ul className="flex flex-col divide-y divide-line text-sm">
            {editors.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link href={recordPath.guru(g.id)} className={linkCls}>{g.name}</Link>
                <RoleSwitch guruId={g.id} publicationId={p.publication.id} role="editor" back="publication" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No editor yet. Make one of its contributors the editor, or link a guru in Manage gurus.</p>
        )}
      </Section>

      {contributors.length ? (
        // Contributors are support staff used for email attribution only: they never count as gurus, so they sit
        // collapsed under one line.
        <details className="rounded-lg border border-line bg-white">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm text-muted">Email-only contributors ({contributors.length})</summary>
          <div className="border-t border-line px-4 pb-2">
            <p className="pt-2 text-xs text-muted">Support staff who sometimes appear in its emails, used to attribute emails. They are not counted as gurus and have no profile or bio.</p>
            <ul className="flex flex-col divide-y divide-line text-sm">
              {contributors.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{g.name}</span>
                  <RoleSwitch guruId={g.id} publicationId={p.publication.id} role="contributor" back="publication" />
                </li>
              ))}
            </ul>
          </div>
        </details>
      ) : null}

      <EmailList emails={p.emails.recent} count={p.emails.count} />
      <PromoList promos={p.promos.recent} count={p.promos.count} links={links} />
    </div>
  );
}
