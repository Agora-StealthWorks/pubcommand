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
      // "Strategic Fortunes" ⊂ "Ian King's Strategic Fortunes": every meaningful word is there.
      // Automatic merges are strict: every word counts ("Oxford Income Pro" ≠ "Oxford Income Letter").
      const contains = !exact && !prefix && names.some((n) => containsAllWords(n, record.name));
      if (!codeHit && !exact && !prefix && !contains) return null;
      const ownsBrand = p.publisherBrandId ? p.publisherBrandId === record.brandId : codeHit || same(p.publisherName, brand.name) || same(p.publisherName, brand.orgName);
      if (!ownsBrand) return null;
      return { id: p.id, score: (codeHit ? 4 : 0) + (exact ? 3 : 0) + (prefix ? 2 : 0) + (contains ? 1 : 0), emails: p.emails };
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

/** Every word of the shorter name (two words at least) appears in the longer one. */
export function containsAllWords(a: string, b: string): boolean {
  const x = canonListName(a).split(" ").filter(Boolean);
  const y = canonListName(b).split(" ").filter(Boolean);
  const [small, big] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return small.length >= 2 && small.length < big.size && small.every((w) => big.has(w));
}

const NAME_NOISE = new Set(["the", "and", "of", "a", "an", "s", "daily", "weekly", "report", "letter", "newsletter", "alert", "alerts", "pro"]);

/**
 * How alike two publication names are, 0–1: the same name 1; one starting the other 0.85;
 * every meaningful word of the shorter inside the longer ("Strategic Fortunes" in "Ian King's
 * Strategic Fortunes") 0.75; otherwise the share of meaningful words they have in common.
 */
export function nameSimilarity(a: string, b: string): number {
  const x = canonListName(a);
  const y = canonListName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.startsWith(`${y} `) || y.startsWith(`${x} `)) return 0.85;
  const words = (s: string) => new Set(s.split(" ").filter((w) => w && !NAME_NOISE.has(w)));
  const wx = words(x);
  const wy = words(y);
  if (!wx.size || !wy.size) return 0;
  const [small, big] = wx.size <= wy.size ? [wx, wy] : [wy, wx];
  const shared = [...small].filter((w) => big.has(w)).length;
  if (shared === small.size) return 0.75;
  return shared / new Set([...wx, ...wy]).size;
}

/** Likely existing matches for a set-up publication, best first (for the console's review list). */
export function suggestMatches<T extends { id: string; name: string; aliases: string[]; codes: string[]; emails: number; sameFamily: boolean }>(record: { code: string; dedicatedCode?: string | null; name: string }, candidates: readonly T[], max = 3): (T & { score: number; why: string })[] {
  const codes = [record.code, record.dedicatedCode ?? ""].map((c) => c.trim().toUpperCase()).filter(Boolean);
  return candidates
    .map((c) => {
      const codeHit = c.codes.some((x) => codes.includes(x.trim().toUpperCase()));
      const sim = Math.max(...[c.name, ...c.aliases].map((n) => nameSimilarity(n, record.name)));
      const score = (codeHit ? 1 : 0) + sim + (c.sameFamily ? 0.15 : 0);
      return { ...c, score, why: codeHit ? "pub code" : sim === 1 ? "same name" : sim >= 0.85 ? "name starts the same" : sim >= 0.75 ? "name contains it" : "similar name" };
    })
    .filter((c) => c.score >= 0.5)
    .sort((a, b) => b.score - a.score || b.emails - a.emails)
    .slice(0, max);
}
