import { appendOrgAudit, Prisma, rawPrisma, withOrgContext } from "@pubcommand/db";
import { addDays, toDay, todayIn } from "../../../../../modules/editorial/dates";
import { ITEM_CATEGORIES, ITEM_CATEGORY_LABELS, type ItemCategory } from "../../../../../modules/editorial/categories";
import { MAX_RANGE_DAYS, hasSlots, horizonEnd, parseSchedules, scheduledDays, type PublishingSchedule } from "../../../../../modules/editorial/schedule";
import { requestCalendarSync } from "./sync/connections";

/**
 * The schedule feed ("Add to Calendar" on a publishing schedule): each slot of the schedule, up to its plan-ahead
 * horizon (Indefinite: only the next one), is a real calendar item (calendar_issues) linked to the slot
 * (schedule_publication_id, schedule_category, schedule_date). Status Planned, the schedule's category, the usual
 * writer, title "<Publication> — <Category>".
 *
 * Every run (schedule save, skip added or removed, the daily editorial.schedule-feed job) brings the linked items in
 * step with the schedule, from today on:
 * - items nobody touched move to the new dates (the first free slot in order), take the new values, or are removed
 *   (soft delete, link cleared);
 * - items a person touched (schedule_touched_at, set by a database trigger on any change a person makes) are never
 *   moved or removed: while their date is still a slot they fill it; otherwise they are unlinked and flagged
 *   "No longer on the schedule" (off_schedule_at);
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
 * The slot dates the schedule wants items on, from today: every send day up to the horizon, or for Indefinite only
 * the first one. Skipped dates, dates filled by an item added by hand, and dates a touched linked item already holds
 * are left out (for Indefinite, a touched item on a slot is the one, so none is wanted).
 */
export function wantedDates(input: { schedule: PublishingSchedule; today: string; skipped: Set<string>; filledByHand: Set<string>; touchedOnSlot: Set<string> }): { sendDays: Set<string>; wanted: string[] } {
  const { schedule, today } = input;
  const rolling = schedule.aheadWeeks === null;
  const end = rolling ? addDays(today, MAX_RANGE_DAYS) : (horizonEnd(schedule, today) ?? today);
  const sendDays = scheduledDays(schedule, today, end)
    .filter((d) => d.kind === "send")
    .map((d) => d.date);
  const free = sendDays.filter((d) => !input.skipped.has(d) && !input.filledByHand.has(d) && !input.touchedOnSlot.has(d));
  if (!rolling) return { sendDays: new Set(sendDays), wanted: free };
  return { sendDays: new Set(sendDays), wanted: input.touchedOnSlot.size ? [] : free.slice(0, 1) };
}

type Tx = Prisma.TransactionClient;

