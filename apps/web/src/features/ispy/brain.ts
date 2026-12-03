import { aiConfigured, runStructured } from "@pubcommand/ai";
import type { Prisma } from "@pubcommand/db";
import {
  COPY_EXTRACTION_SCHEMA,
  COPY_EXTRACTION_SYSTEM,
  copyExtractionPrompt,
  copyNote,
  liftType,
  normalizeCopyExtraction,
  typeFromHint,
  correctionsPromptBlock,
  habitType,
  pickPromptCorrections,
  canonListName,
  type CopyExtraction,
  type Owner,
} from "../../../../../modules/ispy/index";
import { withNicheFrontmatter } from "../../../../../modules/knowledge/main-brain";
import { ensureConsoleOrganization } from "@/lib/console-workspace";
import { logAiUsage } from "../ai/usage";
import { teachBrain } from "../brain/teach";
import { mainBrain } from "../main-brain/db";
import { uniqueMainSlug } from "../main-brain/learn";
import { ispyDb, type IspyTx } from "./db";
import { loadCorrections } from "./corrections";

export function asCopyExtraction(value: unknown): CopyExtraction | null {
  return value && typeof value === "object" ? normalizeCopyExtraction(value) : null;
}

/** The one small AI call for a new copy. Re-sends never call this. */
export async function extractCopy(copyId: string): Promise<"DONE" | "NONE" | "FAILED"> {
  const copy = await ispyDb((tx) =>
    tx.ispyCopy.findUnique({
      where: { id: copyId },
      select: { id: true, feed: true, extractionStatus: true, emails: { take: 1, orderBy: { receivedAt: "asc" }, select: { fromName: true, fromAddress: true, subject: true, textBody: true, promo: { select: { headline: true } } } } },
    }),
  );
  const first = copy?.emails[0];
  if (!copy || !first) return "NONE";
  if (!aiConfigured()) {
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id: copyId }, data: { extractionStatus: "NONE", extractionError: "The AI key is not set. Add OPENROUTER_API_KEY." } }));
    return "NONE";
  }
  await ispyDb((tx) => tx.ispyCopy.update({ where: { id: copyId }, data: { extractionStatus: "RUNNING" } }));
  // Staff type fixes teach the call: the sender's own first, then the feed's newest.
  const fixes = pickPromptCorrections(await loadCorrections(copy.feed).catch(() => []), first.fromAddress);
  const answer = await runStructured<unknown>({
    feature: "ispy.brain",
    system: COPY_EXTRACTION_SYSTEM + correctionsPromptBlock(fixes),
    input: [{ type: "text", text: copyExtractionPrompt({ feed: copy.feed, fromName: first.fromName, fromAddress: first.fromAddress, subject: first.subject, text: first.textBody, landingHeadline: first.promo?.headline ?? null }) }],
    schema: COPY_EXTRACTION_SCHEMA as unknown as Record<string, unknown>,
    effort: "low",
    maxTokens: 2500,
  });
  if ("usage" in answer && answer.usage) {
    const orgId = await ensureConsoleOrganization().catch(() => null);
    if (orgId) await logAiUsage({ organizationId: orgId, moduleId: "intel", feature: "ispy.extract", actorId: null, usage: answer.usage }).catch(() => undefined);
  }
  if (answer.status !== "ok") {
    await ispyDb((tx) => tx.ispyCopy.update({ where: { id: copyId }, data: { extractionStatus: answer.status === "unavailable" ? "NONE" : "FAILED", extractionError: answer.reason.slice(0, 500) } }));
    return answer.status === "unavailable" ? "NONE" : "FAILED";
  }
  const extraction = normalizeCopyExtraction(answer.data);
  await ispyDb((tx) =>
    tx.ispyCopy.update({
      where: { id: copyId },
      data: { extraction: extraction as unknown as Prisma.InputJsonValue, extractionStatus: "DONE", extractionError: null, title: (extraction.headline ?? undefined)?.slice(0, 300) },
    }),
  );
  return "DONE";
}

async function ownerOf(tx: IspyTx, publisherId: string | null, publicationId: string | null): Promise<Owner> {
  if (!publisherId) return { publisherId: null, publicationId, groupId: null };
  const p = await tx.ispyPublisher.findUnique({ where: { id: publisherId }, select: { parentId: true } });
  return { publisherId, publicationId, groupId: p?.parentId ?? null };
}

