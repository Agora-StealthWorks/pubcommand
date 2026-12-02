import { after } from "next/server";
import { withNicheFrontmatter } from "../../../../../modules/knowledge/main-brain";
import { FEED_LABELS, PUBLISHER_TYPE_LABELS, type Feed, type PublisherType } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import { countsAsGuru, isContributorOnly } from "./guru-roles";
import { funnelLabel, setupStatusLabel } from "./records-core";
import { DEFAULT_PUBLICATION_TYPES, type PublicationType } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { clearRecordDirectoryCache, loadBrandProfile, loadGuruProfile, loadPublicationProfile, loadPublisherProfile, type BrandProfile, type GuruProfile, type PublicationProfile, type PublisherProfile } from "./records";

/**
 * One Master Brain note per registry record (publisher, brand, publication, guru), keyed by the record's id
 * (`registry:<type>:<id>`, also its originSourceRef), so the Brain, BrainChat and the AI agents read the same
 * record the console shows. The note holds identity, relations (with registry ids), the Publication Setup / wiki
 * details and counts of emails and promos. Never contact details (email addresses, sender addresses, social links)
 * or free-text staff notes, which may hold them.
 *
 * Rewritten after every create, edit, merge or link of the record or a relation (scheduleRecordNotes, called from
 * the registry save actions) and nightly by the `publications.brain-sync` job. Same rule as the per-feed registry
 * note (features/ispy/registry-note.ts): a note staff edited in the Master Brain (editedAt set) is never overwritten;
 * the sync reports it as skipped.
 */

