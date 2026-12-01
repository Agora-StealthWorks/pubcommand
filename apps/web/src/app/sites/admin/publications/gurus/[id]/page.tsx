import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { recordNoteId } from "@/features/publications/brain-notes";
import { ConfirmPublisherForm, GuruBioForm, GuruEditForm, RoleSwitch } from "@/features/publications/forms";
import { GURU_NAME_DAYS, loadGuruProfile } from "@/features/publications/records";
import { EmailList, Facts, ProfileHeader, PromoList, Section, btnSm, feedLabel, linkCls } from "@/features/publications/ui";
import { recordLinks, recordPath } from "@/features/publications/urls";

export const metadata = { title: "Publications · Guru" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Console → Publications → a guru: publishers, publications, lists, their Publication Setup bio, emails and promos. */
export default async function GuruProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  if (!UUID.test(id)) notFound();
  const [g, links, noteId] = await Promise.all([loadGuruProfile(id), recordLinks(), recordNoteId("guru", id)]);
  if (!g) notFound();
  // Only its editor links count; contributor links (email attribution only) sit collapsed under one line.
  const edits = g.publications.filter((p) => p.role === "editor");
  const contributes = g.publications.filter((p) => p.role !== "editor");
  const pubRow = (p: (typeof g.publications)[number]) => (
    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span>
        <Link href={recordPath.publication(p.id)} className={linkCls}>{p.name}</Link>
        <span className="text-xs text-muted">{[p.code, p.publisher.name].filter(Boolean).map((x) => ` · ${x}`).join("")}</span>
      </span>
      <RoleSwitch guruId={g.guru.id} publicationId={p.id} role={p.role} back="guru" />
    </li>
  );
  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      {g.guru.isIgnored ? (
        <p className="rounded-lg border border-[#fedf89] bg-[#fffaeb] px-4 py-3 text-sm text-[#93370d]">
          <strong>Removed.</strong> This guru is ignored: it is not in the directories, pickers, matching or the Brain. To bring it back, open Manage gurus and untick Ignored.
        </p>
      ) : null}
      <ProfileHeader
        kind="Guru"
        title={g.guru.name}
        sub={[g.publisher?.name, feedLabel(g.guru.feed), g.contributorOnly ? "contributor only" : null, g.guru.isSecondaryVoice ? "secondary voice" : null, g.guru.isIgnored ? "ignored" : null].filter(Boolean).join(" · ")}
        actions={
          <>
            {noteId ? <Link href={`/brain/${noteId}`} className={btnSm}>Brain note</Link> : null}
            <Link href={`/publications/manage/gurus?feed=${g.guru.feed}&q=${encodeURIComponent(g.guru.name)}`} className={btnSm}>Link publications and lists</Link>
          </>
        }
      />
      {g.publisher && (g.guru.publisherSource === "auto" || g.guru.publisherSource === "curated") ? <ConfirmPublisherForm guruId={g.guru.id} publisher={g.publisher.name} source={g.guru.publisherSource} /> : null}
      {g.contributorOnly ? (
        <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">
          <strong className="text-ink">Contributor only.</strong> Contributors are support staff who sometimes appear in emails: they have no bio and no Brain note. Make this guru the editor of a publication below to give them a full profile.
        </p>
      ) : (
        <GuruEditForm guru={g.guru} />
      )}

      <Section title="Record">
        <Facts
          items={[
            ["Also called", g.guru.aliases.join(", ") || "—"],
            ["Main publisher", g.publisher ? <Link key="p" href={recordPath.publisher(g.publisher.id)} className={linkCls}>{g.publisher.name}</Link> : "—"],
            ["Other publishers", g.otherPublishers.length ? g.otherPublishers.map((p) => p.name).join(", ") : null],
            ["Notes", g.guru.notes],
          ]}
        />
      </Section>

      {g.contributorOnly ? null : (
      <Section title="Bio (Publication Setup)" count={g.editors.length || undefined}>
        {g.editors.length ? (
          <div className="flex flex-col gap-4">
            {g.editors.map((e) => (
              <div key={e.id} className="flex flex-col gap-2">
                <p className="text-sm">
                  <strong>{e.name}</strong>
                  {e.title ? `, ${e.title}` : ""} · {e.organization.name} ·{" "}
                  <a href={links.orgUrl(e.organization.slug, `/wiki/editors/${encodeURIComponent(e.slug)}`)} target="_blank" rel="noreferrer" className={linkCls}>Open in wiki</a>
                </p>
                {e.shortBio ? <p className="text-sm">{e.shortBio}</p> : null}
                {e.longBio ? <p className="whitespace-pre-line text-sm text-muted">{e.longBio}</p> : null}
                {e.specialties.length ? <p className="text-xs text-muted">Specialties: {e.specialties.join(", ")}</p> : null}
                <GuruBioForm guruId={g.guru.id} editor={e} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted">No Publication Setup editor is linked to this guru. An organization&apos;s editor links here automatically when its name matches this guru.</p>
        )}
      </Section>
      )}

      <Section title="Editor of" count={edits.length} note="The publications this guru writes (its main guru).">
        {edits.length ? (
          <ul className="flex flex-col divide-y divide-line text-sm">{edits.map(pubRow)}</ul>
        ) : (
          <p className="text-sm text-muted">Not the editor of any publication yet.</p>
        )}
        {contributes.length ? (
          <details className="mt-3 rounded-md border border-line">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm text-muted">Email-only contributor on ({contributes.length})</summary>
            <div className="border-t border-line px-3">
              <p className="pt-2 text-xs text-muted">Publications whose emails sometimes name this guru as support staff. Used to attribute emails; these do not count.</p>
              <ul className="flex flex-col divide-y divide-line text-sm">{contributes.map(pubRow)}</ul>
            </div>
          </details>
        ) : null}
      </Section>

      <Section title="Lists" count={g.lists.length}>
        {g.lists.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {g.lists.map((l) => (
              <li key={l.id} className={l.isIgnored ? "text-muted line-through" : ""}>{l.name}{l.isPrimary ? " ★" : ""}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Not on any list yet.</p>
        )}
      </Section>

      <EmailList emails={g.emails.recent} count={g.emails.count} capped={g.emails.capped} note={`Emails on their lists, plus emails that name them from the last ${GURU_NAME_DAYS} days.`} />
      <PromoList promos={g.promos.recent} count={g.promos.count} links={links} />
    </div>
  );
}