/**
 * Decide a copy's type: the landing page's owner first (promo / internal lift / external
 * lift), else the AI hint with the promoted brand matched against the registry. A staff
 * override sticks. The type is copied onto every send of the copy.
 */
export async function decideCopyType(copyId: string): Promise<void> {
  await ispyDb(async (tx) => {
    const copy = await tx.ispyCopy.findUnique({
      where: { id: copyId },
      select: { feed: true, typeOverridden: true, emailType: true, extraction: true, promoId: true, emails: { take: 1, orderBy: { receivedAt: "asc" }, select: { publisherId: true, publicationId: true, fromAddress: true, listId: true } } },
    });
    if (!copy) return;
    let type = copy.emailType;
    if (!copy.typeOverridden) {
      const first = copy.emails[0];
      const sender = await ownerOf(tx, first?.publisherId ?? null, first?.publicationId ?? null);
      const extraction = asCopyExtraction(copy.extraction);
      let decided: string | null = null;
      if (copy.promoId && extraction?.typeHint !== "editorial" && extraction?.typeHint !== "welcome") {
        const promo = await tx.ispyPromo.findUnique({ where: { id: copy.promoId }, select: { advertiser: { select: { publisherId: true, isPlatform: true } } } });
        if (promo?.advertiser.publisherId && !promo.advertiser.isPlatform) decided = liftType(sender, await ownerOf(tx, promo.advertiser.publisherId, null));
      }
      if (!decided && extraction) {
        let isSender: boolean | null = null;
        let sameGroup: boolean | null = null;
        if (extraction.promotedBrand) {
          const want = canonListName(extraction.promotedBrand);
          const pubs = await tx.ispyPublisher.findMany({ where: { deletedAt: null }, select: { id: true, name: true, parentId: true, publications: { select: { name: true } } } });
          const hit = pubs.find((p) => canonListName(p.name) === want || p.publications.some((x) => canonListName(x.name) === want));
          if (hit) {
            isSender = hit.id === sender.publisherId;
            sameGroup = !!sender.publisherId && (hit.parentId ?? hit.id) === (sender.groupId ?? sender.publisherId);
          }
        }
        decided = typeFromHint(extraction.typeHint, { promotedBrandIsSender: isSender, promotedBrandIsSameGroup: sameGroup });
      }
      type = decided ?? (copy.promoId ? "PROMO" : "OTHER");
      // A habit learned from staff fixes for this sender or list wins over the automatic answer.
      const habit = first ? habitType(await loadCorrections(copy.feed, tx), { fromAddress: first.fromAddress, listId: first.listId }, type) : null;
      if (habit) type = habit;
      await tx.ispyCopy.update({ where: { id: copyId }, data: { emailType: type, typeLearned: !!habit } });
    }
    const extraction = asCopyExtraction(copy.extraction);
    await tx.ispyEmail.updateMany({ where: { copyId }, data: { emailType: type, ...(extraction ? { topics: extraction.topics, gurus: extraction.gurus } : {}) } });
  });
}

type NoteContext = {
  note: { title: string; body: string };
  /** The same note for brand Brains: Agora's revenue left out. */
  brandNote: { title: string; body: string };
  feed: string;
  folderKind: string;
  publisherName: string;
  linked: { organizationId: string; brandId: string | null; publication: string }[];
};