async function syncPublication(tx: Tx, organizationId: string, publicationId: string, today: string, actorId: string | null): Promise<FeedCounts> {
  const counts = zero();
  await tx.$executeRaw`SELECT set_config('app.schedule_feed', 'on', true)`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`schedule-feed:${publicationId}`}))`;
  const pub = await tx.calendarPublication.findFirst({
    where: { id: publicationId, organizationId },
    select: { id: true, brandId: true, code: true, name: true, active: true, deletedAt: true, publishingSchedule: true, scheduleWriter: { select: { name: true, deletedAt: true } } },
  });
  if (!pub) return counts;
  const schedules = parseSchedules(pub.publishingSchedule);
  const writer = pub.scheduleWriter && !pub.scheduleWriter.deletedAt ? pub.scheduleWriter.name : null;
  const from = new Date(`${today}T00:00:00Z`);
  const now = new Date();

  for (const category of ITEM_CATEGORIES) {
    const schedule = schedules[category];
    const on = Boolean(pub.active && !pub.deletedAt && hasSlots(schedule) && schedule.addToCalendar);
    const linked = await tx.calendarIssue.findMany({
      where: { organizationId, schedulePublicationId: pub.id, scheduleCategory: category, deletedAt: null, scheduleDate: { gte: from } },
      select: { id: true, scheduleDate: true, scheduleTouchedAt: true, title: true, writer: true, publicationCode: true, issueType: true },
      orderBy: { scheduleDate: "asc" },
    });
    const unlink = async (id: string) => {
      await tx.calendarIssue.updateMany({ where: { id }, data: { schedulePublicationId: null, scheduleCategory: null, scheduleDate: null, offScheduleAt: now } });
      counts.unlinked += 1;
    };
    const remove = async (id: string) => {
      await tx.calendarIssue.updateMany({ where: { id }, data: { deletedAt: now, schedulePublicationId: null, scheduleCategory: null, scheduleDate: null, updatedById: actorId } });
      counts.removed += 1;
    };
    if (!on || !schedule) {
      for (const item of linked) await (item.scheduleTouchedAt ? unlink(item.id) : remove(item.id));
      continue;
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
    const allSendDays = wantedDates({ schedule, today, skipped, filledByHand, touchedOnSlot: new Set() }).sendDays;
    const touchedOnSlot = new Set<string>();
    for (const item of linked.filter((i) => i.scheduleTouchedAt)) {
      const day = toDay(item.scheduleDate)!;
      if (allSendDays.has(day) && !skipped.has(day)) touchedOnSlot.add(day);
      else await unlink(item.id);
    }
    const { wanted } = wantedDates({ schedule, today, skipped, filledByHand, touchedOnSlot });
    const wantedSet = new Set(wanted);
    const untouched = linked.filter((i) => !i.scheduleTouchedAt);
    const values = { title: feedTitle(pub.name, category), writer, publicationCode: pub.code, issueType: category };
    const differs = (i: (typeof linked)[number]) => i.title !== values.title || i.writer !== values.writer || i.publicationCode !== values.publicationCode || i.issueType !== values.issueType;

    const staying = untouched.filter((i) => wantedSet.has(toDay(i.scheduleDate)!));
    for (const item of staying) {
      if (!differs(item)) continue;
      await tx.calendarIssue.updateMany({ where: { id: item.id }, data: { ...values, updatedById: actorId } });
      counts.updated += 1;
    }
    const held = new Set(staying.map((i) => toDay(i.scheduleDate)!));
    const targets = wanted.filter((d) => !held.has(d));
    const movers = untouched.filter((i) => !wantedSet.has(toDay(i.scheduleDate)!));
    // Removals first, so a moved item never meets a slot that is still taken.
    for (const item of movers.slice(targets.length)) await remove(item.id);
    for (const [i, item] of movers.slice(0, targets.length).entries()) {
      const date = new Date(`${targets[i]}T00:00:00Z`);
      await tx.calendarIssue.updateMany({ where: { id: item.id }, data: { ...values, mailDate: date, scheduleDate: date, updatedById: actorId } });
      counts.moved += 1;
    }
    for (const day of targets.slice(movers.length)) {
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

/**
 * Brings the linked calendar items of these publications (default: every publication of the organization that has
 * a schedule or linked items) in step with their schedules. One audit entry per publication that changed; asks
 * the synced Outlook/Google calendars to run when anything changed.
 */
export async function syncScheduleFeed(
  organizationId: string,
  options: { publicationIds?: string[]; today?: string; actorId?: string | null; reason?: "job" | "schedule" | "skip" | "item" } = {},
): Promise<FeedCounts & { publications: number }> {
  const today = options.today ?? todayIn();
  const actorId = options.actorId ?? null;
  const ids =
    options.publicationIds ??
    (
      await withOrgContext(rawPrisma(), organizationId, (tx) =>
        tx.calendarPublication.findMany({
          where: { organizationId, OR: [{ publishingSchedule: { not: Prisma.DbNull } }, { scheduleItems: { some: { deletedAt: null } } }] },
          select: { id: true },
        }),
      )
    ).map((p) => p.id);
  const total = { ...zero(), publications: 0 };
  for (const id of ids) {
    let counts: FeedCounts;
    try {
      counts = await withOrgContext(rawPrisma(), organizationId, (tx) => syncPublication(tx, organizationId, id, today, actorId), { timeout: 30_000, maxWait: 10_000 });
    } catch (error) {
      // Another run created the same slot first (unique index): the next run sees it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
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
