import { changeOrganizationSlug, platformTx } from "@pubcommand/db";
import { describe, expect, it, vi } from "vitest";

describe("console workspace (database)", () => {
  it("is still found after its slug was changed, and its slug cannot be changed through the app", async () => {
    // A fresh database has no plan, and the console workspace is created on one.
    await platformTx(async (tx) => {
      if (!(await tx.plan.count())) await tx.plan.create({ data: { key: `console-test-${Date.now()}`, name: "Console workspace test", seatLimit: 5, monthlyPriceCents: 0 } });
    });
    const { CONSOLE_ORG_SLUG, ensureConsoleOrganization } = await import("@/lib/console-workspace");
    const id = await ensureConsoleOrganization();
    // What happened in production on 2026-11-30: the console workspace got another slug.
    await platformTx(async (tx) => {
      await tx.organization.update({ where: { id }, data: { slug: "renamed-console-test" } });
      await tx.organizationSlugHistory.create({ data: { organizationId: id, slug: CONSOLE_ORG_SLUG } });
    });
    try {
      vi.resetModules(); // a fresh process: no cached id
      const fresh = await import("@/lib/console-workspace");
      await expect(fresh.ensureConsoleOrganization()).resolves.toBe(id);
      await expect(changeOrganizationSlug(id, "another-console-slug")).rejects.toThrow("cannot be changed");
    } finally {
      await platformTx(async (tx) => {
        await tx.organizationSlugHistory.deleteMany({ where: { slug: CONSOLE_ORG_SLUG } });
        await tx.organization.update({ where: { id }, data: { slug: CONSOLE_ORG_SLUG } });
      });
    }
    await expect(changeOrganizationSlug(id, "another-console-slug")).rejects.toThrow("cannot be changed");
  });
});