async function noteContext(copyId: string): Promise<NoteContext | null> {
  return ispyDb(async (tx) => {
    const copy = await tx.ispyCopy.findUnique({
      where: { id: copyId },
      select: {
        title: true,
        feed: true,
        emailType: true,
        extraction: true,
        normalized: true,
        promoId: true,
        emails: {
          orderBy: { receivedAt: "asc" },
          take: 200,
          select: { receivedAt: true, subject: true, sendKind: true, textBody: true, publisherId: true, publicationId: true, list: { select: { name: true } } },
        },
      },
    });
    if (!copy || !copy.emails.length) return null;
    const first = copy.emails[0]!;
    const publisherIds = [...new Set(copy.emails.map((e) => e.publisherId).filter((x): x is string => !!x))];
    const publicationIds = [...new Set(copy.emails.map((e) => e.publicationId).filter((x): x is string => !!x))];
    const [publishers, publications, promo] = await Promise.all([
      tx.ispyPublisher.findMany({ where: { id: { in: publisherIds } }, select: { id: true, name: true, type: true, linkedOrganizationId: true, linkedBrandId: true } }),
      tx.ispyPublication.findMany({ where: { id: { in: publicationIds } }, select: { id: true, name: true, linkedOrganizationId: true, linkedBrandId: true, publisherId: true, brand: { select: { name: true, linkedBrandId: true } } } }),
      copy.promoId ? tx.ispyPromo.findUnique({ where: { id: copy.promoId }, select: { advertiserLabel: true, advertiser: { select: { label: true } } } }) : null,
    ]);
    const firstPublisher = publishers.find((p) => p.id === first.publisherId);
    // Agora's results for the sends this copy matched (Reporting → Mailings), once final: a week after the mail date.
    const cutoff = new Date(Date.now() - 7 * 86_400_000);
    const matched = await tx.mailingIspyMatch.findMany({
      where: { status: { in: ["auto", "confirmed"] }, email: { copyId }, send: { mailDate: { lte: cutoff } } },
      select: { send: { select: { id: true, mailDate: true, listCode: true, mailed: true, opens: true, clicks: true, revenueCents: true, list: { select: { name: true } } } } },
    });
    const results = [...new Map(matched.map((m) => [m.send.id, m.send])).values()].map((s) => ({
      date: s.mailDate.toISOString().slice(0, 10),
      list: s.list?.name ?? s.listCode,
      mailed: s.mailed,
      opens: s.opens,
      clicks: s.clicks,
      revenueCents: Number(s.revenueCents),
    }));
    const linked: NoteContext["linked"] = [];
    // Group → Publisher (organization) → Brand → Publication: the copy teaches the PubCommand brand
    // of its publication's brand (or the publication's own link), in that brand's organization.
    const brandIds = [...new Set(publications.map((p) => p.brand?.linkedBrandId ?? p.linkedBrandId).filter((x): x is string => !!x))];
    const brandOrg = new Map((brandIds.length ? await tx.brand.findMany({ where: { id: { in: brandIds } }, select: { id: true, organizationId: true } }) : []).map((b) => [b.id, b.organizationId]));
    for (const pub of publications) {
      const publisher = publishers.find((p) => p.id === pub.publisherId);
      const brandId = pub.brand?.linkedBrandId ?? pub.linkedBrandId ?? publisher?.linkedBrandId ?? null;
      const orgId = (brandId ? brandOrg.get(brandId) : null) ?? pub.linkedOrganizationId ?? publisher?.linkedOrganizationId ?? null;
      if (orgId && !linked.some((l) => l.organizationId === orgId && l.brandId === brandId)) linked.push({ organizationId: orgId, brandId, publication: pub.name });
    }
    for (const p of publishers) if (p.linkedOrganizationId && !linked.some((l) => l.organizationId === p.linkedOrganizationId)) linked.push({ organizationId: p.linkedOrganizationId, brandId: p.linkedBrandId, publication: p.name });
    const noteInput = {
      title: copy.title,
      feed: copy.feed,
      emailType: copy.emailType,
      publisher: firstPublisher?.name ?? null,
      advertiser: promo?.advertiserLabel ?? promo?.advertiser.label ?? null,
      extraction: asCopyExtraction(copy.extraction),
      sends: copy.emails.map((e) => ({ date: e.receivedAt, list: e.list?.name ?? null, kind: e.sendKind, subject: e.subject })),
      text: first.textBody,
      results,
    };
    const note = copyNote(noteInput);
    // Brand Brains are read by everyone in the organization: their copy of the note leaves Agora's revenue out.
    const brandNote = results.length ? copyNote({ ...noteInput, results: results.map((r) => ({ ...r, revenueCents: null })) }) : note;
    const kind = first.sendKind === "AFFILIATE" ? "Affiliate" : firstPublisher?.type === "INTERNAL" || linked.length ? "Internal" : "External";
    const firstPublication = publications.find((p) => p.id === first.publicationId);
    const clean = (v: string) => v.replace(/[/\\]/g, "-");
    const path = [firstPublisher?.name ?? "Unknown", firstPublication?.brand?.name, firstPublication?.name].filter((x): x is string => !!x).map(clean).join("/");
    return { note, brandNote, feed: copy.feed, folderKind: kind, publisherName: path, linked };
  });
}

