/**
 * Reporting → Mailings: read the "Agora Mailing Data" sheet (each morning at 6:15 AM Eastern, or "Read now") and save
 * its sends. Every mail date in the sheet is replaced by what the sheet shows now (Agora's numbers keep growing for a
 * few days after a send), but a send that is still there keeps its id, so its iSpy matches and staff reviews stay.
 * An unchanged sheet changes nothing. Each read keeps a gzipped copy of the cells (sales_captures, source "mailings").
 */
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { appendPlatformAudit, platformTx, type Prisma } from "@pubcommand/db";
import { loadRegistryIndex } from "../promo-model/registry-links";
import type { RegistryIndex } from "../promo-model/registry-core";
import { reportingTx } from "../reporting/db";
import { cellText, contentHash } from "../reporting/fields";
import { readSheetRows } from "../reporting/sync";
import { linkSend, resolveAffiliate, type ListIndex } from "./link";
import { parseMailingSheet, type ParsedSend } from "./parse";

export const MAILINGS_SOURCE = "mailings";
type Fetch = typeof fetch;
export type MailingsCapture = { status: "SAVED" | "SKIPPED" | "FAILED"; message: string; sends: number; dates: string[] };

const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Registry lists and publications for linking list codes. */
export async function loadListIndex(tx: Prisma.TransactionClient): Promise<ListIndex> {
  const [lists, publications] = await Promise.all([
    tx.ispyList.findMany({
      where: { deletedAt: null, isIgnored: false, publisher: { deletedAt: null } },
      select: { id: true, publisherId: true, publicationId: true, name: true, synonyms: true, editorialPubCode: true, dedicatedPubCode: true },
    }),
    tx.ispyPublication.findMany({ where: { deletedAt: null, publisher: { deletedAt: null } }, select: { id: true, publisherId: true, code: true } }),
  ]);
  return { lists, publications };
}

function sendData(send: ParsedSend, links: ReturnType<typeof linkSend>, captureId: string | null) {
  return {
    mailDate: asDate(send.mailDate),
    subject: send.subject.slice(0, 1000),
    subjectKey: send.subjectKey,
    elistRaw: send.elistRaw,
    listCode: send.listCode,
    campaignType: send.campaignType,
    listType: send.listType,
    affiliateRaw: send.affiliateRaw,
    mailed: send.mailed,
    opens: send.opens,
    clicks: send.clicks,
    openRate: send.openRate,
    clickRate: send.clickRate,
    clickToOpen: send.clickToOpen,
    revenueCents: BigInt(send.revenueCents),
    publisherId: links.publisherId,
    listId: links.listId,
    publicationId: links.publicationId,
    linkStatus: links.linkStatus,
    captureId,
  };
}

function offerData(registry: RegistryIndex, sendId: string, send: ParsedSend) {
  return send.offers.map((o) => ({
    sendId,
    offerRaw: o.offerRaw.slice(0, 500),
    offerCode: o.offerCode.slice(0, 200),
    codeKey: o.codeKey.slice(0, 200),
    itemAffiliateRaw: o.itemAffiliateRaw,
    itemPublisherId: resolveAffiliate(registry, o.itemAffiliateRaw),
    revenueCents: BigInt(o.revenueCents),
    linkClicks: o.linkClicks,
  }));
}

