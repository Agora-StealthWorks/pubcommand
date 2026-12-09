import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rawPrisma, tenantDb } from "@pubcommand/db";
import { RailwayClient } from "../domains/railway";
import {
  answersAsRooms,
  checkRoomDomain,
  cnameTarget,
  connectRoomDomain,
  isPrivateAddress,
  removeRoomDomain,
  roomDomainFor,
  roomsRailwayFromEnv,
  saveManualTarget,
} from "./room-address";

/**
 * Live Rooms → Room address against the local database: connect (Railway automatic and by hand),
 * the check that only passes when the domain answers as Webinar Rooms over HTTPS, and removal.
 * Creates its own organizations.
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { plan: "", org: "", other: "", brand: "", brand2: "", otherBrand: "" };
const host = `live-${suffix}.brand-test.com`;

const roomsAnswer = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
const publicIp = async () => [{ address: "93.184.216.34" }];

/** A Railway API that records calls and answers like Railway does. */
function fakeRailway(verified: boolean) {
  const calls: string[] = [];
  const domain = {
    id: "rw-dom-1",
    domain: host,
    status: {
      verified,
      certificateStatus: verified ? "CERTIFICATE_STATUS_TYPE_VALID" : "CERTIFICATE_STATUS_TYPE_UNSPECIFIED",
      certificateErrorMessage: null,
      verificationDnsHost: null,
      verificationToken: null,
      dnsRecords: [{ recordType: "DNS_RECORD_TYPE_CNAME", fqdn: host, hostlabel: "", zone: "brand-test.com", requiredValue: "abc123.up.railway.app", currentValue: "", status: verified ? "DNS_RECORD_STATUS_PROPAGATED" : "DNS_RECORD_STATUS_REQUIRES_UPDATE", purpose: "DNS_RECORD_PURPOSE_TRAFFIC_ROUTE" }],
    },
  };
  const client = new RailwayClient({
    token: "t",
    projectId: "p",
    serviceId: "s",
    environmentId: "e",
    targetPort: 3110,
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
      calls.push(JSON.stringify(body.variables));
      if (body.query.includes("customDomainAvailable")) return Response.json({ data: { customDomainAvailable: { available: true, message: "" } } });
      if (body.query.includes("customDomainCreate")) return Response.json({ data: { customDomainCreate: domain } });
      if (body.query.includes("customDomainDelete")) return Response.json({ data: { customDomainDelete: true } });
      return Response.json({ data: { customDomain: domain } });
    },
  });
  return { client, calls };
}

const base = { actorId: null as unknown as string, rootDomain: "pubcommand.com", reservedHosts: ["live.pubcommand.com", "watch.example.org"], takenHosts: [] as string[] };

