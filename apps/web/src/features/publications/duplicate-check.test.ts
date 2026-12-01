import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformTx } from "@pubcommand/db";
import { duplicateError } from "./quick-add";

/**
 * Manage's create forms (publishers, groups, brands, gurus) run the same duplicate check as Quick add: a new record
 * whose name or an alias matches an existing record's name or alias (normalized) is refused with an error naming
 * it. Creates everything it needs (no seed data).
 */
process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";

const suffix = randomBytes(4).toString("hex");
const ids = { publisher: "", other: "", guru: "", removed: "", brand: "" };

describe("Manage create duplicate check", () => {
  beforeAll(async () => {
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
    await platformTx(async (tx) => {
      ids.publisher = (await tx.ispyPublisher.create({ data: { name: `The Dup House ${suffix}`, aliases: [`DH Alias ${suffix}`], type: "COMPETITOR" } })).id;
      ids.other = (await tx.ispyPublisher.create({ data: { name: `Dup Other ${suffix}`, type: "COMPETITOR", feed: "HEALTH" } })).id;
      ids.guru = (await tx.ispyGuru.create({ data: { name: `Dup Guru ${suffix}`, aliases: [`DG ${suffix}`], publisherId: ids.publisher } })).id;
      ids.removed = (await tx.ispyGuru.create({ data: { name: `Gone Guru ${suffix}`, isIgnored: true } })).id;
      ids.brand = (await tx.ispyBrand.create({ data: { name: `Dup Brand ${suffix}`, publisherId: ids.publisher } })).id;
    });
  });

  afterAll(async () => {
    await platformTx(async (tx) => {
      await tx.ispyGuru.deleteMany({ where: { id: { in: [ids.guru, ids.removed] } } });
      await tx.ispyPublisher.deleteMany({ where: { id: { in: [ids.publisher, ids.other] } } });
    });
  });

  it("refuses a publisher by name or alias, in any feed, naming the existing one", async () => {
    expect(await duplicateError("publisher", [`dup house ${suffix}`])).toMatch(new RegExp(`The Dup House ${suffix}`));
    expect(await duplicateError("publisher", [`DH alias ${suffix}`])).toMatch(/also called/);
    expect(await duplicateError("publisher", [`Dup Other ${suffix}`])).toMatch(/already exists/);
    expect(await duplicateError("publisher", [`Brand New House ${suffix}`])).toBeNull();
  });

  it("refuses a guru when its name or an alias matches, removed gurus included", async () => {
    expect(await duplicateError("guru", [`New Name ${suffix}`, `dg ${suffix}`], { feed: "FINPUB" })).toMatch(new RegExp(`Dup Guru ${suffix}`));
    expect(await duplicateError("guru", [`Gone Guru ${suffix}`], { feed: "FINPUB" })).toMatch(/removed: restore it/);
    expect(await duplicateError("guru", [`Dup Guru ${suffix}`], { feed: "HEALTH" })).toBeNull();
  });

  it("refuses a brand within its publisher only", async () => {
    expect(await duplicateError("brand", [`Dup Brand ${suffix}`], { publisherId: ids.publisher })).toMatch(/brand/);
    expect(await duplicateError("brand", [`Dup Brand ${suffix}`], { publisherId: ids.other })).toBeNull();
  });
});