/** Save parsed sends: each mail date present is replaced, sends still there keep their ids. */
export async function saveMailings(sends: ParsedSend[], context: { registry: RegistryIndex; lists: ListIndex; captureId: string | null; tx: Prisma.TransactionClient }): Promise<{ created: number; updated: number; removed: number }> {
  const { tx, registry, lists, captureId } = context;
  const dates = [...new Set(sends.map((s) => s.mailDate))];
  const existing = await tx.mailingSend.findMany({ where: { mailDate: { in: dates.map(asDate) } }, select: { id: true, mailDate: true, listCode: true, subjectKey: true, mailed: true } });
  const byKey = new Map(existing.map((e) => [`${day(e.mailDate)}|${e.listCode}|${e.subjectKey}|${e.mailed}`, e.id]));
  const kept = new Set<string>();
  const fresh: { id: string; send: ParsedSend; links: ReturnType<typeof linkSend> }[] = [];
  let updated = 0;
  for (const send of sends) {
    const links = linkSend(registry, lists, send);
    const id = byKey.get(send.key);
    if (!id) {
      fresh.push({ id: randomUUID(), send, links });
      continue;
    }
    kept.add(id);
    await tx.mailingSend.update({ where: { id }, data: sendData(send, links, captureId) });
    await tx.mailingOffer.deleteMany({ where: { sendId: id } });
    if (send.offers.length) await tx.mailingOffer.createMany({ data: offerData(registry, id, send) });
    updated += 1;
  }
  const gone = existing.filter((e) => !kept.has(e.id)).map((e) => e.id);
  if (gone.length) await tx.mailingSend.deleteMany({ where: { id: { in: gone } } });
  for (let i = 0; i < fresh.length; i += 500) {
    const block = fresh.slice(i, i + 500);
    await tx.mailingSend.createMany({ data: block.map((f) => ({ id: f.id, ...sendData(f.send, f.links, captureId) })) });
    const offers = block.flatMap((f) => offerData(registry, f.id, f.send));
    if (offers.length) await tx.mailingOffer.createMany({ data: offers });
  }
  return { created: fresh.length, updated, removed: gone.length };
}

/** Read the sheet and save it. "manual" = Read now (audited by the action that calls it). */
export async function captureMailings(options: { trigger?: string; now?: Date; fetchImpl?: Fetch } = {}): Promise<MailingsCapture> {
  const now = options.now ?? new Date();
  const source = await platformTx((tx) => tx.reportSource.findUnique({ where: { id: MAILINGS_SOURCE } }));
  if (!source?.enabled) return { status: "SKIPPED", message: "The mailings sheet is turned off.", sends: 0, dates: [] };
  if (!source.spreadsheetId) return { status: "SKIPPED", message: "No mailings sheet yet: paste its link on Reporting → Sources.", sends: 0, dates: [] };
  const fail = async (message: string, headers?: string[]): Promise<MailingsCapture> => {
    await platformTx((tx) => tx.reportSource.update({ where: { id: MAILINGS_SOURCE }, data: { status: "FAILED", lastError: message, lastSyncAt: now, ...(headers ? { headers } : {}) } }));
    return { status: "FAILED", message, sends: 0, dates: [] };
  };
  let values: unknown[][];
  try {
    values = await readSheetRows(source.spreadsheetId, source.tab, 1, 100_000, options.fetchImpl);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "The sheet could not be read.");
  }
  const headers = (values[0] ?? []).map(cellText);
  const parsed = parseMailingSheet(values);
  if (parsed.missing.length) return fail(`The sheet has no ${parsed.missing.join(", ")} column.`, headers);
  const hash = contentHash(values);
  if (hash === source.lastHash || !parsed.sends.length) {
    await platformTx((tx) => tx.reportSource.update({ where: { id: MAILINGS_SOURCE }, data: { headers, status: "OK", lastError: null, lastSyncAt: now } }));
    return { status: "SKIPPED", message: parsed.sends.length ? "No change since the last read." : "The sheet is empty right now. Nothing changed.", sends: 0, dates: [] };
  }
  const registry = await loadRegistryIndex({ fresh: true });
  const saved = await reportingTx(async (tx) => {
    const [locked] = await tx.$queryRaw<{ last_hash: string | null }[]>`SELECT last_hash FROM report_sources WHERE id = ${MAILINGS_SOURCE} FOR UPDATE`;
    if (locked?.last_hash === hash) return null;
    const lists = await loadListIndex(tx);
    const capture = await tx.salesCapture.create({
      data: {
        sourceId: MAILINGS_SOURCE,
        capturedAt: now,
        dates: parsed.dates,
        rowCount: parsed.rows,
        revenueCents: BigInt(parsed.sends.reduce((n, s) => n + s.revenueCents, 0)),
        contentHash: hash,
        trigger: options.trigger ?? "schedule",
        raw: gzipSync(Buffer.from(JSON.stringify(values))),
        note: parsed.skipped ? `${parsed.skipped} rows skipped (date, list or Mailed not readable)` : null,
      },
    });
    const counts = await saveMailings(parsed.sends, { tx, registry, lists, captureId: capture.id });
    await tx.reportSource.update({ where: { id: MAILINGS_SOURCE }, data: { headers, status: "OK", lastError: null, lastSyncAt: now, lastHash: hash } });
    return { capture, counts };
  });
  if (!saved) return { status: "SKIPPED", message: "Another read saved this sheet a moment ago.", sends: 0, dates: [] };
  await appendPlatformAudit({
    action: "reporting.mailings.captured",
    targetType: "sales_capture",
    targetId: saved.capture.id,
    metadata: { sends: parsed.sends.length, rows: parsed.rows, dates: parsed.dates.length, ...saved.counts, trigger: options.trigger ?? "schedule" },
  });
  const range = parsed.dates.length > 1 ? `${parsed.dates[0]} to ${parsed.dates.at(-1)}` : parsed.dates[0];
  return { status: "SAVED", message: `Saved ${parsed.sends.length.toLocaleString("en-US")} sends (${parsed.rows.toLocaleString("en-US")} rows) for ${range}.`, sends: parsed.sends.length, dates: parsed.dates };
}

