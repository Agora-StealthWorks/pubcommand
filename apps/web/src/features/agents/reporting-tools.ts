import { appendPlatformAudit, platformTx } from "@pubcommand/db";
import { after } from "next/server";
import { effectiveMapping, SALES_FIELDS, type SalesMapping } from "../reporting/fields";
import { aovCents } from "../reporting/format";
import { readProgress } from "../reporting/history-tabs";
import { FILTER_KEYS, GROUPS, MARKETS, PUB_TYPES, captureStatus, parseView, salesBreakdown, salesReport } from "../reporting/queries";
import { captureDaily, checkSourceHeaders, clearHistory, DAILY_SOURCE, HISTORY_SOURCE, startHistoryImport, stepHistoryImport } from "../reporting/sync";
import { parseSpreadsheetId } from "../../../../../modules/promo-studio/sheets";
import type { AgentContext } from "./context";
import { ToolError, limit, oneOf, str, type Tool } from "./tool-kit";

/**
 * Reporting (Agora sales) for platform agents: read the report and the sources; at Platform Admin level also set
 * the sheet links, the column mapping, read the daily sheet now, and start, stop or clear the history import. The same
 * actions as Reporting → Sources in the console; each change needs a reason and is in the platform audit log.
 */

const platform = (ctx: AgentContext) => ctx.scope === "platform";
/** Platform-only tools; the level gate (tools.ts) checks the effect. */
const admin = (ctx: AgentContext) => ctx.scope === "platform";
const SOURCES = ["daily", "history", "pub_sizes"] as const;
const sourceId = (value: (typeof SOURCES)[number]) => (value === "daily" ? DAILY_SOURCE : value === "history" ? HISTORY_SOURCE : "pub_sizes");
const sheetLink = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const reasonArg = { reason: { type: "string", description: "Why (kept in the platform audit log)." } };
const sourceArg = { source: { type: "string", enum: SOURCES, description: "daily (wiped each morning, holds yesterday) or history (several sheets, every tab)." } };

function reasonOf(args: Record<string, unknown>): string {
  const reason = str(args, "reason", 500)?.trim();
  if (!reason || reason.length < 5) throw new ToolError("reason is required: say briefly why (it goes in the audit log).");
  return reason;
}

async function audit(ctx: AgentContext, action: string, targetId: string, metadata: Record<string, unknown>) {
  await appendPlatformAudit({ actorId: ctx.agent.userId, action: `agents.admin.reporting.${action}`, targetType: "report_source", targetId, metadata: { ...metadata, agent: ctx.agent.name, owner: ctx.agent.ownerUserId } as never });
}

function source(args: Record<string, unknown>) {
  const value = oneOf(args, "source", SOURCES);
  if (!value) throw new ToolError("source is required: daily or history.");
  return sourceId(value);
}

const usd = (cents: number) => Math.round(cents) / 100;

