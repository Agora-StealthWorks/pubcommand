import { withNicheFrontmatter } from "../../../../../modules/knowledge/main-brain";
import { FEED_LABELS, FEEDS, LIST_CATEGORY_LABELS, inFeedWhere, publisherFeeds, type Feed, PUBLISHER_TYPE_LABELS, type ListCategory, type PublisherType } from "../../../../../modules/ispy/index";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import { ispyDb } from "./db";

/**
 * The Master Brain's map of the publishing world, one note per feed, built from the same data as
 * Admin → iSpy → Publications: Group → Publisher (organization) → Brand / franchise →
 * Publication (pub code) → Lists (editorial or dedicated). It is rewritten whenever that page
 * changes something and on every inbox poll, so it always matches the page. A staff edit in the
 * Master Brain is never overwritten.
 */
export async function buildRegistryMarkdown(feed: string): Promise<{ title: string; body: string }> {
  const data = await ispyDb(async (tx) => {
    const publishers = await tx.ispyPublisher.findMany({ where: { deletedAt: null, ...inFeedWhere(feed) }, orderBy: { name: "asc" }, select: { id: true, name: true, type: true, feed: true, feeds: true, parentId: true, linkedOrganizationId: true, domains: true } });
    const ids = publishers.map((p) => p.id);
    const [brands, publications, lists, orgs] = await Promise.all([
      tx.ispyBrand.findMany({ where: { deletedAt: null, publisherId: { in: ids } }, orderBy: { name: "asc" }, select: { id: true, publisherId: true, name: true, linkedBrandId: true } }),
      tx.ispyPublication.findMany({ where: { deletedAt: null, publisherId: { in: ids } }, orderBy: { name: "asc" }, select: { id: true, publisherId: true, brandId: true, name: true, aliases: true, linkedCalendarPublicationId: true } }),
      tx.ispyList.findMany({ where: { deletedAt: null, isIgnored: false, publisherId: { in: ids } }, orderBy: { name: "asc" }, select: { publicationId: true, publisherId: true, name: true, kind: true, category: true } }),
      tx.organization.findMany({ where: { id: { in: publishers.map((p) => p.linkedOrganizationId).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
    ]);
    const records = await tx.calendarPublication.findMany({ where: { id: { in: publications.map((p) => p.linkedCalendarPublicationId).filter((x): x is string => !!x) } }, select: { id: true, code: true, dedicatedCode: true } });
    return { publishers, brands, publications, lists, orgs, records };
  });
  const orgName = new Map(data.orgs.map((o) => [o.id, o.name]));
  const record = new Map(data.records.map((r) => [r.id, r]));
  const groups = data.publishers.filter((p) => p.type === "GROUP");
  const real = data.publishers.filter((p) => p.type !== "GROUP");
  const listLine = (l: (typeof data.lists)[number]) => `${l.name} (${l.kind === "DEDICATED" ? "dedicated" : "editorial"}, ${LIST_CATEGORY_LABELS[l.category as ListCategory] ?? l.category})`;
  const pubLine = (p: (typeof data.publications)[number], indent: string) => {
    const r = p.linkedCalendarPublicationId ? record.get(p.linkedCalendarPublicationId) : undefined;
    const code = r ? ` [${r.code}${r.dedicatedCode ? `, dedicated ${r.dedicatedCode}` : ""}]` : "";
    const lists = data.lists.filter((l) => l.publicationId === p.id);
    return [`${indent}- **${p.name}**${code}${p.aliases.length ? ` (also: ${p.aliases.join(", ")})` : ""}`, ...lists.map((l) => `${indent}  - ${listLine(l)}`)].join("\n");
  };
  const publisherBlock = (p: (typeof real)[number], indent: string) => {
    const brands = data.brands.filter((b) => b.publisherId === p.id);
    const pubs = data.publications.filter((x) => x.publisherId === p.id);
    const loose = data.lists.filter((l) => l.publisherId === p.id && !l.publicationId);
    const meta = [PUBLISHER_TYPE_LABELS[p.type as PublisherType] ?? p.type, p.linkedOrganizationId ? `PubCommand organization: ${orgName.get(p.linkedOrganizationId) ?? "linked"}` : null, p.domains.length ? `sends from ${p.domains.slice(0, 4).join(", ")}` : null].filter(Boolean).join(" · ");
    const out = [`${indent}- Publisher **${p.name}** (${meta})`];
    for (const b of brands) {
      out.push(`${indent}  - Brand **${b.name}**${b.linkedBrandId ? " (PubCommand brand)" : ""}`);
      for (const pub of pubs.filter((x) => x.brandId === b.id)) out.push(pubLine(pub, `${indent}    `));
    }
    const unbranded = pubs.filter((x) => !x.brandId || !brands.some((b) => b.id === x.brandId));
    if (unbranded.length) {
      if (brands.length) out.push(`${indent}  - (no brand)`);
      for (const pub of unbranded) out.push(pubLine(pub, `${indent}${brands.length ? "    " : "  "}`));
    }
    for (const l of loose) out.push(`${indent}  - list not under a publication: ${listLine(l)}`);
    return out.join("\n");
  };
  const sections: string[] = [];
  for (const g of groups) {
    const members = real.filter((p) => p.parentId === g.id);
    const niches = publisherFeeds(g);
    const also = niches.length > 1 ? `, niches: ${niches.map((f) => FEED_LABELS[f as Feed] ?? f).join(" and ")}` : "";
    sections.push(`## ${g.name} (publishing group${also})\n\n${members.length ? members.map((p) => publisherBlock(p, "")).join("\n") : "No publishers yet."}`);
  }
  const ungrouped = real.filter((p) => !p.parentId || !groups.some((g) => g.id === p.parentId));
  if (ungrouped.length) sections.push(`## Not in a publishing group\n\n${ungrouped.map((p) => publisherBlock(p, "")).join("\n")}`);
  const label = FEED_LABELS[feed as keyof typeof FEED_LABELS] ?? feed;
  const title = `iSpy: publishers, brands, publications and lists (${label})`;
  const body = [
    `# ${title}`,
    "",
    `The publishing world iSpy follows in the ${label} feed, exactly as in Admin → iSpy → Publications. Hierarchy: publishing group → publisher (an organization) → brand / franchise → publication (a newsletter or product, with its pub code in brackets) → lists (editorial: its own issues; dedicated: sponsored sends). Internal publishers are PubCommand organizations; competitors and affiliates are not.`,
    "",
    `Counts: ${real.length} publishers, ${data.brands.length} brands, ${data.publications.length} publications, ${data.lists.length} lists.`,
    "",
    ...sections.flatMap((x) => [x, ""]),
  ].join("\n");
  return { title, body };
}

/** Write each feed's note when it changed. Soft-fails. */
export async function syncRegistryNotes(): Promise<number> {
  let written = 0;
  for (const feed of FEEDS) {
    const { title, body } = await buildRegistryMarkdown(feed);
    const key = `ispy:registry:${feed}`;
    const full = withNicheFrontmatter(body, feed === "HEALTH" ? "health" : "finance");
    const folder = `iSpy/${feed === "HEALTH" ? "Health" : "FinPub"}`;
    const changed = await mainBrain(async (tx) => {
      const existing = await tx.mainBrainNote.findUnique({ where: { key }, select: { id: true, editedAt: true, deletedAt: true, body: true } });
      if (existing?.editedAt) return false;
      if (existing) {
        if (existing.body === full && !existing.deletedAt) return false;
        await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title, body: full, folder, deletedAt: null, learnedAt: new Date() } });
        return true;
      }
      await tx.mainBrainNote.create({ data: { key, title, slug: await uniqueMainSlug(tx, title), body: full, folder, origin: "LEARNED", niche: feed === "HEALTH" ? "health" : "finance", source: "ispy", originSourceRef: key, learnedAt: new Date() } });
      return true;
    });
    if (changed) written += 1;
  }
  return written;
}
