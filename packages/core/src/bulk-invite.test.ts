import { describe, expect, it } from "vitest";
import { BULK_INVITE_MAX, bulkInviteSummary, matchInviteRole, parseBulkInvites } from "./bulk-invite";

describe("parseBulkInvites", () => {
  it("reads one per line, commas, semicolons, tabs and spaces", () => {
    const parsed = parseBulkInvites("a@x.com\nB@X.com, c@x.com; d@x.com\te@x.com f@x.com\n\n");
    expect(parsed.entries.map((entry) => entry.email)).toEqual(["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com", "f@x.com"]);
    expect(parsed.entries.every((entry) => entry.role === null)).toBe(true);
  });

  it("takes a role written on the line for every email on that line", () => {
    const parsed = parseBulkInvites("pat@x.com, Editor\nsam@x.com, lee@x.com, Super admin\nkim@x.com");
    expect(parsed.entries).toEqual([
      { email: "pat@x.com", role: "Editor" },
      { email: "sam@x.com", role: "Super admin" },
      { email: "lee@x.com", role: "Super admin" },
      { email: "kim@x.com", role: null },
    ]);
  });

  it("reads Name <email> and mailto:, and reports bad addresses and repeats", () => {
    const parsed = parseBulkInvites("Jeff Schriefer <JS@Agora.com>, mailto:m@x.com\nnot@valid, a@x.com\na@x.com");
    expect(parsed.entries.map((entry) => entry.email)).toEqual(["js@agora.com", "m@x.com", "a@x.com"]);
    expect(parsed.invalid).toEqual(["not@valid"]);
    expect(parsed.duplicates).toEqual(["a@x.com"]);
  });

  it("reads a role after a space, and never takes a name before an address as a role", () => {
    expect(parseBulkInvites("pat@x.com Editor").entries).toEqual([{ email: "pat@x.com", role: "Editor" }]);
    expect(parseBulkInvites("Lee, Pat <pat@x.com>").entries).toEqual([{ email: "pat@x.com", role: null }]);
    expect(parseBulkInvites("Pat Lee <pat@x.com>, Admin").entries).toEqual([{ email: "pat@x.com", role: "Admin" }]);
    expect(parseBulkInvites("Pat Lee <pat@x.com> Read only").entries).toEqual([{ email: "pat@x.com", role: "Read only" }]);
  });

  it("keeps typed role text short", () => {
    const parsed = parseBulkInvites(`a@x.com, ${"x".repeat(100)}`);
    expect(parsed.entries[0]!.role!.length).toBeLessThanOrEqual(40);
  });

  it("keeps at most the limit", () => {
    const text = Array.from({ length: BULK_INVITE_MAX + 3 }, (_, i) => `p${i}@x.com`).join("\n");
    const parsed = parseBulkInvites(text);
    expect(parsed.entries).toHaveLength(BULK_INVITE_MAX);
    expect(parsed.truncated).toBe(3);
  });
});

describe("matchInviteRole", () => {
  const roles = [
    { id: "r1", name: "Admin", slug: "admin" },
    { id: "r2", name: "Super admin", slug: "SUPER_ADMIN" },
    { id: "r3", name: "Read-only user", slug: "user" },
  ];
  it("matches by name, slug or id, ignoring case and punctuation", () => {
    expect(matchInviteRole("admin", roles)?.id).toBe("r1");
    expect(matchInviteRole("super_admin", roles)?.id).toBe("r2");
    expect(matchInviteRole("READ ONLY USER", roles)?.id).toBe("r3");
    expect(matchInviteRole("user", roles)?.id).toBe("r3");
    expect(matchInviteRole("r2", roles)?.id).toBe("r2");
    expect(matchInviteRole("owner", roles)).toBeNull();
    expect(matchInviteRole("  ", roles)).toBeNull();
  });
});

describe("bulkInviteSummary", () => {
  const clean = { invalid: [], duplicates: [], truncated: 0 };
  it("names who was invited, updated and why others were not", () => {
    const summary = bulkInviteSummary(
      [
        { email: "a@x.com", result: "invited", emailed: "sent" },
        { email: "b@x.com", result: "invited", emailed: "failed" },
        { email: "c@x.com", result: "updated" },
        { email: "d@x.com", result: "skipped", reason: "Already a member" },
        { email: "e@x.com", result: "skipped", reason: "Already a member" },
      ],
      { ...clean, invalid: ["bad@"] },
    );
    expect(summary.notice).toBe("Invited 2 people (a@x.com, b@x.com). Updated 1 existing member (c@x.com). The invite email could not be sent to b@x.com.");
    expect(summary.error).toBe("Not invited. Already a member: d@x.com, e@x.com. Not a valid email: bad@.");
  });

  it("reports repeats and keeps the message short", () => {
    const outcomes = Array.from({ length: 50 }, (_, i) => ({ email: `p${i}@x.com`, result: "skipped" as const, reason: `No role called "${"r".repeat(30)}${i}"` }));
    const summary = bulkInviteSummary(outcomes, { invalid: [], duplicates: ["a@x.com"], truncated: 0 });
    expect(summary.notice).toContain("Listed twice (invited once): a@x.com.");
    expect(summary.error!.length).toBeLessThanOrEqual(1500);
  });

  it("asks for an email when the list is empty", () => {
    expect(bulkInviteSummary([], clean)).toEqual({ notice: "", error: "Enter at least one email address." });
  });
});