export const RECORD_TYPES = ["publisher", "brand", "publication", "guru"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export const recordNoteKey = (type: RecordType, id: string) => `registry:${type}:${id}`;

/** skipped_edited: staff edited the note; skipped_deleted: staff deleted it (neither is ever rewritten). */
export type NoteSyncResult = "created" | "updated" | "unchanged" | "skipped_edited" | "skipped_deleted" | "removed" | "missing";

const feedNiche = (feed: string) => (feed === "HEALTH" ? "health" : "finance");
const feedName = (feed: string) => FEED_LABELS[feed as Feed] ?? feed;
const typeName = (type: string) => PUBLISHER_TYPE_LABELS[type as PublisherType] ?? type;
const idOf = (type: RecordType, id: string) => `\`${recordNoteKey(type, id)}\``;
const line = (label: string, value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : `- ${label}: ${value}`);
const clean = (rows: (string | null)[]) => rows.filter((r): r is string => r !== null);

type Note = { title: string; body: string; niche: string };

export function publisherNote(p: PublisherProfile, types: readonly PublicationType[] = DEFAULT_PUBLICATION_TYPES): Note {
  const title = `Publisher: ${p.publisher.name}`;
  const body = clean([
    `# ${title}`,
    "",
    `A publisher in the Publications registry (${idOf("publisher", p.publisher.id)}). This note is rebuilt from the registry: edit the record in console → Publications.`,
    "",
    "## Identity",
    line("Name", p.publisher.name),
    line("Type", typeName(p.publisher.type)),
    line("Feed", feedName(p.publisher.feed)),
    line("Sending domains", p.publisher.domains.join(", ")),
    line("Website", p.publisher.website),
    line("Publishing group", p.parent ? `${p.parent.name} (${idOf("publisher", p.parent.id)})` : null),
    line("PubCommand organization", p.organization ? `${p.organization.name} (brands: ${p.organization.brands.map((b) => b.name).join(", ") || "none"}; ${p.organization.setupRecords} Publication Setup records)` : "not linked"),
    "",
    "## Brands",
    ...(p.brands.length ? p.brands.map((b) => `- ${b.name} (${idOf("brand", b.id)}), ${b.publications} publications${b.linkedBrand ? `, PubCommand brand ${b.linkedBrand.name}` : ""}`) : ["- none"]),
    "",
    "## Publications",
    ...(p.publications.length ? p.publications.map((x) => `- ${x.name}${x.code ? ` [${x.code}]` : ""} (${idOf("publication", x.id)})${x.brand ? `, brand ${x.brand.name}` : ""}, ${funnelLabel(x.funnel, types)}, ${setupStatusLabel(x.setupStatus)}`) : ["- none"]),
    "",
    "## Gurus",
    ...(p.gurus.some(countsAsGuru) ? p.gurus.filter(countsAsGuru).map((g) => `- ${g.name} (${idOf("guru", g.id)})`) : ["- none"]),
    "",
    "## Activity",
    line("Emails captured by iSpy", p.emails.count),
    line("Promos linked", p.promos.count),
    line("Lists", p.lists),
    "",
  ]).join("\n");
  return { title, body, niche: feedNiche(p.publisher.feed) };
}

export function brandNote(b: BrandProfile, types: readonly PublicationType[] = DEFAULT_PUBLICATION_TYPES): Note {
  const title = `Brand: ${b.brand.name}`;
  const body = clean([
    `# ${title}`,
    "",
    `A brand (franchise) in the Publications registry (${idOf("brand", b.brand.id)}).`,
    "",
    "## Identity",
    line("Name", b.brand.name),
    line("Also called", b.brand.aliases.join(", ")),
    line("Publisher", `${b.publisher.name} (${idOf("publisher", b.publisher.id)})`),
    line("PubCommand brand", b.linkedBrand ? `${b.linkedBrand.name}${b.linkedBrand.organization ? ` of ${b.linkedBrand.organization.name}` : ""}` : "not linked"),
    "",
    "## Publications",
    ...(b.publications.length ? b.publications.map((x) => `- ${x.name}${x.code ? ` [${x.code}]` : ""} (${idOf("publication", x.id)}), ${funnelLabel(x.funnel, types)}`) : ["- none"]),
    "",
    "## Gurus",
    ...(b.gurus.some(countsAsGuru) ? b.gurus.filter(countsAsGuru).map((g) => `- ${g.name} (${idOf("guru", g.id)})`) : ["- none"]),
    "",
    "## Activity",
    line("Emails captured by iSpy", b.emails.count),
    line("Promos linked", b.promos.count),
    "",
  ]).join("\n");
  return { title, body, niche: feedNiche(b.publisher.feed) };
}

export function publicationNote(p: PublicationProfile, types: readonly PublicationType[] = DEFAULT_PUBLICATION_TYPES): Note {
  const title = `Publication: ${p.publication.name}${p.publication.code ? ` (${p.publication.code})` : ""}`;
  const s = p.setup;
  // Only editors count as gurus. Contributors (support staff used for email attribution) are left out of notes.
  const editors = p.gurus.filter((g) => g.role === "editor");
  const body = clean([
    `# ${title}`,
    "",
    `A publication in the Publications registry (${idOf("publication", p.publication.id)}).`,
    "",
    "## Identity",
    line("Name", p.publication.name),
    line("Pub code", p.publication.code),
    line("Also called", p.publication.aliases.join(", ")),
    line("Publication type", funnelLabel(p.publication.funnel, types)),
    line("Publisher", `${p.publisher.name} (${idOf("publisher", p.publisher.id)})`),
    line("Brand", p.brand ? `${p.brand.name} (${idOf("brand", p.brand.id)})` : null),
    line("PubCommand organization", p.organization?.name),
    "",
    "## Publication Setup (wiki)",
    ...(s
      ? clean([
          line("Status", setupStatusLabel(s.deleted ? "deleted" : s.status)),
          line("Tagline", s.tagline),
          line("Frequency", s.frequency),
          line("Description", s.description),
          line("Long description", s.longDescription),
          line("Positioning", s.positioning),
          line("Audience", s.audience),
          line("Website", s.websiteUrl),
          s.offers.length ? `- Offers: ${s.offers.map((o) => [o.label, o.price, o.term].filter(Boolean).join(" ")).join("; ")}` : null,
          s.editors.length ? `- Editors: ${s.editors.map((e) => `${e.name} (${e.role})`).join(", ")}` : null,
        ])
      : ["- Not in Publication Setup."]),
    "",
    "## Lists",
    ...(p.lists.length ? p.lists.map((l) => `- ${l.name} (${l.kind === "DEDICATED" ? "dedicated" : "editorial"})`) : ["- none"]),
    "",
    "## Editors",
    ...(editors.length ? editors.map((g) => `- ${g.name} (${idOf("guru", g.id)})`) : ["- none"]),
    "",
    "## Activity",
    line("Emails captured by iSpy", p.emails.count),
    line("Promos linked", p.promos.count),
    "",
  ]).join("\n");
  return { title, body, niche: feedNiche(p.publisher.feed) };
}

export function guruNote(g: GuruProfile): Note {
  const title = `Guru: ${g.guru.name}`;
  const ed = g.editors[0];
  const body = clean([
    `# ${title}`,
    "",
    `A guru (a publication's editor) in the Publications registry (${idOf("guru", g.guru.id)}).`,
    "",
    "## Identity",
    line("Name", g.guru.name),
    line("Also called", g.guru.aliases.join(", ")),
    line("Feed", feedName(g.guru.feed)),
    line("Main publisher", g.publisher ? `${g.publisher.name} (${idOf("publisher", g.publisher.id)})` : null),
    line("Other publishers", g.otherPublishers.map((p) => p.name).join(", ")),
    g.guru.isSecondaryVoice ? "- A secondary voice." : null,
    "",
    // The publications it edits; its contributor links (email attribution only) are left out.
    "## Publications it edits",
    ...(g.publications.some((p) => p.role === "editor") ? g.publications.filter((p) => p.role === "editor").map((p) => `- ${p.name}${p.code ? ` [${p.code}]` : ""} (${idOf("publication", p.id)})`) : ["- none"]),
    ...(ed
      ? ["", "## Bio (Publication Setup)", ...clean([line("Title", ed.title), line("Short bio", ed.shortBio), line("Long bio", ed.longBio), line("Specialties", ed.specialties.join(", ")), line("Organization", ed.organization.name)])]
      : []),
    "",
    "## Activity",
    line("Emails on their lists or naming them", `${g.emails.count}${g.emails.capped ? "+" : ""}`),
    line("Promos linked", g.promos.count),
    "",
  ]).join("\n");
  return { title, body, niche: feedNiche(g.guru.feed) };
}

/** The note a record should have now, or null when the record is gone (or is a contributor-only guru). */
export async function buildRecordNote(type: RecordType, id: string): Promise<Note | null> {
  if (type === "publisher") {
    const p = await loadPublisherProfile(id, COUNTS_ONLY);
    return p ? publisherNote(p, await loadPublicationTypes()) : null;
  }
  if (type === "brand") {
    const b = await loadBrandProfile(id, COUNTS_ONLY);
    return b ? brandNote(b, await loadPublicationTypes()) : null;
  }
  if (type === "publication") {
    const p = await loadPublicationProfile(id, COUNTS_ONLY);
    return p ? publicationNote(p, await loadPublicationTypes()) : null;
  }
  const g = await loadGuruProfile(id, COUNTS_ONLY);
  // Contributors (support staff in emails) and removed (ignored) gurus get no note; one that had a note loses it (and
  // gets it back as an editor, or when restored).
  return g && !g.contributorOnly && !g.guru.isIgnored ? guruNote(g) : null;
}

const emptyCounts = (): Record<NoteSyncResult, number> => ({ created: 0, updated: 0, unchanged: 0, skipped_edited: 0, skipped_deleted: 0, removed: 0, missing: 0 });

/** originMeta on a note this sync removed itself (its record is gone): only such a note may come back. */
const REMOVED_BY_SYNC = { removedBy: "publications.brain-sync" };
const removedBySync = (meta: unknown) => Boolean(meta && typeof meta === "object" && (meta as { removedBy?: unknown }).removedBy === REMOVED_BY_SYNC.removedBy);

/** Notes carry counts only: no recent emails or promos are read for them. */
const COUNTS_ONLY = { recent: 0 };

const FOLDER: Record<RecordType, string> = { publisher: "Publications/Publishers", brand: "Publications/Brands", publication: "Publications/Publications", guru: "Publications/Gurus" };

/**
 * Write one record's note (create, update, or remove when the record is gone). A note staff edited or deleted in the
 * Master Brain is left alone (skipped), like books and the registry map note; only a note this sync removed itself
 * (its record was gone) comes back when the record does.
 */
export async function syncRecordNote(type: RecordType, id: string): Promise<NoteSyncResult> {
  const note = await buildRecordNote(type, id);
  const key = recordNoteKey(type, id);
  return mainBrain(async (tx) => {
    const existing = await tx.mainBrainNote.findUnique({ where: { key }, select: { id: true, editedAt: true, deletedAt: true, body: true, title: true, originMeta: true } });
    if (existing?.editedAt) return "skipped_edited";
    if (existing?.deletedAt && !removedBySync(existing.originMeta)) return "skipped_deleted";
    if (!note) {
      if (!existing || existing.deletedAt) return "missing";
      await tx.mainBrainNote.update({ where: { id: existing.id }, data: { deletedAt: new Date(), originMeta: REMOVED_BY_SYNC } });
      return "removed";
    }
    const full = withNicheFrontmatter(note.body, note.niche as "finance" | "health");
    if (existing) {
      if (existing.body === full && existing.title === note.title && !existing.deletedAt) return "unchanged";
      await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: note.title, body: full, folder: FOLDER[type], niche: note.niche, deletedAt: null, originMeta: {}, learnedAt: new Date() } });
      return "updated";
    }
    await tx.mainBrainNote.create({
      data: { key, title: note.title, slug: await uniqueMainSlug(tx, note.title), body: full, folder: FOLDER[type], origin: "LEARNED", niche: note.niche, source: "publications", originSourceRef: key, learnedAt: new Date() },
    });
    return "created";
  });
}

