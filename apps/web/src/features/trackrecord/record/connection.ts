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

/** Tab names of a spreadsheet (needs the service account). */
export async function sheetTabNames(sheetId: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const token = await googleToken(await loadConnection(), fetchImpl);
  if (!token) throw new Error("Listing tabs needs the Google service account (set up in the admin console). Type the tab names instead.");
  const response = await fetchImpl(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? "The service account cannot open this sheet. Share it with the account's email as Viewer." : `Google Sheets error ${response.status}`);
  const body = (await response.json()) as { sheets?: { properties?: { title?: string } }[] };
  return (body.sheets ?? []).map((s) => s.properties?.title ?? "").filter(Boolean);
}

/**
 * One tab's cells. With the service account: the Sheets API, unformatted (numbers as numbers, dates as serial
 * numbers). Without: the public CSV of a sheet shared "anyone with the link" (formatted text, read the same way).
 */
export async function sheetTabRows(sheetId: string, tab: string, token: string | null, fetchImpl: typeof fetch = fetch): Promise<unknown[][]> {
  if (token) {
    const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'`);
    const response = await fetchImpl(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000), cache: "no-store" },
    );
    if (response.ok) return (((await response.json()) as { values?: unknown[][] }).values ?? []) as unknown[][];
    if (response.status !== 403 && response.status !== 404) throw new Error(`Google Sheets error ${response.status} on tab "${tab}"`);
  }
  const response = await fetchImpl(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`, {
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
    redirect: "follow",
  });
  const text = await response.text();
  if (!response.ok || /^\s*<!DOCTYPE|<html/i.test(text)) {
    throw new Error(`Tab "${tab}" could not be read. Share the sheet "anyone with the link can view", or with the service account's email.`);
  }
  return parseCsv(text);
}

/** Minimal CSV reader (quoted fields, doubled quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}