/**
 * Link again every send not linked yet (after staff add a list synonym or a pub code on Publications), and every
 * offer whose owner is not linked. Returns how many sends are now linked.
 */
export async function relinkMailings(): Promise<{ checked: number; linked: number }> {
  const registry = await loadRegistryIndex({ fresh: true });
  return reportingTx(async (tx) => {
    const lists = await loadListIndex(tx);
    const open = await tx.mailingSend.findMany({
      // Not linked yet, no sender, a link cleared by a hard delete, or a link to a record that was merged away.
      where: {
        OR: [
          { linkStatus: { not: "linked" } },
          { publisherId: null },
          { listId: null, publicationId: null },
          { publisher: { deletedAt: { not: null } } },
          { list: { deletedAt: { not: null } } },
          { publication: { deletedAt: { not: null } } },
        ],
      },
      select: { id: true, affiliateRaw: true, listCode: true, elistRaw: true, publisherId: true, listId: true, publicationId: true, linkStatus: true },
    });
    let linked = 0;
    for (const send of open) {
      const listName = send.elistRaw.includes(" - ") ? send.elistRaw.slice(send.elistRaw.indexOf(" - ") + 3).trim() : "";
      const links = linkSend(registry, lists, { affiliateRaw: send.affiliateRaw, listCode: send.listCode, listName });
      if (links.linkStatus === "linked") linked += 1;
      if (links.publisherId !== send.publisherId || links.listId !== send.listId || links.publicationId !== send.publicationId || links.linkStatus !== send.linkStatus) {
        await tx.mailingSend.update({ where: { id: send.id }, data: links });
      }
    }
    const offers = await tx.mailingOffer.findMany({ where: { itemAffiliateRaw: { not: "" }, OR: [{ itemPublisherId: null }, { itemPublisher: { deletedAt: { not: null } } }] }, select: { id: true, itemAffiliateRaw: true } });
    for (const offer of offers) {
      const id = resolveAffiliate(registry, offer.itemAffiliateRaw);
      if (id) await tx.mailingOffer.update({ where: { id: offer.id }, data: { itemPublisherId: id } });
    }
    return { checked: open.length, linked };
  });
}
