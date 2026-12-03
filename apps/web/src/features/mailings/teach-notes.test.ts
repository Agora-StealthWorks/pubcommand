import { describe, expect, it } from "vitest";
import { benchmarksNote, listNote, publicationNote, quietNote, teachWindows, type TeachList, type TeachOffer, type TeachPublication, type TeachSend } from "./teach-notes";

const w = teachWindows("2026-12-07"); // a Monday

let n = 0;
const send = (over: Partial<TeachSend>): TeachSend => ({
  id: `s${(n += 1).toString().padStart(3, "0")}`,
  mailDate: "2026-11-20",
  subject: "A subject",
  listId: "L1",
  publicationId: "P1",
  sender: "Oxford Financial Group",
  market: "financial",
  campaignType: "Blast",
  listType: "FREE",
  mailed: 10_000,
  opens: 3_000,
  clicks: 200,
  revenueCents: 500_000,
  ...over,
});
const list: TeachList = { id: "L1", name: "Oxford Wealth", publicationId: "P1", publicationName: "The Oxford Letter", pubCode: "OXL", publisherName: "Oxford Financial Group", niche: "finance" };
const pub: TeachPublication = { id: "P1", name: "The Oxford Letter", code: "OXL", publisherName: "Oxford Financial Group", niche: "finance", recordNoteTitle: "The Oxford Letter (OXL)" };

describe("teach windows", () => {
  it("ends on the last Sunday at least 4 days back, 90 days each", () => {
    expect(w).toEqual({ end: "2026-11-29", start: "2026-09-01", priorEnd: "2026-08-31", priorStart: "2026-06-03" });
    expect(teachWindows("2026-12-04").end).toBe("2026-11-29"); // Friday − 4 = Monday → the Sunday before
  });
});

describe("list note", () => {
  const sends = [
    send({ subject: "Best {{firstName}} subject", clicks: 600, campaignType: "Blast" }),
    send({ subject: "Middle subject", clicks: 300, campaignType: "eLetter Issue", revenueCents: 100_000 }),
    send({ subject: "Tiny test", mailed: 500, opens: 400, clicks: 300, revenueCents: 0 }),
    send({ subject: "Older", mailDate: "2026-07-01", clicks: 100 }),
    send({ subject: "Other list", listId: "L2" }),
  ];
  const offers: TeachOffer[] = [
    { sendId: sends[0]!.id, offerCode: "OXL CHESS", codeKey: "OXLCHESS", owner: "Oxford Financial Group", revenueCents: 450_000 },
    { sendId: sends[1]!.id, offerCode: "PAR GOLD", codeKey: "PARGOLD", owner: "Paradigm Press", revenueCents: 100_000 },
  ];

  it("summarises the list's window against the 90 days before, with its best subjects and offers", () => {
    const note = listNote(list, sends, offers, new Map([["OXLCHESS", "Chess promo"]]), w, "Send results: The Oxford Letter (OXL)")!;
    expect(note).toMatchObject({ key: "mailings:list:L1", title: "Send results (list): Oxford Wealth (OXL)", folder: "Send results/Oxford Financial Group", niche: "finance" });
    // 3 sends in the window (the July send is the prior window; L2 is another list).
    expect(note.body).toContain("3 sends, 20,500 mailed");
    expect(note.body).toContain("| Blast |");
    expect(note.body).toContain("| eLetter Issue |");
    // Merge tags hidden; a send under 2,000 mailed never ranks.
    expect(note.body).toContain("| Best subject |");
    expect(note.body).not.toContain("Tiny test");
    expect(note.body.indexOf("Best subject")).toBeLessThan(note.body.indexOf("Middle subject"));
    // Offer fit: revenue per 1,000 mailed of the sends that carried the offer, promo title from the code record.
    expect(note.body).toContain("| OXL CHESS | Oxford Financial Group | Chess promo | 1 | $4,500 | $450 |");
    expect(note.body).toContain("[[Send results: The Oxford Letter (OXL)]]");
  });

  it("needs 3 sends in the window, and the same rows always give the same note", () => {
    expect(listNote(list, sends.slice(0, 2), offers, new Map(), w, null)).toBeNull();
    const a = listNote(list, sends, offers, new Map(), w, null)!;
    const b = listNote(list, [...sends].reverse(), [...offers].reverse(), new Map(), w, null)!;
    expect(a.body).toBe(b.body);
  });

  it("writes the publication and the market benchmarks", () => {
    const p = publicationNote(pub, [list], sends, w)!;
    expect(p).toMatchObject({ key: "mailings:publication:P1", title: "Send results (publication): The Oxford Letter (OXL)" });
    expect(p.body).toContain("| Oxford Wealth | 3 |");
    expect(p.body).toContain("[[The Oxford Letter (OXL)]]");
    const b = benchmarksNote("financial", sends, w)!;
    expect(b).toMatchObject({ key: "mailings:benchmarks:financial", niche: "finance" });
    expect(b.body).toContain("| Blast · FREE |");
    expect(benchmarksNote("health", sends, w)).toBeNull();
    // A quiet note has no dates, so it is written once and then left alone.
    const quiet = quietNote({ key: "mailings:list:L9", title: "Send results (list): Old", folder: "Send results/X", niche: "finance" }, w);
    expect(quiet.body).toContain("Fewer than 3 sends in the last 90 days");
    expect(quietNote({ key: "mailings:list:L9", title: "Send results (list): Old", folder: "Send results/X", niche: "finance" }, teachWindows("2027-03-01")).body).toBe(quiet.body);
    // Names are made safe for folders and [[links]].
    expect(listNote({ ...list, name: "Wealth / Daily #1 | Free" }, sends, offers, new Map(), w, null)!.title).toBe("Send results (list): Wealth - Daily -1 - Free (OXL)");
  });
});
