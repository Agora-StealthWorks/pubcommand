import { activeOrganizationIds, appendOrgAudit, organizationHasModule, organizationsWithModule, Prisma, rawPrisma, withOrgContext } from "@pubcommand/db";
import { addDays, toDay, todayIn } from "../../../../../modules/editorial/dates";
import { ITEM_CATEGORIES, ITEM_CATEGORY_LABELS, type ItemCategory } from "../../../../../modules/editorial/categories";
import { anySlots, hasSlots, horizonEnd, MAX_RANGE_DAYS, parseSchedules, scheduledDays, type PublishingSchedule } from "../../../../../modules/editorial/schedule";
import { loadCalendarRegistry } from "./registry-links";
import { pickIssueLinks } from "./registry-links-core";
import { markSystemWrite } from "./system-write";
import { requestCalendarSync } from "./sync/connections";

/**
 * The schedule feed: every publishing schedule with slots is on the Calendar (there is no switch). Each slot of the
 * schedule, up to its plan-ahead horizon (Indefinite: a rolling window that never ends, horizonEnd), is a real calendar item (calendar_issues) linked to the slot
 * (schedule_publication_id, schedule_category, schedule_date). Status Planned, the schedule's category, title
 * "<Publication> — <Category>", and the usual writer resolved to the organization's registry guru (guru_id; the
 * writer text only when no guru matches), the same way a person's save resolves it.
 *
 * Every run (schedule save, skip added or removed, a person removing a linked item, the daily
 * editorial.schedule-feed job) brings the linked items in step with the schedule, from today on:
 * - items nobody touched move to the new dates (the first free slot in order), take the new values, or are removed
 *   (deleted for good: nobody wrote anything on them; calendar sync deletes their events);
 * - items a person touched (schedule_touched_at, set by a database trigger on any change a person makes) are never
 *   moved or removed: while their date is still a slot they fill it; otherwise they are unlinked and flagged
 *   "No longer on the schedule" (off_schedule_at). Every write of the feed is guarded by "still untouched", so a
 *   person's edit made at the same moment always wins;
 * - a slot a skip covers, or that an item someone added by hand already fills, gets no item. A person removing a
 *   linked item records a skip (the same trigger), so it is not created again.
 * Past items are left alone. Runs for one publication are serialized (advisory lock) and the partial unique index
 * on the slot stops two runs from doubling an item. Calendar sync then pushes the items like any other.
 */

export type FeedCounts = { created: number; moved: number; updated: number; removed: number; unlinked: number };
const zero = (): FeedCounts => ({ created: 0, moved: 0, updated: 0, removed: 0, unlinked: 0 });
const changed = (c: FeedCounts) => c.created + c.moved + c.updated + c.removed + c.unlinked > 0;

/** "Trade of the Day — Issue". */
export function feedTitle(publicationName: string, category: ItemCategory): string {
  return `${publicationName} — ${ITEM_CATEGORY_LABELS[category]}`;
}

/**
 * The slot dates the schedule wants items on, from today: every send day up to the horizon (the plan-ahead weeks, or
 * for Indefinite its rolling window, which the daily job tops up as each date passes). Skipped dates, dates filled
 * by an item added by hand, and dates a touched linked item already holds are left out.
 */
export function wantedDates(input: { schedule: PublishingSchedule; today: string; skipped: Set<string>; filledByHand: Set<string>; touchedOnSlot: Set<string> }): { sendDays: Set<string>; wanted: string[] } {
  const { schedule, today } = input;
  const sendDays = scheduledDays(schedule, today, horizonEnd(schedule, today))
    .filter((d) => d.kind === "send")
    .map((d) => d.date);
  const free = sendDays.filter((d) => !input.skipped.has(d) && !input.filledByHand.has(d) && !input.touchedOnSlot.has(d));
  return { sendDays: new Set(sendDays), wanted: free };
}

type Tx = Prisma.TransactionClient;
type WriterLinks = { guruId: string | null; writer: string | null };

