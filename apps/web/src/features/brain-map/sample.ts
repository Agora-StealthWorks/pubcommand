import { buildBrainMap, type BrainMapData, type NoteRow, type PromoResult, type PromoRow, type RegistryBrand, type RegistryGuru, type RegistryPublication, type RegistryPublisher } from "./build";

/**
 * Made-up sample map for the local viewport check (/viewport/admin/brain-map, /viewport/org/brain-map). Names are
 * placeholders, not real records. Sized like a busy Brain so the check also shows the map stays fast.
 */
export function sampleBrainMap(scope: "master" | "org"): BrainMapData {
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const orgs = [
    { id: "org-a", name: "Example Publishing A" },
    { id: "org-b", name: "Example Health B" },
    { id: "org-c", name: "Example Research C" },
  ];
  const publishers: RegistryPublisher[] = [
    { id: "g1", name: "Example Group One", aliases: [], parentId: null, type: "GROUP", feed: "FINPUB", linkedOrganizationId: null },
    { id: "g2", name: "Example Group Two", aliases: [], parentId: null, type: "GROUP", feed: "FINPUB", linkedOrganizationId: null },
  ];
  const brands: RegistryBrand[] = [];
  const publications: RegistryPublication[] = [];
  const gurus: RegistryGuru[] = [];
  for (let i = 0; i < 26; i++) {
    const org = i === 0 ? "org-a" : i === 1 ? "org-c" : i === 20 ? "org-b" : null;
    const id = `pub${i}`;
    publishers.push({ id, name: `Sample Publisher ${i + 1}`, aliases: [], parentId: i < 10 ? "g1" : i < 16 ? "g2" : null, type: "COMPETITOR", feed: i >= 20 ? "HEALTH" : "FINPUB", linkedOrganizationId: org });
    const brandCount = i === 0 ? 3 : 1;
    for (let b = 0; b < brandCount; b++) {
      const bid = `${id}-b${b}`;
      brands.push({ id: bid, publisherId: id, name: `Sample Brand ${i + 1}.${b + 1}`, aliases: [], linkedBrandId: i === 0 && b === 0 ? "org-brand-a" : null });
      const count = i === 0 ? 7 : 2 + Math.floor(rnd() * 5);
      for (let p = 0; p < count; p++) {
        const pid = `${bid}-p${p}`;
        const code = `S${i}${b}${p}`.slice(0, 4).toUpperCase();
        publications.push({ id: pid, publisherId: id, brandId: bid, name: `Sample Letter ${i + 1}.${b + 1}.${p + 1}`, aliases: [], code, linkedOrganizationId: null });
        gurus.push({ id: `${pid}-guru`, name: `Guru ${i + 1}-${b + 1}-${p + 1}`, aliases: [], publisherId: id, publications: [{ publicationId: pid, role: "editor" }] });
        if (rnd() < 0.4) gurus.push({ id: `${pid}-con`, name: `Contributor ${i + 1}-${b + 1}-${p + 1}`, aliases: [], publisherId: id, publications: [{ publicationId: pid, role: "contributor" }] });
      }
    }
  }
  const results: PromoResult[] = ["winning", "average", "under", "under", "untested"];
  const promos: PromoRow[] = [];
  for (let i = 0; i < 1400; i++) {
    const pub = i < 60 ? pick(publications.filter((p) => p.publisherId === "pub0")) : pick(publications);
    const own = pub.publisherId === "pub0";
    const unmatched = i % 97 === 0;
    promos.push({
      id: `promo${i}`,
      title: `Sample promo ${i + 1}`,
      organizationId: own ? "org-a" : "org-c",
      publicationRefId: unmatched ? null : pub.id,
      publisherRefId: unmatched ? null : pub.publisherId,
      result: own ? pick(results) : "market",
      type: pick(["VSL", "Order form", "Webinar", "Sales letter"]),
      guruIds: [`${pub.id}-guru`],
      href: "#",
      sharedWithAll: !own,
    });
  }
  const notes: NoteRow[] = [];
  for (let i = 0; i < 4200; i++) {
    const about = rnd();
    const title = about < 0.35 ? `${pick(gurus).name} track record` : about < 0.55 ? `${pick(publications).name} renewal notes` : `Industry note ${i + 1}`;
    const niche = rnd() < 0.8 ? "finance" : rnd() < 0.5 ? "health" : "general";
    const push = rnd();
    notes.push({
      id: `note${i}`,
      title,
      folder: pick(["Market Intelligence", "Promos", "Editorial Guides", "Experts", null]),
      niche,
      brandId: rnd() < 0.1 ? "org-brand-a" : null,
      href: "#",
      access: push < 0.3 ? { all: niche === "general", orgIds: niche === "finance" ? ["org-a", "org-c"] : niche === "health" ? ["org-b"] : [] } : push < 0.4 ? { all: false, orgIds: ["org-a"] } : { all: false, orgIds: [] },
    });
  }
  const own = (p: RegistryPublisher) => p.linkedOrganizationId === "org-a" || p.type === "GROUP";
  const orgView = scope === "org";
  const keepPublishers = orgView ? publishers.filter((p) => own(p) || promos.some((x) => x.publisherRefId === p.id && x.sharedWithAll)) : publishers;
  const keep = new Set(keepPublishers.map((p) => p.id));
  return buildBrainMap({
    scope,
    publishers: keepPublishers,
    brands: brands.filter((b) => keep.has(b.publisherId)),
    publications: publications.filter((p) => keep.has(p.publisherId)),
    gurus,
    promos: orgView ? promos.filter((p) => p.organizationId === "org-a" || p.sharedWithAll).slice(0, 700) : promos,
    notes: orgView ? notes.filter((n) => n.access?.all || n.access?.orgIds.includes("org-a")).map(({ access: _a, ...n }) => n) : notes,
    orgs: orgView ? undefined : orgs,
    brandOrg: new Map([["org-brand-a", "org-a"]]),
    niches: orgView ? ["finance", "general"] : ["finance", "health", "general"],
    registryHrefs: !orgView,
    version: "sample",
  });
}
