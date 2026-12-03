import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentContext } from "./context";
import { ToolError } from "./tool-kit";
import { toolOffered } from "./tools";

/** promo_dedupe: admin-only, dry run returns the plan with its hash, apply refuses a stale hash. The dedupe itself is mocked. */
const planDedupe = vi.fn();
const applyDedupe = vi.fn();
const appendPlatformAudit = vi.fn();
vi.mock("../promo-model/dedupe", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  planDedupe: (...a: unknown[]) => planDedupe(...a),
  applyDedupe: (...a: unknown[]) => applyDedupe(...a),
}));
vi.mock("@pubcommand/db", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), appendPlatformAudit: (...a: unknown[]) => appendPlatformAudit(...a) }));

const { PROMO_DEDUPE_TOOLS } = await import("./promo-dedupe-tool");
const tool = PROMO_DEDUPE_TOOLS.find((t) => t.name === "promo_dedupe")!;
const ctx = (allowAdminActions: boolean, scope: "platform" | "organization" = "platform") =>
  ({ scope, allowAdminActions, level: allowAdminActions ? "platform_admin" : "platform_viewer", effects: allowAdminActions ? ["read", "write", "delete", "admin"] : ["read"], agent: { id: "a", name: "Agent", platform: "claude", userId: "u", ownerUserId: "o" } }) as unknown as AgentContext;
const place = { orgId: "c", org: "pubcommand-console", brandId: "b", brand: "Console" };
const plan = { createdAt: "", consoleOrgId: "c", ownerOrgId: "o", counts: { set_ownership: 1 }, lines: [{ action: "set_ownership", promoId: "p", title: "T", from: place, to: null, winnerId: null, rule: "market_publisher", ownership: "external" }], hash: "abc123" };

describe("promo_dedupe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    planDedupe.mockResolvedValue(plan);
    applyDedupe.mockResolvedValue({ done: { set_ownership: 1 }, skipped: 0, failed: 0, errors: [], conflicts: [] });
  });

  it("is only for platform agents that can make admin changes", async () => {
    expect(tool.effect).not.toBe("read");
    expect(toolOffered(ctx(false), tool)).toBe(false);
    expect(toolOffered(ctx(true, "organization"), tool)).toBe(false);
    expect(toolOffered(ctx(true), tool)).toBe(true);
    await expect(tool.run(ctx(false), { mode: "dry_run", reason: "cleanup run" })).rejects.toBeInstanceOf(ToolError);
  });

  it("dry run returns the plan and hash, audited, without applying", async () => {
    const out = (await tool.run(ctx(true), { mode: "dry_run", reason: "cleanup run" })).data as { plan_hash: string; counts: unknown; lines: unknown[] };
    expect(out.plan_hash).toBe("abc123");
    expect(out.lines).toHaveLength(1);
    expect(applyDedupe).not.toHaveBeenCalled();
    expect(appendPlatformAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "promo.dedupe_planned" }));
  });

  it("apply needs the dry run's hash and re-checks it", async () => {
    await expect(tool.run(ctx(true), { mode: "apply", reason: "cleanup run" })).rejects.toThrow(/plan_hash is required/);
    await expect(tool.run(ctx(true), { mode: "apply", reason: "cleanup run", plan_hash: "stale" })).rejects.toThrow(/plan changed/);
    expect(applyDedupe).not.toHaveBeenCalled();
    const out = (await tool.run(ctx(true), { mode: "apply", reason: "cleanup run", plan_hash: "ABC123" })).data as { done: unknown };
    expect(out.done).toEqual({ set_ownership: 1 });
    expect(applyDedupe).toHaveBeenCalledWith(plan, expect.objectContaining({ actorId: "u", reason: "cleanup run" }));
    expect(planDedupe).toHaveBeenCalledWith({ consoleAndOwnerOnly: true, judge: null });
    expect(appendPlatformAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "promo.dedupe_applied" }));
  });
});