/**
 * The record and its direct parents (a publication's publisher and brand, a brand's publisher, a guru's main
 * publisher, a publisher's group): the notes a save must refresh right away. Wider fan-out (every publication of a
 * renamed publisher…) is left to the nightly job.
 */
export async function parentRecords(type: RecordType, id: string): Promise<{ type: RecordType; id: string }[]> {
  const out: { type: RecordType; id: string }[] = [{ type, id }];
  const add = (t: RecordType, x: string | null | undefined) => {
    if (x && !out.some((o) => o.type === t && o.id === x)) out.push({ type: t, id: x });
  };
  await ispyDb(async (tx) => {
    if (type === "publication") {
      const p = await tx.ispyPublication.findUnique({ where: { id }, select: { publisherId: true, brandId: true } });
      add("publisher", p?.publisherId);
      add("brand", p?.brandId);
    } else if (type === "brand") {
      add("publisher", (await tx.ispyBrand.findUnique({ where: { id }, select: { publisherId: true } }))?.publisherId);
    } else if (type === "guru") {
      add("publisher", (await tx.ispyGuru.findUnique({ where: { id }, select: { publisherId: true } }))?.publisherId);
    } else {
      add("publisher", (await tx.ispyPublisher.findUnique({ where: { id }, select: { parentId: true } }))?.parentId);
    }
  });
  return out;
}