describe("room address", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    const db = rawPrisma();
    const plan = await db.plan.create({ data: { key: `rad-${suffix}`, name: "Room address test", seatLimit: 5, monthlyPriceCents: 0 } });
    const org = await db.organization.create({ data: { name: `RAD ${suffix}`, slug: `rad-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const other = await db.organization.create({ data: { name: `RAD2 ${suffix}`, slug: `rad2-${suffix}`, planId: plan.id, seatLimit: 5 } });
    const brand = await db.brand.create({ data: { organizationId: org.id, name: "Address Brand", slug: `rad-${suffix}` } });
    const brand2 = await db.brand.create({ data: { organizationId: org.id, name: "Address Brand 2", slug: `rad-b-${suffix}` } });
    const otherBrand = await db.brand.create({ data: { organizationId: other.id, name: "Other Brand", slug: `rad2-${suffix}` } });
    Object.assign(ids, { plan: plan.id, org: org.id, other: other.id, brand: brand.id, brand2: brand2.id, otherBrand: otherBrand.id });
  });

  afterAll(async () => {
    await rawPrisma().organization.deleteMany({ where: { id: { in: [ids.org, ids.other] } } });
    await rawPrisma().plan.deleteMany({ where: { id: ids.plan } });
  });

  it("reads the Webinar Rooms Railway settings, defaulting to port 3110", () => {
    expect(roomsRailwayFromEnv({}).client).toBeNull();
    expect(roomsRailwayFromEnv({ RAILWAY_API_TOKEN: "x" }).missing).toEqual(["ROOMS_RAILWAY_PROJECT_ID", "ROOMS_RAILWAY_SERVICE_ID", "ROOMS_RAILWAY_ENVIRONMENT_ID"]);
    expect(roomsRailwayFromEnv({ RAILWAY_API_TOKEN: "x", ROOMS_RAILWAY_PROJECT_ID: "p", ROOMS_RAILWAY_SERVICE_ID: "s", ROOMS_RAILWAY_ENVIRONMENT_ID: "e" }).client).toBeInstanceOf(RailwayClient);
  });

  it("refuses PubCommand's own addresses, taken hosts and junk", async () => {
    const input = { ...base, organizationId: ids.org, brandId: ids.brand };
    expect(await connectRoomDomain(null, { ...input, input: "live.pubcommand.com" })).toMatchObject({ ok: false });
    expect(await connectRoomDomain(null, { ...input, input: "watch.example.org" })).toMatchObject({ ok: false });
    expect(await connectRoomDomain(null, { ...input, input: "app.pubcommand.com" })).toMatchObject({ ok: false });
    expect(await connectRoomDomain(null, { ...input, input: "not a domain" })).toMatchObject({ ok: false });
    expect(await connectRoomDomain(null, { ...input, input: "live.taken.com", takenHosts: ["live.taken.com"] })).toMatchObject({ ok: false });
    expect(await roomDomainFor(ids.org, ids.brand)).toBeNull();
  });

  it("adds the domain on Railway (port 3110), verifies only when it answers as Rooms, then removes it", async () => {
    const pending = fakeRailway(false);
    const result = await connectRoomDomain(pending.client, { ...base, organizationId: ids.org, brandId: ids.brand, input: `https://${host.toUpperCase()}/` });
    expect(result).toEqual({ ok: true, hostname: host, railway: "auto", warning: null });
    expect(pending.calls.some((c) => c.includes('"targetPort":3110'))).toBe(true);
    const row = await roomDomainFor(ids.org, ids.brand);
    expect(row).toMatchObject({ hostname: host, railwayDomainId: "rw-dom-1", status: "PENDING_DNS" });
    expect(cnameTarget(row!.records)).toBe("abc123.up.railway.app");

    // Another brand (any organization) cannot take the same host.
    expect(await connectRoomDomain(null, { ...base, organizationId: ids.other, brandId: ids.otherBrand, input: host })).toMatchObject({ ok: false });
    // One domain per brand.
    expect(await connectRoomDomain(null, { ...base, organizationId: ids.org, brandId: ids.brand, input: "live.second-test.com" })).toMatchObject({ ok: false });

    const notYet = await checkRoomDomain({ railway: pending.client, lookupAll: publicIp, fetch: async () => new Response("<html>", { status: 200 }) }, ids.org, ids.brand);
    expect(notYet).toMatchObject({ ok: true, verified: false, firstVerified: false });
    expect((await roomDomainFor(ids.org, ids.brand))?.verifiedAt).toBeNull();

    const ready = fakeRailway(true);
    const done = await checkRoomDomain({ railway: ready.client, lookupAll: publicIp, fetch: roomsAnswer }, ids.org, ids.brand);
    expect(done).toMatchObject({ ok: true, verified: true, status: "ACTIVE", firstVerified: true });
    const again = await checkRoomDomain({ railway: ready.client, lookupAll: publicIp, fetch: roomsAnswer }, ids.org, ids.brand);
    expect(again).toMatchObject({ verified: true, firstVerified: false });

    // Not visible to another organization.
    expect(await tenantDb(ids.other).roomsBrandDomain.count()).toBe(0);

    const removed = await removeRoomDomain(ready.client, ids.org, ids.brand);
    expect(removed).toEqual({ hostname: host, railwayNote: null });
    expect(ready.calls.some((c) => c.includes("rw-dom-1"))).toBe(true);
    expect(await roomDomainFor(ids.org, ids.brand)).toBeNull();
  });

  it("works by hand when Railway is not reachable: the admin saves the CNAME target", async () => {
    const manualHost = `rooms-${suffix}.manual-test.com`;
    const result = await connectRoomDomain(null, { ...base, organizationId: ids.org, brandId: ids.brand2, input: manualHost });
    expect(result).toEqual({ ok: true, hostname: manualHost, railway: "manual", warning: null });
    expect(await saveManualTarget(ids.org, ids.brand2, "nope")).toMatchObject({ ok: false });
    expect(await saveManualTarget(ids.org, ids.brand2, "xyz789.up.railway.app.")).toEqual({ ok: true, target: "xyz789.up.railway.app" });
    const pointed = await checkRoomDomain({ railway: null, lookupAll: publicIp, resolveCname: async () => ["xyz789.up.railway.app"], fetch: roomsAnswer }, ids.org, ids.brand2);
    expect(pointed).toMatchObject({ verified: true });
    expect((await roomDomainFor(ids.org, ids.brand2))?.records[0]).toMatchObject({ type: "CNAME", value: "xyz789.up.railway.app", ok: true });
    const removed = await removeRoomDomain(null, ids.org, ids.brand2);
    expect(removed.hostname).toBe(manualHost);
    expect(removed.railwayNote).toMatch(/platform admin/);
  });
});

describe("the HTTPS probe", () => {
  it("passes only for Webinar Rooms' 401 answer on a public address", async () => {
    expect(await answersAsRooms("live.brand.com", { lookupAll: publicIp, fetch: roomsAnswer })).toEqual({ ok: true, reason: null });
    expect((await answersAsRooms("live.brand.com", { lookupAll: publicIp, fetch: async () => new Response("{}", { status: 401 }) })).ok).toBe(false);
    expect((await answersAsRooms("live.brand.com", { lookupAll: publicIp, fetch: async () => { throw new TypeError("certificate"); } })).reason).toMatch(/certificate/);
    expect((await answersAsRooms("live.brand.com", { lookupAll: async () => [{ address: "10.0.0.5" }], fetch: roomsAnswer })).ok).toBe(false);
    expect((await answersAsRooms("live.brand.com", { lookupAll: async () => { throw new Error("ENOTFOUND"); }, fetch: roomsAnswer })).ok).toBe(false);
  });

  it("knows private addresses", () => {
    for (const a of ["10.1.2.3", "127.0.0.1", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1"]) expect(isPrivateAddress(a)).toBe(true);
    for (const a of ["93.184.216.34", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateAddress(a)).toBe(false);
  });
});
