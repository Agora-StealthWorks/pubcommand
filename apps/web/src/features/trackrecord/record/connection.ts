/**
 * The shared Track Record connection (admin console): the Portfolio Tracker Airtable every publication can be
 * assigned to, and the Google service account that reads private sheets. Secrets are encrypted with AUTH_SECRET
 * and never leave the server.
 */
import { createSign } from "node:crypto";
import { rawPrisma } from "@pubcommand/db";
import { decryptSecret, parseAirtableUrl } from "../../../../../../modules/performance/sources";
import { pubCodesFromPortfolios, type AirtableRecord } from "../../../../../../modules/performance/record-airtable";

export type ConnectionRow = NonNullable<Awaited<ReturnType<ReturnType<typeof rawPrisma>["trackRecordConnection"]["findUnique"]>>>;
export type PubCode = { code: string; portfolios: string[] };

/** Table ids of the Portfolio Tracker base. Each can be changed in the console. */
export const DEFAULT_TABLES = { portfolios: "Portfolios", positions: "Positions", trades: "Trades" };

export async function loadConnection(): Promise<ConnectionRow | null> {
  return rawPrisma().trackRecordConnection.findUnique({ where: { id: "default" } });
}

/** An Airtable base id from a link (airtable.com/app…/…) or a bare id. */
export function parseAirtableBase(text: string): string | null {
  const trimmed = text.trim();
  if (/^app[A-Za-z0-9]{14}$/.test(trimmed)) return trimmed;
  return parseAirtableUrl(trimmed)?.baseId ?? null;
}

export function authSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

export function connectionPubCodes(row: ConnectionRow | null): PubCode[] {
  return Array.isArray(row?.pubCodes) ? (row.pubCodes as PubCode[]) : [];
}

// ----------------------------------------------------------------------------- Airtable

export type AirtableAccess = { base: string; token: string; tables: typeof DEFAULT_TABLES };

export function airtableAccess(row: ConnectionRow | null): AirtableAccess | null {
  if (!row?.airtableBase || !row.airtableTokenEnc) return null;
  try {
    return {
      base: row.airtableBase,
      token: decryptSecret(row.airtableTokenEnc, authSecret()),
      tables: { portfolios: row.portfoliosTable || DEFAULT_TABLES.portfolios, positions: row.positionsTable || DEFAULT_TABLES.positions, trades: row.tradesTable || DEFAULT_TABLES.trades },
    };
  } catch {
    return null;
  }
}

