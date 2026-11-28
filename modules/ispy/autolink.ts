/**
 * Auto-link the iSpy registry to PubCommand: which brand an iSpy publisher is, and which
 * Publication Setup record an iSpy publication is. Pure; the caller loads both sides.
 * Signals, strongest first: an iSpy list's internal pub code equals a publication's code;
 * a list label mapped to that code in the brand's calendar; the same name (or one name
 * starting with the other, "Trade of the Day Wakeup Watchlist" → "Trade of the Day").
 */
import { canonListName } from "./list-name";

export type LinkBrand = { id: string; organizationId: string; name: string; orgName: string; publications: { id: string; code: string; name: string }[]; listLabels: { label: string; pubCode: string }[] };
export type LinkPublisher = { id: string; name: string; type: string; linkedBrandId: string | null; publications: { id: string; name: string; linkedCalendarPublicationId: string | null; lists: { name: string; codes: string[] }[] }[] };

export type LinkPlan = {
  publishers: { publisherId: string; brandId: string; organizationId: string; why: string }[];
  publications: { publicationId: string; calendarPublicationId: string; brandId: string; organizationId: string; why: string }[];
};

const same = (a: string, b: string) => {
  const x = canonListName(a);
  const y = canonListName(b);
  return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `));
};

export function planAutoLinks(brands: readonly LinkBrand[], publishers: readonly LinkPublisher[]): LinkPlan {
  const plan: LinkPlan = { publishers: [], publications: [] };
  for (const publisher of publishers) {
    if (publisher.type === "AFFILIATE") continue;
    // Which brand: by pub codes first, then by name (brand or organization).
    const scores = brands.map((brand) => {
      const codes = new Set(brand.publications.map((p) => p.code.toUpperCase()));
      const labelCodes = new Map(brand.listLabels.map((l) => [canonListName(l.label), l.pubCode.toUpperCase()]));
      let codeHits = 0;
      for (const pub of publisher.publications)
        for (const list of pub.lists) {
          if (list.codes.some((c) => codes.has(c.toUpperCase()))) codeHits += 1;
          const mapped = labelCodes.get(canonListName(list.name));
          if (mapped && codes.has(mapped)) codeHits += 1;
        }
      const nameHit = same(publisher.name, brand.name) || same(publisher.name, brand.orgName);
      const pubNameHits = publisher.publications.filter((p) => brand.publications.some((b) => same(p.name, b.name))).length;
      return { brand, score: codeHits * 3 + (nameHit ? 5 : 0) + pubNameHits * 2, codeHits, nameHit };
    });
    const best = scores.sort((a, b) => b.score - a.score)[0];
    const brand = publisher.linkedBrandId ? brands.find((b) => b.id === publisher.linkedBrandId) : best && best.score >= 4 ? best.brand : undefined;
    if (!brand) continue;
    if (!publisher.linkedBrandId) plan.publishers.push({ publisherId: publisher.id, brandId: brand.id, organizationId: brand.organizationId, why: best!.nameHit ? "name" : "pub codes" });
    for (const pub of publisher.publications) {
      if (pub.linkedCalendarPublicationId) continue;
      const byCode = brand.publications.find((cp) => pub.lists.some((l) => l.codes.some((c) => c.toUpperCase() === cp.code.toUpperCase())));
      const byLabel = brand.publications.find((cp) => pub.lists.some((l) => brand.listLabels.some((m) => canonListName(m.label) === canonListName(l.name) && m.pubCode.toUpperCase() === cp.code.toUpperCase())));
      const byName = brand.publications.find((cp) => same(pub.name, cp.name));
      const hit = byCode ?? byLabel ?? byName;
      if (hit && !plan.publications.some((p) => p.calendarPublicationId === hit.id)) {
        plan.publications.push({ publicationId: pub.id, calendarPublicationId: hit.id, brandId: brand.id, organizationId: brand.organizationId, why: byCode ? "pub code" : byLabel ? "calendar list label" : "name" });
      }
    }
  }
  return plan;
}