export const REPORTING_TOOLS: Tool[] = [
  {
    name: "reporting_status",
    title: "Reporting: sources and history import",
    description:
      "The Agora sales Reporting setup: the daily sheet and the history sheets (links, tab, on/off, status, last read, warnings), their column headers and mapping, the history import's per-tab progress (dates, rows, done), the last reads saved, and the range of sales saved.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    effect: "read",
    available: platform,
    run: async () => {
      const [sources, reads, saved] = await Promise.all([
        platformTx((tx) => tx.reportSource.findMany({ orderBy: { id: "asc" } })),
        platformTx((tx) => tx.salesCapture.findMany({ orderBy: { capturedAt: "desc" }, take: 15, select: { sourceId: true, capturedAt: true, dates: true, rowCount: true, orders: true, revenueCents: true, note: true, trigger: true } })),
        captureStatus(),
      ]);
      return {
        data: {
          sales_saved: { from: saved.firstDate, to: saved.lastDate, last_daily_read: saved.lastCapturedAt?.toISOString() ?? null },
          sources: sources.map((s) => ({
            source: s.id === DAILY_SOURCE ? "daily" : s.id === HISTORY_SOURCE ? "history" : s.id,
            sheets: (s.sheets.length ? s.sheets : s.spreadsheetId ? [s.spreadsheetId] : []).map(sheetLink),
            tab: s.tab || null,
            enabled: s.enabled,
            status: s.status.toLowerCase(),
            last_read: s.lastSyncAt?.toISOString() ?? null,
            problem_or_warning: s.lastError,
            headers: s.headers,
            mapping: effectiveMapping(s.mapping, s.headers),
            history_tabs: readProgress(s.progress)?.tabs.map((t) => ({ tab: t.label, dates: t.first ? `${t.first} – ${t.last}` : null, rows: t.saved, done: t.done })) ?? null,
          })),
          recent_reads: reads.map((r) => ({ source: r.sourceId === DAILY_SOURCE ? "daily" : "history", at: r.capturedAt.toISOString(), dates: r.dates, rows: r.rowCount, orders: r.orders, revenue_usd: usd(Number(r.revenueCents)), note: r.note, trigger: r.trigger })),
          mapping_fields: SALES_FIELDS.map((f) => ({ field: f.key, label: f.label })),
        },
      };
    },
  },
  {
    name: "reporting_sales",
    title: "Reporting: Agora sales",
    description:
      "Agora sales from Reporting, grouped by creative code (default), pub or affiliate, with orders, batch revenue (USD) and AOV, sorted on the server. Default range: yesterday (Eastern). Filters take lists of exact values. Give `breakdown` (a creative code, pub code or affiliate from the rows) to open one row: a creative code by IRIS Page 1, vendor and IRIS link; a pub by creative code; an affiliate by pub.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD (default yesterday)." },
        to: { type: "string", description: "YYYY-MM-DD (default = from)." },
        group: { type: "string", enum: GROUPS.map((g) => g.key) },
        pub_type: { type: "string", enum: PUB_TYPES.map((t) => t.key) },
        market: { type: "string", enum: MARKETS.map((m) => m.key), description: "all (default), financial or health: the affiliate's publisher in Publications." },
        affiliate: { type: "array", items: { type: "string" } },
        item_code: { type: "array", items: { type: "string" } },
        creative_code: { type: "array", items: { type: "string" } },
        channel_type: { type: "array", items: { type: "string" } },
        channel: { type: "array", items: { type: "string" } },
        vendor: { type: "array", items: { type: "string" } },
        sort: { type: "string", enum: ["revenue", "orders", "aov", "key", "pub", "mail"], description: "mail: earliest Monthly mail date (creative codes)." },
        dir: { type: "string", enum: ["desc", "asc"] },
        breakdown: { type: "string", description: "Open this row instead of listing rows." },
        limit: { type: "integer", minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
    effect: "read",
    available: platform,
    run: async (_ctx, args) => {
      const names: Record<string, string> = { aff: "affiliate", item: "item_code", cc: "creative_code", ct: "channel_type", ch: "channel", ven: "vendor" };
      const params: Record<string, string | string[] | undefined> = {
        from: str(args, "from", 10),
        to: str(args, "to", 10) ?? str(args, "from", 10),
        group: str(args, "group", 20),
        ptype: str(args, "pub_type", 20),
        mkt: str(args, "market", 20),
        sort: str(args, "sort", 20),
        dir: str(args, "dir", 4),
      };
      for (const f of FILTER_KEYS) {
        const value = args[names[f.key]!];
        if (value !== undefined && (!Array.isArray(value) || value.some((v) => typeof v !== "string"))) throw new ToolError(`${names[f.key]} must be a list of strings.`);
        if (Array.isArray(value)) params[f.key] = (value as string[]).slice(0, 200);
      }
      const view = parseView(params);
      const breakdown = str(args, "breakdown", 300);
      if (breakdown) {
        const rows = await salesBreakdown(view.filters, view.group, breakdown);
        return {
          data: {
            range: { from: view.filters.from, to: view.filters.to },
            group: view.group,
            row: breakdown,
            breakdown: rows.map((r) => ({
              ...(view.group === "creative" ? { iris_page_1: r.irisPage1, vendor: r.vendor, iris_link: r.irisLink } : { [view.group === "pub" ? "creative_code" : "pub"]: r.label }),
              orders: r.orders,
              revenue_usd: usd(r.revenueCents),
              aov_usd: aovCents(r.revenueCents, r.orders) == null ? null : usd(aovCents(r.revenueCents, r.orders)!),
            })),
          },
        };
      }
      const { rows, totals } = await salesReport(view);
      const take = limit(args, 50);
      return {
        data: {
          range: { from: view.filters.from, to: view.filters.to },
          group: view.group,
          pub_type: view.filters.ptype,
          market: view.filters.market,
          totals: { orders: totals.orders, revenue_usd: usd(totals.revenueCents), aov_usd: totals.orders ? usd(totals.revenueCents / totals.orders) : null, rows: totals.groups },
          rows: rows.slice(0, take).map((r) => ({
            [view.group === "creative" ? "creative_code" : view.group === "pub" ? "pub_code" : "affiliate"]: r.key,
            ...(view.group !== "affiliate" ? { pub: r.pub } : {}),
            ...(view.group === "creative" ? { mail_date: r.mailDate } : {}),
            orders: r.orders,
            revenue_usd: usd(r.revenueCents),
            aov_usd: r.orders ? usd(r.revenueCents / r.orders) : null,
          })),
          more: totals.groups > take,
        },
      };
    },
  },
  {
    name: "reporting_set_sheets",
    title: "Reporting: set the sheet links",
    description:
      "Set the Google Sheet(s) a Reporting source reads. daily: one link. history: every history sheet, in order (one per quarter or month: each export stops at 50,000 rows); replaces the list. Optional tab (daily: blank = first tab; history: blank = every tab) and enabled. The sheets must be shared 'anyone with the link can view' (or with the service account). Needs a reason.",
    inputSchema: {
      type: "object",
      properties: {
        ...sourceArg,
        links: { type: "array", items: { type: "string" }, description: "Google Sheets links or ids." },
        tab: { type: "string" },
        enabled: { type: "boolean" },
        ...reasonArg,
      },
      required: ["source", "links", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const id = source(args);
      const reason = reasonOf(args);
      const raw = args.links;
      if (!Array.isArray(raw) || !raw.length || raw.some((v) => typeof v !== "string")) throw new ToolError("links must be a list of Google Sheets links.");
      if (raw.length > 100) throw new ToolError("Up to 100 links.");
      const ids = (raw as string[]).map((l) => parseSpreadsheetId(l));
      const bad = (raw as string[]).filter((_, i) => !ids[i]);
      if (bad.length) throw new ToolError(`Not Google Sheets links: ${bad.slice(0, 3).join(", ")}`);
      const sheetIds = [...new Set(ids as string[])];
      if (id !== HISTORY_SOURCE && sheetIds.length > 1) throw new ToolError("The daily source takes one link.");
      const tab = str(args, "tab", 100)?.trim();
      if (tab && /[\u0000-\u001f]/.test(tab)) throw new ToolError("That tab name has characters Google does not allow.");
      const enabled = typeof args.enabled === "boolean" ? args.enabled : undefined;
      await platformTx((tx) =>
        tx.reportSource.update({
          where: { id },
          data: { spreadsheetId: sheetIds[0]!, sheets: id === HISTORY_SOURCE ? sheetIds : [], ...(tab !== undefined ? { tab } : {}), ...(enabled !== undefined ? { enabled } : {}), updatedById: ctx.agent.userId, lastHash: null },
        }),
      );
      await audit(ctx, "sheets_set", id, { reason, sheets: sheetIds.length, tab: tab ?? null, enabled: enabled ?? null });
      return { data: { source: id === DAILY_SOURCE ? "daily" : id === HISTORY_SOURCE ? "history" : id, sheets: sheetIds.length, message: id === HISTORY_SOURCE ? "Saved. Run reporting_history with action start to import." : "Saved." }, targetType: "report_source", targetId: id };
    },
  },
  {
    name: "reporting_read_headers",
    title: "Reporting: read column headers",
    description: "Read a source's header row (for history, its first sheet) and match columns to fields by name. Returns the headers and the mapping. Needs a reason.",
    inputSchema: { type: "object", properties: { ...sourceArg, ...reasonArg }, required: ["source", "reason"], additionalProperties: false },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const id = source(args);
      const reason = reasonOf(args);
      try {
        const { headers, mapping } = await checkSourceHeaders(id);
        await audit(ctx, "headers_read", id, { reason, columns: headers.length });
        return { data: { headers, mapping }, targetType: "report_source", targetId: id };
      } catch (error) {
        throw new ToolError(error instanceof Error ? error.message : "The sheet could not be read.");
      }
    },
  },
  {
    name: "reporting_set_mapping",
    title: "Reporting: set the column mapping",
    description:
      "Set which sheet column feeds each field (see reporting_status mapping_fields and headers). `mapping` is { field: header }; use \"\" for a field that is not in the sheet. Fields left out keep matching by name. Needs a reason.",
    inputSchema: { type: "object", properties: { ...sourceArg, mapping: { type: "object", additionalProperties: { type: "string" } }, ...reasonArg }, required: ["source", "mapping", "reason"], additionalProperties: false },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const id = source(args);
      const reason = reasonOf(args);
      const given = args.mapping;
      if (!given || typeof given !== "object" || Array.isArray(given)) throw new ToolError("mapping must be an object of { field: header }.");
      const row = await platformTx((tx) => tx.reportSource.findUniqueOrThrow({ where: { id } }));
      if (!row.headers.length) throw new ToolError("Read the headers first (reporting_read_headers).");
      const mapping: SalesMapping = {};
      for (const [field, header] of Object.entries(given as Record<string, unknown>)) {
        if (!SALES_FIELDS.some((f) => f.key === field)) throw new ToolError(`Unknown field "${field}". Fields: ${SALES_FIELDS.map((f) => f.key).join(", ")}.`);
        if (typeof header !== "string" || (header && !row.headers.includes(header))) throw new ToolError(`"${String(header)}" is not a column of the sheet. Columns: ${row.headers.join(", ")}.`);
        mapping[field as keyof SalesMapping] = header;
      }
      const merged = { ...((row.mapping as Record<string, string> | null) ?? {}), ...mapping };
      await platformTx((tx) => tx.reportSource.update({ where: { id }, data: { mapping: merged, updatedById: ctx.agent.userId, lastHash: null } }));
      await audit(ctx, "mapping_set", id, { reason, fields: Object.keys(mapping).length });
      return { data: { mapping: effectiveMapping(merged, row.headers), message: "Saved. The next read uses it." }, targetType: "report_source", targetId: id };
    },
  },
  {
    name: "reporting_read_daily_now",
    title: "Reporting: read the daily sheet now",
    description: "Read the daily sales sheet now and save the day it holds (an unchanged or empty sheet changes nothing). Needs a reason.",
    inputSchema: { type: "object", properties: { ...reasonArg }, required: ["reason"], additionalProperties: false },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const reason = reasonOf(args);
      const result = await captureDaily({ trigger: "manual" });
      await audit(ctx, "daily_read", DAILY_SOURCE, { reason, status: result.status, rows: result.rows });
      if (result.status === "FAILED") throw new ToolError(result.message);
      return { data: { status: result.status.toLowerCase(), rows: result.rows, dates: result.dates, message: result.message }, targetType: "report_source", targetId: DAILY_SOURCE };
    },
  },
  {
    name: "reporting_history",
    title: "Reporting: start, stop or clear the history import",
    description:
      "start: import every history sheet and every tab in each (first removes what an earlier history import saved, so nothing is counted twice); it carries on in the background; follow it with reporting_status. stop: stop a running import. clear: delete everything the history import saved and reset it (days from the daily sheet stay); needs confirm: true. Needs a reason.",
    inputSchema: {
      type: "object",
      properties: { action: { type: "string", enum: ["start", "stop", "clear"] }, confirm: { type: "boolean", description: "Required true for clear." }, ...reasonArg },
      required: ["action", "reason"],
      additionalProperties: false,
    },
    effect: "admin",
    available: admin,
    run: async (ctx, args) => {
      const action = oneOf(args, "action", ["start", "stop", "clear"] as const);
      const reason = reasonOf(args);
      if (action === "clear") {
        if (args.confirm !== true) throw new ToolError("Clearing deletes every history sale saved. Call again with confirm: true.");
        const cleared = await clearHistory();
        await audit(ctx, "history_cleared", HISTORY_SOURCE, { reason, ...cleared });
        return { data: { cleared_rows: cleared.rows, message: "History cleared. Days from the daily sheet were kept." }, targetType: "report_source", targetId: HISTORY_SOURCE };
      }
      if (action === "stop") {
        await platformTx((tx) => tx.reportSource.update({ where: { id: HISTORY_SOURCE }, data: { status: "IDLE", lastError: "Stopped by an AI agent." } }));
        await audit(ctx, "history_stopped", HISTORY_SOURCE, { reason });
        return { data: { message: "Stopped." }, targetType: "report_source", targetId: HISTORY_SOURCE };
      }
      if (action !== "start") throw new ToolError("action must be start, stop or clear.");
      let started: { sheets: number; tabs: number };
      try {
        started = await startHistoryImport();
      } catch (error) {
        throw new ToolError(error instanceof Error ? error.message : "The history import could not start.");
      }
      await audit(ctx, "history_started", HISTORY_SOURCE, { reason, ...started });
      // The 5-minute job carries it on; begin now so the first blocks land right away.
      after(() => stepHistoryImport({ budgetMs: 4 * 60_000 }).then(() => undefined));
      return { data: { ...started, message: "Started. It reads 25,000 rows at a time in the background; check reporting_status for each tab's progress." }, targetType: "report_source", targetId: HISTORY_SOURCE };
    },
  },
];