/**
 * Write (or refresh) the copy's markdown note. A copy from a publication linked to an
 * organization teaches that brand's Brain (which learns up into the Master Brain with
 * provenance); every other copy goes straight into the Master Brain under iSpy/.
 * No AI here: it reuses the copy's one extraction.
 */
export async function syncCopyNote(copyId: string): Promise<void> {
  const ctx = await noteContext(copyId);
  if (!ctx) return;
  const niche = ctx.feed === "HEALTH" ? "health" : "finance";
  const brandTargets = ctx.linked.filter((l) => l.brandId);
  // After a move or merge, a brand the copy no longer belongs to loses its note, and a note
  // already in the right organization moves to the right brand (teachBrain matches by sourceRef).
  await ispyDb(async (tx) => {
    const ref = `ispy-copy:${copyId}`;
    for (const t of brandTargets) await tx.knowledgePage.updateMany({ where: { organizationId: t.organizationId, sourceRef: ref, NOT: { brandId: t.brandId } }, data: { brandId: t.brandId } });
    await tx.knowledgePage.updateMany({ where: { sourceRef: ref, deletedAt: null, organizationId: { notIn: brandTargets.map((t) => t.organizationId) } }, data: { deletedAt: new Date() } });
  }).catch((error: unknown) => console.error("[ispy] brand note cleanup failed", copyId, error));
  if (brandTargets.length) {
    // Taught to the brand now (and learned up from there): retire an earlier direct Master Brain copy.
    await mainBrain((tx) => tx.mainBrainNote.updateMany({ where: { key: `ispy:copy:${copyId}`, editedAt: null, deletedAt: null }, data: { deletedAt: new Date() } })).catch(() => undefined);
    for (const target of brandTargets) {
      await teachBrain({
        organizationId: target.organizationId,
        brandId: target.brandId,
        sourceRef: `ispy-copy:${copyId}`,
        title: ctx.brandNote.title,
        body: ctx.brandNote.body,
        folder: `Our publications/${target.publication.replace(/[/\\]/g, "-")}`,
        source: "ispy",
        actorId: null,
        niche,
      });
    }
  } else {
    const key = `ispy:copy:${copyId}`;
    const folder = `iSpy/${ctx.feed === "HEALTH" ? "Health" : "FinPub"}/${ctx.folderKind}/${ctx.publisherName}`;
    const body = withNicheFrontmatter(ctx.note.body, niche);
    await mainBrain(async (tx) => {
      const existing = await tx.mainBrainNote.findUnique({ where: { key }, select: { id: true, editedAt: true, deletedAt: true, body: true } });
      if (existing?.deletedAt || existing?.editedAt) return;
      if (existing) {
        if (existing.body !== body) await tx.mainBrainNote.update({ where: { id: existing.id }, data: { title: ctx.note.title, body, folder, niche, learnedAt: new Date() } });
        return;
      }
      await tx.mainBrainNote.create({ data: { key, title: ctx.note.title, slug: await uniqueMainSlug(tx, ctx.note.title), body, folder, origin: "LEARNED", niche, source: "ispy", originSourceRef: key, learnedAt: new Date() } });
    }).catch((error: unknown) => console.error("[ispy] master note failed", copyId, error));
  }
  await ispyDb((tx) => tx.ispyCopy.update({ where: { id: copyId }, data: { brainSyncedAt: new Date() } }));
}

/**
 * After ingest: for each touched copy, extract it once (new copies only), decide its type,
 * then refresh its note. Called by the poll/sync jobs and the inbound webhook.
 */
export async function processCopies(copyIds: readonly string[], options: { extract?: boolean } = {}): Promise<{ extracted: number }> {
  let extracted = 0;
  for (const id of new Set(copyIds)) {
    const status = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id }, select: { extractionStatus: true } }));
    if (options.extract !== false && status?.extractionStatus === "QUEUED") {
      if ((await extractCopy(id)) === "DONE") extracted += 1;
    }
    await decideCopyType(id).catch((error: unknown) => console.error("[ispy] type failed", id, error));
    await syncCopyNote(id).catch((error: unknown) => console.error("[ispy] note failed", id, error));
  }
  return { extracted };
}

