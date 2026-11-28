/**
 * Auto-link the iSpy registry to PubCommand: which brand an iSpy publisher is, and which
 * Publication Setup record an iSpy publication is. Pure; the caller loads both sides.
 * Signals, strongest first: an iSpy list's internal pub code equals a publication's code;
 * a list label mapped to that code in the brand's calendar; the same name (or one name
 * starting with the other, "Trade of the Day Wakeup Watchlist" → "Trade of the Day").
 */
import { canonListName } from "./list-name";

export type LinkBrand = { id: string; organizationId: string; name: string; orgName: string; publications: { id: string; code: string; name: string; dedicatedCode?: string | null }[]; listLabels: { label: string; pubCode: string }[] };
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
      const codes = new Set(brand.publications.flatMap((p) => [p.code, p.dedicatedCode ?? ""]).filter(Boolean).map((c) => c.toUpperCase()));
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
      const recordCodes = (cp: { code: string; dedicatedCode?: string | null }) => [cp.code, cp.dedicatedCode ?? ""].filter(Boolean).map((c) => c.toUpperCase());
      const byCode = brand.publications.find((cp) => pub.lists.some((l) => l.codes.some((c) => recordCodes(cp).includes(c.toUpperCase()))));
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

/**
 * Publication Setup → an existing iSpy publication, so setting up an organization never
 * creates a second copy of a publication iSpy already knows (with its mail and inboxes).
 * A candidate must match the record by pub code or name (exact name beats "starts with"),
 * and belong to that brand: its publisher is linked to the brand, or (unlinked) has the
 * brand's or organization's name, or a list carries the record's pub code. Among matches,
 * the strongest signal wins, then the one with the most mail.
 */
export type ExistingPublication = { id: string; name: string; aliases: string[]; codes: string[]; publisherName: string; publisherBrandId: string | null; emails: number };

export function findExistingPublication(record: { code: string; dedicatedCode?: string | null; name: string; brandId: string }, brand: { name: string; orgName: string }, candidates: readonly ExistingPublication[]): string | null {
  // The record's pub code and its dedicated list code both identify its lists.
  const codes = [record.code, record.dedicatedCode ?? ""].map((c) => c.trim().toUpperCase()).filter(Boolean);
  const want = canonListName(record.name);
  const scored = candidates
    .map((p) => {
      const codeHit = p.codes.some((c) => codes.includes(c.trim().toUpperCase()));
      const names = [p.name, ...p.aliases];
      const exact = !!want && names.some((n) => canonListName(n) === want);
      const prefix = !exact && names.some((n) => same(n, record.name));
      if (!codeHit && !exact && !prefix) return null;
      const ownsBrand = p.publisherBrandId ? p.publisherBrandId === record.brandId : codeHit || same(p.publisherName, brand.name) || same(p.publisherName, brand.orgName);
      if (!ownsBrand) return null;
      return { id: p.id, score: (codeHit ? 4 : 0) + (exact ? 2 : 0) + (prefix ? 1 : 0), emails: p.emails };
    })
    .filter((x): x is { id: string; score: number; emails: number } => !!x)
    .sort((a, b) => b.score - a.score || b.emails - a.emails);
  return scored[0]?.id ?? null;
}

/** Which of several duplicate records keeps living: the one with the mail history, then an imported one, then the oldest. */
export function pickSurvivor<T extends { id: string; emails: number; imported: boolean; createdAt: Date }>(rows: readonly T[]): T | null {
  return [...rows].sort((a, b) => b.emails - a.emails || Number(b.imported) - Number(a.imported) || a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null;
}

export { same as sameRegistryName };