/** Every record of a table (100 per page), optionally filtered by an Airtable formula. */
export async function airtableRecords(access: AirtableAccess, table: string, formula?: string, fetchImpl: typeof fetch = fetch): Promise<AirtableRecord[]> {
  const records: AirtableRecord[] = [];
  let offset: string | undefined;
  for (let page = 0; page < 500; page++) {
    const params = new URLSearchParams({ pageSize: "100" });
    if (formula) params.set("filterByFormula", formula);
    if (offset) params.set("offset", offset);
    const response = await fetchImpl(`https://api.airtable.com/v0/${encodeURIComponent(access.base)}/${encodeURIComponent(table)}?${params}`, {
      headers: { Authorization: `Bearer ${access.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Airtable ${table}: ${response.status === 401 || response.status === 403 ? "the token was refused" : `error ${response.status}`}`);
    const body = (await response.json()) as { records?: AirtableRecord[]; offset?: string };
    records.push(...(body.records ?? []));
    offset = body.offset;
    if (!offset) break;
  }
  return records;
}

/** Text for an Airtable formula string literal. */
export function formulaText(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Read the Portfolios table and store the Pub Codes found, so publication settings can offer them. */
export async function refreshPubCodes(fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; message: string; codes: PubCode[] }> {
  const row = await loadConnection();
  const access = airtableAccess(row);
  if (!access) return { ok: false, message: "Add the Airtable base and token first.", codes: [] };
  try {
    const codes = pubCodesFromPortfolios(await airtableRecords(access, access.tables.portfolios, undefined, fetchImpl));
    await rawPrisma().trackRecordConnection.update({ where: { id: "default" }, data: { pubCodes: codes, checkedAt: new Date(), checkOk: true, checkMessage: `${codes.length} Pub Codes found` } });
    return { ok: true, message: `${codes.length} Pub Codes found.`, codes };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Airtable could not be read.";
    await rawPrisma().trackRecordConnection.update({ where: { id: "default" }, data: { checkedAt: new Date(), checkOk: false, checkMessage: message } });
    return { ok: false, message, codes: [] };
  }
}

// ----------------------------------------------------------------------------- Google Sheets

type ServiceAccount = { client_email: string; private_key: string };

export function parseServiceAccount(json: string): ServiceAccount | null {
  try {
    const value = JSON.parse(json) as Partial<ServiceAccount>;
    if (typeof value.client_email !== "string" || typeof value.private_key !== "string") return null;
    return { client_email: value.client_email, private_key: value.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

let cachedToken: { email: string; token: string; expires: number } | null = null;

/** A Sheets read-only access token for the shared service account, or null when none is set up. */
export async function googleToken(row: ConnectionRow | null, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  if (!row?.googleKeyEnc) return null;
  let account: ServiceAccount | null = null;
  try {
    account = parseServiceAccount(decryptSecret(row.googleKeyEnc, authSecret()));
  } catch {
    return null;
  }
  if (!account) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.email === account.client_email && cachedToken.expires - 60 > now) return cachedToken.token;
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(account.private_key).toString("base64url");
  const response = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Google refused the service account key.");
  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Google returned no access token.");
  cachedToken = { email: account.client_email, token: body.access_token, expires: now + (body.expires_in ?? 3600) };
  return body.access_token;
}

// ----------------------------------------------------------------------------- whole spreadsheets

export type SheetTabRows = { name: string; rows: unknown[][] };

const MAX_XLSX_BYTES = 40 * 1024 * 1024;

/** An ExcelJS cell value as a plain value: formulas give their result, rich text and links their text. */
export function excelCellValue(value: unknown): unknown {
  if (value == null) return null;
  if (value instanceof Date || typeof value !== "object") return value;
  const v = value as { result?: unknown; richText?: { text?: string }[]; text?: unknown; error?: unknown };
  if ("result" in v) return excelCellValue(v.result);
  if (Array.isArray(v.richText)) return v.richText.map((part) => part.text ?? "").join("");
  if ("text" in v) return excelCellValue(v.text);
  return null;
}

/**
 * Every tab of a spreadsheet with its cells. With the shared service account: the Sheets API (tab names, then all
 * tabs in one call, unformatted). Without it, or when the account cannot open the sheet: the .xlsx download of a
 * sheet shared "anyone with the link can view", which carries real numbers and dates.
 */
export async function sheetWorkbook(sheetId: string, token: string | null, fetchImpl: typeof fetch = fetch): Promise<SheetTabRows[]> {
  if (token) {
    const meta = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (meta.ok) {
      const names = (((await meta.json()) as { sheets?: { properties?: { title?: string } }[] }).sheets ?? []).map((s) => s.properties?.title ?? "").filter(Boolean);
      if (!names.length) return [];
      const params = new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER" });
      for (const name of names) params.append("ranges", `'${name.replace(/'/g, "''")}'`);
      const values = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchGet?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(60_000),
        cache: "no-store",
      });
      if (!values.ok) throw new Error(`Google Sheets error ${values.status} reading the tabs`);
      const ranges = ((await values.json()) as { valueRanges?: { values?: unknown[][] }[] }).valueRanges ?? [];
      return names.map((name, i) => ({ name, rows: (ranges[i]?.values ?? []) as unknown[][] }));
    }
    if (meta.status !== 403 && meta.status !== 404) throw new Error(`Google Sheets error ${meta.status}`);
  }
  const response = await fetchImpl(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx`, {
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
    redirect: "follow",
  });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || type.includes("text/html")) {
    throw new Error(
      token
        ? "The sheet could not be opened. Share it as Viewer with the service account's email, or set it to \"anyone with the link can view\"."
        : "The sheet could not be opened. Set it to \"anyone with the link can view\" (or PubCommand staff can add a service account to read private sheets).",
    );
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_XLSX_BYTES) throw new Error("The sheet is too large to read (over 40 MB).");
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  return workbook.worksheets.map((sheet) => {
    const rows: unknown[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      rows[rowNumber - 1] = values.map(excelCellValue);
    });
    return { name: sheet.name, rows: Array.from(rows, (r) => r ?? []) };
  });
}
