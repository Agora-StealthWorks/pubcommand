/**
 * Joe's Live Boards: reading each group's live orders. Sources are rows of live_report_sources (one per group),
 * set up on Console → Reporting → Sources. Secrets are encrypted with AUTH_SECRET and never leave the server.
 */
import { platformTx, type Prisma } from "@pubcommand/db";
import { decryptSecret, encryptSecret } from "../../../../../modules/performance/sources";
import { promosForCreativeCodes } from "@/features/reporting/promo-links";
import { normalizeCode } from "../../../../../modules/promo-studio/performance";
import { cached } from "./cache";
import { keenBoard } from "./keen";
import { parseBoard, parseTotals } from "./parse";
import { emptyHours, kindHasBoard, type AllGroups, type GroupTotal, type LiveBoard } from "./types";

export type LiveSourceRow = Awaited<ReturnType<typeof loadSources>>[number];

const withPublisher = { publisher: { select: { name: true } } } as const;

export async function loadSources() {
  return platformTx((tx) => tx.liveReportSource.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: withPublisher }));
}

export async function loadSource(id: string) {
  return platformTx((tx) => tx.liveReportSource.findUnique({ where: { id }, include: withPublisher }));
}

/** The group's name: its Publications registry publisher when linked, else the fallback label. */
export function sourceName(row: Pick<LiveSourceRow, "name" | "publisher">): string {
  return row.publisher?.name || row.name;
}

function authSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

export function sealSecret(value: string): { secretEnc: string; secretHint: string } {
  return { secretEnc: encryptSecret(value, authSecret()), secretHint: value.length > 8 ? `…${value.slice(-4)}` : "saved" };
}

function openSecret(row: Pick<LiveSourceRow, "secretEnc">): string {
  if (!row.secretEnc) return "";
  try {
    return decryptSecret(row.secretEnc, authSecret());
  } catch {
    throw new Error("The saved key cannot be read (AUTH_SECRET changed?). Save it again on Sources.");
  }
}

/** Settings for the Joe's Sandlot format: the header the token goes in (Authorization by default). */
function sandlotHeaders(row: LiveSourceRow): Record<string, string> {
  const token = openSecret(row);
  if (!token) return { Accept: "application/json" };
  const settings = (row.settings && typeof row.settings === "object" ? row.settings : {}) as Record<string, unknown>;
  const header = typeof settings.authHeader === "string" && /^[A-Za-z0-9-]{1,60}$/.test(settings.authHeader) ? settings.authHeader : "Authorization";
  const value = header.toLowerCase() === "authorization" && !/\s/.test(token) ? `Bearer ${token}` : token;
  return { Accept: "application/json", [header]: value };
}