/** The usual writer (a Publication Setup editor) → the registry guru it is (or matches by name), else the name. */
async function writerLinks(organizationId: string, publicationId: string): Promise<WriterLinks> {
  const pub = await withOrgContext(rawPrisma(), organizationId, (tx) =>
    tx.calendarPublication.findFirst({ where: { id: publicationId, organizationId }, select: { brandId: true, scheduleWriter: { select: { name: true, ispyGuruId: true, deletedAt: true } } } }),
  );
  const editor = pub?.scheduleWriter && !pub.scheduleWriter.deletedAt ? pub.scheduleWriter : null;
  if (!pub || !editor) return { guruId: null, writer: null };
  const registry = await loadCalendarRegistry(organizationId, pub.brandId);
  const links = pickIssueLinks({ guruId: editor.ispyGuruId ?? "", listId: "", writer: editor.name }, registry, null, null);
  return { guruId: links.guruId, writer: links.writer };
}

async function syncPublication(tx: Tx, organizationId: string, publicationId: string, today: string, actorId: string | null, writer: WriterLinks): Promise<FeedCounts> {
  const counts = zero();
  await markSystemWrite(tx);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`schedule-feed:${publicationId}`}))`;
  const pub = await tx.calendarPublication.findFirst({
    where: { id: publicationId, organizationId },
    select: { id: true, brandId: true, code: true, name: true, active: true, deletedAt: true, publishingSchedule: true },
  });
  if (!pub) return counts;
  const schedules = parseSchedules(pub.publishingSchedule);
  const from = new Date(`${today}T00:00:00Z`);
  const now = new Date();

  for (const category of ITEM_CATEGORIES) {
    const schedule = schedules[category];
    const on = Boolean(pub.active && !pub.deletedAt && hasSlots(schedule));
    const linked = await tx.calendarIssue.findMany({
      where: { organizationId, schedulePublicationId: pub.id, scheduleCategory: category, deletedAt: null, scheduleDate: { gte: from } },
      select: { id: true, mailDate: true, scheduleDate: true, scheduleTouchedAt: true, title: true, writer: true, guruId: true, publicationCode: true, issueType: true, stat: { select: { id: true } } },
      orderBy: { scheduleDate: "asc" },
    });
    // An item with send stats is kept like a touched one: moving or deleting it would take its stats with it.
    const kept = (i: (typeof linked)[number]) => Boolean(i.scheduleTouchedAt || i.stat);
    const unlink = async (id: string) => {
      const n = (await tx.calendarIssue.updateMany({ where: { id, deletedAt: null }, data: { schedulePublicationId: null, scheduleCategory: null, scheduleDate: null, offScheduleAt: now } })).count;
      counts.unlinked += n === 1 ? 1 : 0;
    };
    // Only while still untouched and without send stats: a person's edit (or stats matched) at the same moment wins.
    const free = { scheduleTouchedAt: null, deletedAt: null, stat: { is: null } } as const;
    const remove = async (id: string) => {
      const n = (await tx.calendarIssue.deleteMany({ where: { id, ...free } })).count;
      counts.removed += n === 1 ? 1 : 0;
    };
    if (!on || !schedule) {
      for (const item of linked) await (kept(item) ? unlink(item.id) : remove(item.id));
      continue;
    }
    // A person moved it to another date: it leaves its slot (off schedule), and the slot is filled again. Done before
    // reading the hand-made items, so its new date counts as filled.
    const moved = new Set<string>();
    for (const item of linked) {
      if (!item.scheduleTouchedAt || toDay(item.mailDate) === toDay(item.scheduleDate)) continue;
      await unlink(item.id);
      moved.add(item.id);
    }

    const [skips, byHand] = await Promise.all([
      tx.editorialScheduleSkip.findMany({ where: { organizationId, calendarPublicationId: pub.id, category, skipDate: { gte: from } }, select: { skipDate: true } }),
      tx.calendarIssue.findMany({
        where: { organizationId, brandId: pub.brandId, publicationCode: pub.code, issueType: category, deletedAt: null, schedulePublicationId: null, mailDate: { gte: from } },
        select: { mailDate: true },
      }),
    ]);
    const skipped = new Set(skips.map((s) => toDay(s.skipDate)!));
    const filledByHand = new Set(byHand.map((i) => toDay(i.mailDate)).filter((d): d is string => Boolean(d)));
    // A kept item is still on the schedule while its date is a real send day, even past a window that shrank (a fixed
    // 12 weeks changed to Indefinite): checked over the whole range, not the horizon.
    const allSendDays = new Set(
      scheduledDays(schedule, today, addDays(today, MAX_RANGE_DAYS))
        .filter((d) => d.kind === "send")
        .map((d) => d.date),
    );
    const touchedOnSlot = new Set<string>();
    for (const item of linked.filter((i) => kept(i) && !moved.has(i.id))) {
      const day = toDay(item.scheduleDate)!;
      if (allSendDays.has(day) && !skipped.has(day)) touchedOnSlot.add(day);
      else await unlink(item.id);
    }
    const { wanted } = wantedDates({ schedule, today, skipped, filledByHand, touchedOnSlot });
    const wantedSet = new Set(wanted);
    const untouched = linked.filter((i) => !kept(i));
    const values = { title: feedTitle(pub.name, category), writer: writer.guruId ? null : writer.writer, guruId: writer.guruId, publicationCode: pub.code, issueType: category };
    const differs = (i: (typeof linked)[number]) =>
      i.title !== values.title || i.writer !== values.writer || i.guruId !== values.guruId || i.publicationCode !== values.publicationCode || i.issueType !== values.issueType;

    const staying = untouched.filter((i) => wantedSet.has(toDay(i.scheduleDate)!));
    for (const item of staying) {
      if (!differs(item)) continue;
      const n = (await tx.calendarIssue.updateMany({ where: { id: item.id, ...free }, data: { ...values, updatedById: actorId } })).count;
      counts.updated += n === 1 ? 1 : 0;
    }
    const held = new Set(staying.map((i) => toDay(i.scheduleDate)!));
    const targets = wanted.filter((d) => !held.has(d));
    const movers = untouched.filter((i) => !wantedSet.has(toDay(i.scheduleDate)!));
    // Removals first, so a moved item never meets a slot that is still taken.
    for (const item of movers.slice(targets.length)) await remove(item.id);
    const freed: string[] = [];
    for (const [i, item] of movers.slice(0, targets.length).entries()) {
      const date = new Date(`${targets[i]}T00:00:00Z`);
      const n = (await tx.calendarIssue.updateMany({ where: { id: item.id, ...free }, data: { ...values, mailDate: date, scheduleDate: date, updatedById: actorId } })).count;
      if (n === 1) counts.moved += 1;
      else freed.push(targets[i]!); // a person edited it meanwhile: it stays, and its target gets a new item
    }
    for (const day of [...targets.slice(movers.length), ...freed]) {
      const date = new Date(`${day}T00:00:00Z`);
      await tx.calendarIssue.create({
        data: {
          organizationId,
          brandId: pub.brandId,
          ...values,
          mailDate: date,
          status: "Planned",
          schedulePublicationId: pub.id,
          scheduleCategory: category,
          scheduleDate: date,
          createdById: actorId,
          updatedById: actorId,
        },
        select: { id: true },
      });
      counts.created += 1;
    }
  }
  return counts;
}

/** The organization's publications the feed looks after: a schedule with slots, or live linked items. */
async function feedPublications(organizationId: string): Promise<string[]> {
  return withOrgContext(rawPrisma(), organizationId, async (tx) => {
    const [scheduled, linked] = await Promise.all([
      tx.calendarPublication.findMany({ where: { organizationId, publishingSchedule: { not: Prisma.DbNull } }, select: { id: true, publishingSchedule: true } }),
      tx.calendarIssue.findMany({ where: { organizationId, deletedAt: null, schedulePublicationId: { not: null } }, select: { schedulePublicationId: true }, distinct: ["schedulePublicationId"] }),
    ]);
    const on = scheduled.filter((p) => anySlots(parseSchedules(p.publishingSchedule))).map((p) => p.id);
    return [...new Set([...on, ...linked.map((l) => l.schedulePublicationId!)])];
  });
}

/**
 * Brings the linked calendar items of these publications (default: every publication of the organization with a
 * schedule or live linked items) in step with their schedules. One audit entry per publication that changed;
 * asks the synced Outlook/Google calendars to run when anything changed. A publication that fails is logged and
 * skipped; the others still run.
 */
export async function syncScheduleFeed(
  organizationId: string,
  options: { publicationIds?: string[]; today?: string; actorId?: string | null; reason?: "job" | "boot" | "schedule" | "skip" | "item" } = {},
): Promise<FeedCounts & { publications: number; failed: number }> {
  const today = options.today ?? todayIn();
  const actorId = options.actorId ?? null;
  const ids = options.publicationIds ?? (await feedPublications(organizationId));
  const total = { ...zero(), publications: 0, failed: 0 };
  for (const id of ids) {
    let counts: FeedCounts;
    try {
      const writer = await writerLinks(organizationId, id);
      counts = await withOrgContext(rawPrisma(), organizationId, (tx) => syncPublication(tx, organizationId, id, today, actorId, writer), { timeout: 30_000, maxWait: 10_000 });
    } catch (error) {
      // Another run created the same slot first (unique index): the next run sees it. Anything else is logged.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
        console.warn(`[schedule-feed] publication ${id} skipped`, error);
        total.failed += 1;
      }
      continue;
    }
    total.publications += 1;
    if (!changed(counts)) continue;
    for (const k of Object.keys(counts) as (keyof FeedCounts)[]) total[k] += counts[k];
    await appendOrgAudit(organizationId, {
      actorId,
      action: "calendar.schedule_feed.synced",
      targetType: "calendar_publication",
      targetId: id,
      metadata: { ...counts, reason: options.reason ?? "job", today },
    });
  }
  if (changed(total)) await requestCalendarSync(organizationId).catch(() => 0);
  return total;
}

/**
 * Every active organization's schedules, one after the other (the daily editorial.schedule-feed job, and once on
 * boot so a deploy shows every schedule on the Calendar at once). Idempotent. One organization failing never stops
 * the others (each publication is already caught inside).
 */
export async function syncScheduleFeedForAll(
  options: {
    today?: string;
    reason?: "job" | "boot";
    /** Only these organizations (tests); default every active one. */
    organizationIds?: string[];
    /** The per-organization run (tests swap it to make one fail). */
    sync?: typeof syncScheduleFeed;
  } = {},
) {
  // Only organizations with the Calendar app on (not suspended, on the plan, not switched off).
  const candidates = options.organizationIds ?? (await activeOrganizationIds());
  const entitled = await organizationsWithModule(candidates, "editorial");
  const orgs = candidates.filter((id) => entitled.has(id));
  const sync = options.sync ?? syncScheduleFeed;
  const today = options.today ?? todayIn();
  const total = { organizations: orgs.length, publications: 0, created: 0, moved: 0, updated: 0, removed: 0, unlinked: 0, failed: 0 };
  for (const id of orgs) {
    try {
      const result = await sync(id, { today, reason: options.reason ?? "job" });
      for (const k of ["publications", "created", "moved", "updated", "removed", "unlinked", "failed"] as const) total[k] += result[k];
    } catch (error) {
      console.warn(`[schedule-feed] organization ${id} skipped`, error);
      total.failed += 1;
    }
  }
  return total;
}

/** After a person's save (schedule, skip, item removal): the save is done already, so a feed failure is only logged. */
export async function syncScheduleFeedSafely(organizationId: string, options: Parameters<typeof syncScheduleFeed>[1]): Promise<void> {
  try {
    // A schedule saved in Publication Setup by an organization without the Calendar app puts nothing on a Calendar.
    if (!(await organizationHasModule(organizationId, "editorial"))) return;
    await syncScheduleFeed(organizationId, options);
  } catch (error) {
    console.warn("[schedule-feed] not run after a save", error);
  }
}