/** Catch-up: copies whose sends changed since their note was written. */
export async function staleCopyIds(limit = 200): Promise<string[]> {
  const rows = await ispyDb((tx) =>
    tx.$queryRaw<{ id: string }[]>`SELECT id FROM ispy_copies WHERE merged_into_id IS NULL AND (brain_synced_at IS NULL OR brain_synced_at < updated_at - interval '10 seconds') ORDER BY updated_at ASC LIMIT ${limit}`,
  );
  return rows.map((r) => r.id);
}


const DEEP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["complianceRisk", "complianceNotes", "leadType", "hook", "bigIdea", "proof", "urgency", "offerStructure", "whatWorks", "notableFor"],
  properties: {
    complianceRisk: { type: "string", enum: ["HIGH", "MEDIUM", "LOW", "NONE"] },
    complianceNotes: { type: "array", items: { type: "string" } },
    leadType: { type: "string" },
    hook: { type: "string" },
    bigIdea: { type: "string" },
    proof: { type: "array", items: { type: "string" } },
    urgency: { type: "array", items: { type: "string" } },
    offerStructure: { type: "string" },
    whatWorks: { type: "array", items: { type: "string" } },
    notableFor: { type: "string", enum: ["COPY", "EDITORIAL", "COMPLIANCE", "PRODUCT", "ALL"] },
  },
} as const;

const DEEP_SYSTEM = `You are a senior direct-response copy chief reviewing one publisher email for editors and copywriters. Record only what the email says; describe claims, never repeat them as true; never invent numbers, prices or names. complianceRisk rates implied guarantees of returns or health outcomes, missing disclaimers and urgency that misleads.`;

/** iSpy's second pass, now only on request ("Deep analyze"): one bigger AI call per copy. */
export async function deepAnalyzeCopy(copyId: string): Promise<{ ok: true } | { error: string }> {
  if (!aiConfigured()) return { error: "The AI key is not set. Add OPENROUTER_API_KEY." };
  const copy = await ispyDb((tx) => tx.ispyCopy.findUnique({ where: { id: copyId }, select: { feed: true, emails: { take: 1, orderBy: { receivedAt: "asc" }, select: { subject: true, fromName: true, fromAddress: true, textBody: true } } } }));
  const first = copy?.emails[0];
  if (!copy || !first) return { error: "That copy no longer exists." };
  const answer = await runStructured<Record<string, unknown>>({
    feature: "ispy.deep-analyze",
    system: DEEP_SYSTEM,
    input: [{ type: "text", text: copyExtractionPrompt({ feed: copy.feed, fromName: first.fromName, fromAddress: first.fromAddress, subject: first.subject, text: first.textBody }) }],
    schema: DEEP_SCHEMA as unknown as Record<string, unknown>,
    effort: "medium",
    maxTokens: 4000,
  });
  if ("usage" in answer && answer.usage) {
    const orgId = await ensureConsoleOrganization().catch(() => null);
    if (orgId) await logAiUsage({ organizationId: orgId, moduleId: "intel", feature: "ispy.deep-analyze", actorId: null, usage: answer.usage }).catch(() => undefined);
  }
  if (answer.status !== "ok") return { error: answer.reason };
  await ispyDb((tx) => tx.ispyCopy.update({ where: { id: copyId }, data: { deepAnalysis: { ...answer.data, analyzedAt: new Date().toISOString() } as Prisma.InputJsonValue } }));
  return { ok: true };
}

/**
 * Once after the 2026-11-29 reorganisation (organization → publisher → brand → publication →
 * list): every copy note is marked stale, so the inbox poll's catch-up re-files each one under
 * its publisher and brand and teaches the right brand's Brain (and no longer the old one).
 */
export async function refileAllCopyNotesOnce(): Promise<number> {
  const KEY = "brainRefile2026_11_29";
  return ispyDb(async (tx) => {
    if (await tx.ispySetting.findUnique({ where: { key: KEY } })) return 0;
    const res = await tx.ispyCopy.updateMany({ where: { mergedIntoId: null }, data: { brainSyncedAt: null } });
    await tx.ispySetting.create({ data: { key: KEY, value: { at: new Date().toISOString(), copies: res.count } } });
    return res.count;
  });
}