async function getJson(url: string, headers: Record<string, string>, fetchImpl: typeof fetch): Promise<unknown> {
  if (!/^https:\/\//i.test(url)) throw new Error("The endpoint must be an https:// link.");
  const res = await fetchImpl(url, { headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`The endpoint answered ${res.status}${res.status === 401 || res.status === 403 ? " (check the access token)" : ""}.`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.includes("json")) throw new Error("The endpoint did not send JSON (a sign-in page?). Check the access token.");
  return res.json();
}

/** Today's full board of a board source (no cache). */
export async function fetchBoard(row: LiveSourceRow, fetchImpl: typeof fetch = fetch): Promise<LiveBoard> {
  if (row.kind === "sandlot_board") return parseBoard(await getJson(row.endpoint, sandlotHeaders(row), fetchImpl));
  if (row.kind === "keen") {
    if (!row.endpoint || !row.secretEnc) throw new Error("Add the Keen project id and read key.");
    return keenBoard(row.endpoint, openSecret(row), row.settings, fetchImpl);
  }
  throw new Error("This group has no full board.");
}

async function noteStatus(id: string, error: string | null): Promise<void> {
  await platformTx((tx) => tx.liveReportSource.update({ where: { id }, data: error ? { status: "FAILED", lastError: error.slice(0, 500) } : { status: "OK", lastError: null, lastOkAt: new Date() } })).catch(() => undefined);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Could not read the feed.";
}

/** The board, cached for a minute. Records OK/FAILED on the source. */
export async function readBoard(row: LiveSourceRow): Promise<LiveBoard> {
  return cached(`board:${row.id}:${row.kind}:${row.endpoint}:${row.secretEnc ?? ""}:${JSON.stringify(row.settings ?? null)}`, async () => {
    try {
      const board = await fetchBoard(row);
      if (row.status !== "OK") await noteStatus(row.id, null);
      return board;
    } catch (error) {
      if (row.lastError !== message(error)) await noteStatus(row.id, message(error));
      throw error;
    }
  });
}

/** A totals endpoint, cached for a minute (several groups usually share one). */
function readTotals(row: LiveSourceRow) {
  return cached(`totals:${row.endpoint}:${row.secretEnc ?? ""}:${JSON.stringify(row.settings ?? null)}`, async () => parseTotals(await getJson(row.endpoint, sandlotHeaders(row), fetch)));
}

/** Who is looking: the organizations they belong to (locked boards open only for these), or every board (staff). */
export type LiveViewer = { allBoards: true } | { allBoards: false; organizationIds: string[] };

export function canOpenBoard(row: Pick<LiveSourceRow, "locked" | "linkedOrganizationId">, viewer: LiveViewer): boolean {
  if (!row.locked || viewer.allBoards) return true;
  return Boolean(row.linkedOrganizationId && viewer.organizationIds.includes(row.linkedOrganizationId));
}

/** One group's card: top-line numbers, plus whether the viewer can open its full board. */
export async function groupTotal(row: LiveSourceRow, viewer: LiveViewer): Promise<GroupTotal> {
  const base: GroupTotal = { id: row.id, name: sourceName(row), feedLabel: row.feedLabel, connected: false, ok: false, revenue: 0, orders: 0, hours: null, note: "", hasBoard: false, locked: false };
  if (!row.enabled || row.kind === "none") return { ...base, note: row.id === "validea" ? "Portfolio holding. Sales feed not connected yet." : "Not connected yet." };
  if (row.kind === "trackasaurus") return { ...base, note: "Trackasaurus access not set up yet." };
  try {
    if (kindHasBoard(row.kind)) {
      const board = await readBoard(row);
      const open = canOpenBoard(row, viewer);
      return { ...base, connected: true, ok: true, revenue: board.revenue, orders: board.orders, hours: board.hours, hasBoard: open, locked: !open };
    }
    const totals = await readTotals(row);
    const key = (typeof (row.settings as Record<string, unknown> | null)?.groupKey === "string" ? String((row.settings as Record<string, unknown>).groupKey) : row.id).toLowerCase();
    const group = totals.groups.find((g) => g.key.toLowerCase() === key);
    if (!group) return { ...base, connected: true, note: `The totals feed has no group "${key}".` };
    if (row.status !== "OK") await noteStatus(row.id, null);
    return { ...base, connected: true, ok: group.ok, revenue: group.revenue, orders: group.orders, note: group.ok ? "" : group.note || "The feed reports a problem." };
  } catch (error) {
    if (!kindHasBoard(row.kind) && row.lastError !== message(error)) await noteStatus(row.id, message(error));
    return { ...base, connected: true, note: message(error) };
  }
}

/** Every group (Joe's "Agora Dash"): grand total, hourly revenue of the groups that give hours, one card each. */
export async function allGroups(viewer: LiveViewer): Promise<AllGroups> {
  const rows = await loadSources();
  const groups = await Promise.all(rows.map((row) => groupTotal(row, viewer)));
  const hours = emptyHours();
  for (const g of groups) g.hours?.forEach((v, i) => (hours[i] = (hours[i] ?? 0) + v));
  return {
    total: groups.reduce((sum, g) => sum + g.revenue, 0),
    totalOrders: groups.reduce((sum, g) => sum + g.orders, 0),
    hours,
    // A locked card is top-line numbers only: its hourly revenue counts in the total chart but is not sent on its own.
    groups: groups.map((g) => (g.locked ? { ...g, hours: null } : g)),
    checkedAt: new Date().toISOString(),
  };
}

export type BoardResult = { ok: true; row: LiveSourceRow; board: LiveBoard } | { ok: false; row: LiveSourceRow | null; error: string };

/** One group's full board for this viewer, with promo codes linked to PubCommand promo records. */
export async function boardFor(id: string, viewer: LiveViewer, promoScope: { organizationId: string | null }): Promise<BoardResult> {
  const row = await loadSource(id);
  if (!row) return { ok: false, row: null, error: "No such live board." };
  if (!canOpenBoard(row, viewer)) return { ok: false, row, error: `${sourceName(row)}'s full board is locked to its organization. The top-line numbers are on Joe's Live Boards.` };
  if (!row.enabled || !kindHasBoard(row.kind)) return { ok: false, row, error: `${sourceName(row)} has no live board connected yet.` };
  try {
    const board = await readBoard(row);
    return { ok: true, row, board: await withPromoLinks(board, promoScope) };
  } catch (error) {
    return { ok: false, row, error: message(error) };
  }
}

/** Promo code → the universal promo record (read at view time, never stored). */
async function withPromoLinks(board: LiveBoard, scope: { organizationId: string | null }): Promise<LiveBoard> {
  const links = await promosForCreativeCodes(board.promos.map((p) => p.code), scope).catch(() => new Map());
  if (!links.size) return board;
  return {
    ...board,
    promos: board.promos.map((p) => {
      const link = links.get(normalizeCode(p.code));
      return link ? { ...p, promoId: link.promoId, promoTitle: link.title, promoHref: link.href } : p;
    }),
  };
}

/** Today in Eastern time, YYYY-MM-DD. */
export function easternDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Saves each connected group's board (or totals) for today: the nightly snapshot the Brain learns from. */
export async function snapshotAll(now = new Date()): Promise<{ saved: string[]; failed: { id: string; error: string }[] }> {
  const rows = (await loadSources()).filter((row) => row.enabled && row.kind !== "none" && row.kind !== "trackasaurus");
  const day = easternDay(now);
  const saved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const row of rows) {
    try {
      let board: Prisma.InputJsonValue;
      let revenue: number;
      let orders: number;
      if (kindHasBoard(row.kind)) {
        const b = await fetchBoard(row);
        board = b as unknown as Prisma.InputJsonValue;
        revenue = b.revenue;
        orders = b.orders;
      } else {
        const g = await groupTotal(row, { allBoards: true });
        if (!g.ok) throw new Error(g.note || "No numbers.");
        board = { revenue: g.revenue, orders: g.orders };
        revenue = g.revenue;
        orders = g.orders;
      }
      const revenueCents = BigInt(Math.round(revenue * 100));
      await platformTx((tx) =>
        tx.liveOrderSnapshot.upsert({
          where: { sourceId_day: { sourceId: row.id, day } },
          create: { sourceId: row.id, day, orders, revenueCents, board },
          update: { orders, revenueCents, board, capturedAt: new Date() },
        }),
      );
      saved.push(row.id);
    } catch (error) {
      failed.push({ id: row.id, error: message(error) });
    }
  }
  return { saved, failed };
}