/** Rewrite the notes of a record and its direct parents. Soft-fails per note. */
export async function syncRelatedNotes(type: RecordType, id: string): Promise<Record<NoteSyncResult, number>> {
  const counts: Record<NoteSyncResult, number> = emptyCounts();
  for (const r of await parentRecords(type, id)) {
    const result = await syncRecordNote(r.type, r.id).catch((error: unknown) => {
      console.error("[publications] record note failed", r.type, r.id, error);
      return null;
    });
    if (result) counts[result] += 1;
  }
  return counts;
}

/** Audit target types of the registry tables → record types. */
const TARGET_TYPES: Record<string, RecordType> = { ispy_publisher: "publisher", ispy_brand: "brand", ispy_publication: "publication", ispy_guru: "guru" };

/**
 * After the response: rewrite the notes of the record an audited registry change touched, and its direct parents.
 * The registry save actions call this from their audit helper with the audit's targetType / targetId; other target
 * types (lists, inboxes…) are ignored, except a list, which refreshes its publication.
 */
export function scheduleRecordNotes(targetType: string, targetId: string | null | undefined): void {
  // Any audited registry write: the directories' cached counts are dropped too.
  if (targetType.startsWith("ispy_")) clearRecordDirectoryCache();
  if (!targetId) return;
  const run = async () => {
    let type = TARGET_TYPES[targetType];
    let id = targetId;
    if (!type && targetType === "ispy_list") {
      const list = await ispyDb((tx) => tx.ispyList.findUnique({ where: { id: targetId }, select: { publicationId: true } }));
      if (!list?.publicationId) return;
      type = "publication";
      id = list.publicationId;
    }
    if (type) await syncRelatedNotes(type, id);
  };
  try {
    after(() => run().catch((error: unknown) => console.error("[publications] record notes failed", targetType, targetId, error)));
  } catch {
    // Outside a request (jobs, tests): run now.
    void run().catch(() => undefined);
  }
}

