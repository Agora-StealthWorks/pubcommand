/**
 * Rename captured promos that are still titled by their headline (Stephen, 2 Dec 2026: "use the creative code ...
 * Don't default to the headline"). A promo made from a VidRipper / Intel video capture (source `intel-video:<id>`) or
 * an Intel email (`intel-email:<id>`) whose title is the capture's headline (case-insensitive; for a video also its
 * page title, for an email also the old "Publisher: subject" form) is renamed to its creative code: the promo's first
 * creative promo code, else its `promo_code`, else the video's creative code. A promo with no creative code keeps its
 * title (counted as `noCode`). A title a person changed is never touched. Each rename is audited on the promo's
 * organization (`promo.updated`, target promo). Manual job `promo-model.retitle-captures`, dry run supported.
 */
import { NOT_DRAFT_PROMO, appendOrgAudit, platformTx } from "@pubcommand/db";
import { sameText } from "./capture-title";

export const RETITLE_CAPTURES_JOB = "promo-model.retitle-captures";

export type RetitleCandidate = {
  title: string;
  /** The capture's headline-like texts: the headline (video headline or email subject), the video's page title. */
  headlines: (string | null | undefined)[];
  /** Creative codes in order of preference (the first non-empty wins). */
  codes: (string | null | undefined)[];
};

/** True when the title is one of the headlines, or "<anything>: <headline>" (the old email and iSpy form). */
export function titleIsHeadline(title: string, headlines: (string | null | undefined)[]): boolean {
  return headlines.some((h) => {
    if (!h?.trim()) return false;
    if (sameText(title, h)) return true;
    const colon = title.indexOf(": ");
    return colon > 0 && sameText(title.slice(colon + 2), h);
  });
}

/** The new title for a captured promo, or null to leave it (not titled by its headline, or no creative code). */
export function retitleFor(c: RetitleCandidate): { title: string } | { skip: "not_headline" | "no_code" } {
  if (!titleIsHeadline(c.title, c.headlines)) return { skip: "not_headline" };
  const code = c.codes.map((x) => x?.trim() ?? "").find((x) => x.length > 0);
  if (!code) return { skip: "no_code" };
  return sameText(code, c.title) ? { skip: "not_headline" } : { title: code.slice(0, 200) };
}

export type RetitleResult = { checked: number; renamed: number; noCode: number; notHeadline: number; dryRun: boolean; examples: { promoId: string; from: string; to: string }[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rename every live captured promo titled by its headline to its creative code (platform read; audited per org). */
export async function retitleCaptures(input: { dryRun?: boolean; organizationId?: string } = {}): Promise<RetitleResult> {
  const dryRun = input.dryRun === true;
  const promos = await platformTx((tx) =>
    tx.promo.findMany({
      where: {
        ...NOT_DRAFT_PROMO,
        deletedAt: null,
        OR: [{ source: { startsWith: "intel-video:" } }, { source: { startsWith: "intel-email:" } }],
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      },
      select: { id: true, organizationId: true, title: true, source: true, promoCode: true, codes: { where: { kind: "creative" }, orderBy: { createdAt: "asc" }, select: { code: true } } },
    }),
  );
  const captureId = (source: string | null, prefix: string) => {
    const id = source?.startsWith(prefix) ? source.slice(prefix.length) : "";
    return UUID.test(id) ? id : null;
  };
  const videoIds = promos.map((p) => captureId(p.source, "intel-video:")).filter((id): id is string => id !== null);
  const emailIds = promos.map((p) => captureId(p.source, "intel-email:")).filter((id): id is string => id !== null);
  const [videos, emails] = await platformTx(async (tx) => [
    videoIds.length ? await tx.intelVideo.findMany({ where: { id: { in: videoIds } }, select: { id: true, headline: true, title: true, promoName: true, creativeCode: true } }) : [],
    emailIds.length ? await tx.intelEmail.findMany({ where: { id: { in: emailIds } }, select: { id: true, subject: true } }) : [],
  ] as const);
  const videoById = new Map(videos.map((v) => [v.id, v]));
  const emailById = new Map(emails.map((e) => [e.id, e]));

  const result: RetitleResult = { checked: 0, renamed: 0, noCode: 0, notHeadline: 0, dryRun, examples: [] };
  for (const p of promos) {
    const video = videoById.get(captureId(p.source, "intel-video:") ?? "");
    const email = emailById.get(captureId(p.source, "intel-email:") ?? "");
    if (!video && !email) continue;
    result.checked++;
    // A video's promo name was filled with its headline (or page title) at capture: such a name is a headline too.
    const headlines = video ? [video.headline, video.title, sameText(video.promoName, video.headline) || sameText(video.promoName, video.title) ? video.promoName : null] : [email!.subject];
    const decided = retitleFor({ title: p.title, headlines, codes: [p.codes[0]?.code, p.promoCode, video?.creativeCode] });
    if ("skip" in decided) {
      if (decided.skip === "no_code") result.noCode++;
      else result.notHeadline++;
      continue;
    }
    result.renamed++;
    if (result.examples.length < 20) result.examples.push({ promoId: p.id, from: p.title, to: decided.title });
    if (dryRun) continue;
    await platformTx((tx) => tx.promo.updateMany({ where: { id: p.id, title: p.title }, data: { title: decided.title } }));
    await appendOrgAudit(p.organizationId, {
      actorId: null,
      action: "promo.updated",
      targetType: "promo",
      targetId: p.id,
      metadata: { field: "title", from: p.title.slice(0, 200), to: decided.title, via: RETITLE_CAPTURES_JOB },
    });
  }
  return result;
}
