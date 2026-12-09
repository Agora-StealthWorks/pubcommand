import { describe, expect, it } from "vitest";
import { badgeApiBody, badgeAudit, badgeColor, badgeRuleSummary, channelLabel, chatInitials, chatLogView, logChannels, memberIdsOf, messageBadges, messageTag, parseBadgeForm, roomsImageUrl } from "./badges";
import { parseRoomForm } from "./rooms";

function form(values: Record<string, string | string[]>) {
  return {
    get: (key: string) => {
      const v = values[key];
      return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
    },
    getAll: (key: string) => {
      const v = values[key];
      return v === undefined ? [] : Array.isArray(v) ? v : [v];
    },
  };
}

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";
const allowed = { publicationIds: ["p1", "p2"], memberIds: [M1] };

describe("badge form", () => {
  const base = { name: "Alpha member", color: "#1F2A44", icon: "⭐", rule: "PRODUCT", publicationIds: ["p1"], showInChat: "on", sortOrder: "2" };
  it("reads a product badge, with only the picked rule's list", () => {
    const parsed = parseBadgeForm(form({ ...base, memberIds: [M1] }), allowed);
    expect(parsed).toEqual({ ok: true, values: { name: "Alpha member", color: "#1f2a44", icon: "⭐", rule: "PRODUCT", publicationIds: ["p1"], memberIds: [], showInChat: true, sortOrder: 2 } });
  });
  it("keeps to the brand's publications and members", () => {
    expect(parseBadgeForm(form({ ...base, publicationIds: ["p9"] }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, publicationIds: [] }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, rule: "MANUAL", memberIds: [M2] }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, rule: "MANUAL", memberIds: [M1] }), allowed)).toMatchObject({ ok: true, values: { memberIds: [M1], publicationIds: [] } });
    expect(parseBadgeForm(form({ ...base, rule: "PAID" }), allowed)).toMatchObject({ ok: true, values: { rule: "PAID", publicationIds: [], memberIds: [] } });
  });
  it("checks the name, color, icon, rule and order", () => {
    expect(parseBadgeForm(form({ ...base, name: "" }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, name: "x".repeat(25) }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, color: "red" }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, icon: "⭐".repeat(9) }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, rule: "VIP" }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, sortOrder: "1001" }), allowed).ok).toBe(false);
    expect(parseBadgeForm(form({ ...base, showInChat: "" }), allowed)).toMatchObject({ ok: true, values: { showInChat: false } });
  });
  it("leaves empty parts out of a new badge, and sends every part of a change (never null)", () => {
    const values = { name: "VIP", color: "#c49a4e", icon: "", rule: "PAID" as const, publicationIds: [], memberIds: [], showInChat: true, sortOrder: 0 };
    expect(badgeApiBody(values, "create")).toEqual({ name: "VIP", color: "#c49a4e", rule: "PAID", showInChat: true, sortOrder: 0 });
    expect(badgeApiBody(values, "update")).toEqual({ name: "VIP", color: "#c49a4e", rule: "PAID", showInChat: true, sortOrder: 0, icon: "", publicationIds: [], memberIds: [] });
    expect(Object.values(badgeApiBody(values, "update"))).not.toContain(null);
  });
  it("audits counts, never member ids", () => {
    const meta = badgeAudit({ name: "VIP", color: "#c49a4e", icon: "", rule: "MANUAL", publicationIds: [], memberIds: [M1, M2], showInChat: true, sortOrder: 0 });
    expect(meta).toEqual({ rule: "MANUAL", publications: 0, members: 2, showInChat: true });
    expect(JSON.stringify(meta)).not.toContain(M1);
  });
  it("normalizes colors and member ids, and says who gets a badge", () => {
    expect(badgeColor("abc")).toBe("#aabbcc");
    expect(badgeColor("#12345")).toBeNull();
    expect(memberIdsOf([M1, "nope", "1; drop"])).toEqual([M1]);
    const name = (id: string) => (id === "p1" ? "Alpha" : null);
    expect(badgeRuleSummary({ rule: "PRODUCT", publicationIds: ["p1", "gone"], memberIds: [] }, name)).toBe("Owners of Alpha (+1 no longer in Publication Setup)");
    expect(badgeRuleSummary({ rule: "MANUAL", publicationIds: [], memberIds: [M1] }, name)).toBe("1 member given it by hand");
    expect(badgeRuleSummary({ rule: "PAID", publicationIds: [], memberIds: [] }, name)).toBe("Every paying member");
  });
});

describe("chat log", () => {
  const msg = (id: string, channelId: string, createdAt: string) => ({ id, channelId, createdAt });
  it("lists the room's channels, event chats and the moderator chat", () => {
    const logs = logChannels([{ id: "c1", name: "General" }], [{ id: "e1", name: "Jan 5 show" }], [msg("m1", "c1", "1"), msg("m2", "s1", "2"), msg("m3", "e1", "3")]);
    expect(logs.map((c) => [c.id, channelLabel(c)])).toEqual([
      ["c1", "General"],
      ["e1", "Jan 5 show"],
      ["s1", "Moderator chat"],
    ]);
    expect(channelLabel({ name: "Moderators", kind: "STAFF" })).toBe("Moderator chat");
  });
  it("shows one channel oldest first, with its pinned message", () => {
    const messages = [msg("b", "c1", "2026-12-09T10:02:00Z"), msg("x", "c2", "2026-12-09T10:01:30Z"), msg("a", "c1", "2026-12-09T10:01:00Z")];
    const view = chatLogView(messages, { id: "c1", name: "General", pinnedMessageId: "a" });
    expect(view.messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(view.pinned?.id).toBe("a");
    expect(chatLogView(messages, { id: "c1", name: "General", pinnedMessageId: "gone" }).pinned).toBeNull();
  });
  it("labels and badges a message like the room chat", () => {
    expect(messageTag({ role: "HOST", roleLabel: "Publisher" })).toBe("Publisher");
    expect(messageTag({ role: "EXPERT" })).toBe("Guest expert");
    expect(messageTag({ staff: true })).toBe("Host");
    expect(messageTag({})).toBeNull();
    const badges = [
      { id: "b1", showInChat: true },
      { id: "b2", showInChat: false },
    ];
    expect(messageBadges(["b2", "gone", "b1"], badges).map((b) => b.id)).toEqual(["b1"]);
    expect(chatInitials("Jane van Doe")).toBe("JV");
    expect(chatInitials("")).toBe("?");
    expect(roomsImageUrl("/avatars/a.png", "https://watch.example.org")).toBe("https://watch.example.org/live/avatars/a.png");
    expect(roomsImageUrl("javascript:alert(1)", "https://watch.example.org")).toBeNull();
  });
});

describe("room question box", () => {
  const base = { title: "2027 Outlook", sidebar: "QA" };
  const rooms = { streamIds: [] as string[] };
  it("sends the title and line when the form has them, empty to go back to the defaults", () => {
    expect(parseRoomForm(form({ ...base, questionTitle: " Ask Tim ", questionText: "" }), rooms)).toMatchObject({ ok: true, values: { questionTitle: "Ask Tim", questionText: "" } });
    const without = parseRoomForm(form(base), rooms);
    expect(without.ok && ("questionTitle" in without.values || "questionText" in without.values)).toBe(false);
    expect(parseRoomForm(form({ ...base, questionTitle: "x".repeat(90) }), rooms)).toMatchObject({ ok: true, values: { questionTitle: "x".repeat(80) } });
  });
});