/** Nightly catch-up: every live record's note is rewritten when it changed; notes of removed records are removed. */
export async function syncAllRecordNotes(): Promise<Record<NoteSyncResult, number>> {
  const counts: Record<NoteSyncResult, number> = emptyCounts();
  const records = await ispyDb(async (tx) => {
    const [publishers, brands, publications, gurus] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true } }),
      tx.ispyBrand.findMany({ where: { deletedAt: null, publisher: { deletedAt: null } }, select: { id: true } }),
      tx.ispyPublication.findMany({ where: { deletedAt: null, publisher: { deletedAt: null } }, select: { id: true } }),
      tx.ispyGuru.findMany({ where: { isIgnored: false }, select: { id: true, publications: { where: { publication: { deletedAt: null } }, select: { role: true } } } }),
    ]);
    return [
      ...publishers.map((r) => ({ type: "publisher" as const, id: r.id })),
      ...brands.map((r) => ({ type: "brand" as const, id: r.id })),
      ...publications.map((r) => ({ type: "publication" as const, id: r.id })),
      // Contributor-only gurus have no note (a note they had is removed below, as an orphan).
      ...gurus.filter((r) => !isContributorOnly(r.publications.map((p) => p.role))).map((r) => ({ type: "guru" as const, id: r.id })),
    ];
  });
  const live = new Set(records.map((r) => recordNoteKey(r.type, r.id)));
  // Notes whose record is gone (deleted or merged away).
  const orphans = await mainBrain((tx) => tx.mainBrainNote.findMany({ where: { key: { startsWith: "registry:" }, deletedAt: null }, select: { key: true } }));
  for (const o of orphans) {
    if (live.has(o.key)) continue;
    const [, type, id] = o.key.split(":");
    if ((RECORD_TYPES as readonly string[]).includes(type ?? "") && id) records.push({ type: type as RecordType, id } as (typeof records)[number]);
  }
  for (const r of records) {
    const result = await syncRecordNote(r.type, r.id).catch((error: unknown) => {
      console.error("[publications] record note failed", r.type, r.id, error);
      return null;
    });
    if (result) counts[result] += 1;
  }
  return counts;
}

/** The note id of a record (for the profile's "Brain note" link), or null when it has none yet. */
export async function recordNoteId(type: RecordType, id: string): Promise<string | null> {
  const note = await mainBrain((tx) => tx.mainBrainNote.findUnique({ where: { key: recordNoteKey(type, id) }, select: { id: true, deletedAt: true } }));
  return note && !note.deletedAt ? note.id : null;
}
