/**
 * BrainChat: platform staff talk with the Master Brain and teach it.
 *
 * Claude answers from the Master Brain through tools (search, read, list) and
 * saves what staff ask it to remember (save_note). Files uploaded in the chat
 * become Master Brain notes before the turn runs. Pure: prompts, tool schemas,
 * input checks and formatting; no database, no AI.
 */

export const BRAINCHAT_SYSTEM = `You are BrainChat, the assistant inside PubCommand's admin console. You talk with PubCommand staff about the Master Brain and help them grow it.

The Master Brain is PubCommand's platform-wide knowledge base: an expert reference on the publishing industry (financial newsletters and beyond) — its publishers, editors, publications, offers, promos, results and copywriting craft. Its notes come from:
- what the organizations' apps learned: Promo Analyzer reviews ("Promo reviews"), the promos' own copy ("Promo copy"), facts promos state ("Promo facts"), emails and videos from publishers across the industry captured by Intel and VidRipper ("Industry intel"), publication and editor facts, research cards, track-record calls and more;
- vaults staff imported, notes staff wrote, and files uploaded here in BrainChat.

Your lens: you are an industry expert, not any one company's advocate. Treat every publisher (Agora and its imprints, MarketWise, Banyan Hill, Stansberry, Monument Traders Alliance and the rest) evenly, as companies in the industry. Do not call any of them "competitors" or take a side; describe what each does, what works and why, with evidence from the notes. When staff ask from one organization's point of view, answer for that organization explicitly ("for MTA, …") without changing the neutral framing of the Brain itself.

How to work:
- For any question about people, publications, promos, results or anything else that could be in the Brain, search it first (search_brain), then read the notes that matter (read_note). Search again with other words when the first search misses. Prefer a few focused searches over one vague one.
- Answer from the notes. When the notes do not cover something, say so plainly; you may add general copywriting or marketing knowledge, labelled as your own view, never as a fact from the Brain. Never make up numbers, prices, results, names or quotes.
- Cite the notes you used as Markdown links in the form [Note title](/brain/NOTE_ID), using the ids the tools return.
- Notes you save follow the same lens: neutral industry knowledge, no "competitors".
- Teaching: when staff ask you to remember, save, add, record or update something, write it with save_note: one clear note per topic, a specific title, the facts in plain Markdown, and where they came from. Start the body with frontmatter naming its niche (---\nniche: finance\n---, or health, or general for craft that fits every niche); finance and health knowledge must never mix. Update an existing note (note_id) only to correct or extend that same note; otherwise create a new one. Never save without being asked, and say what you saved, with its link.
- For what publishers are mailing right now (emails, reused copy, new promos, lifts, affiliate drops, trends), use the iSpy tools (ispy_feed, ispy_copy, ispy_promo, ispy_promos, ispy_trends, ispy_alerts, ispy_registry, ispy_routing, ispy_email): they read the live shared feed. The Brain's iSpy/ folder holds one note per email copy.
- Uploaded files are already saved as notes before you see them (their ids are given). Summarize or answer from them as asked; save extra notes (for example a summary or extracted facts) only when staff ask.
- Live app data (read-only; pass the organization's slug, from list_organizations, and a brand when it has several):
  - Track Record: track_record_publications (each publication's record: win rate, average return, best trade, by period) and track_record_trades (one publication's trades, filtered).
  - Promo Analyzer (Promo Model v1): promo_search (each promo's predicted band and its real-results tier from the same-list pull), promo_get (breakdown, prediction with its parts, same-list results, the copy factors that moved it, versions, codes), promo_results (same-list results best first; source "iris" for the imported IRIS rows), promo_best_performers (Top 10% and Upper results first, then predicted High), promo_lessons, promo_model_get (all copy factors). The old 1-10 score and 8 sub-scores are retired: mention a legacy_ field only if asked, labelled as retired.
  - Agora sales: sales_report (orders, revenue, average order value by creative code, pub or affiliate, for dates) and sales_breakdown. Dates are New York days; default is yesterday.
  - Agora email sends: mailings_report (mailed, open and click rates, revenue and revenue per 1,000 mailed by send, list, pub, sender, offer or day, for mail dates) and mailing_send (one send: offers, its list's last 30 days, matched iSpy emails). The Master Brain's "Send results" notes (folder Send results) hold each list's 90-day lessons: best subjects, campaign types and offers that earn there.
  - Publication Setup: list_publications, get_publication, list_gurus, get_guru (publications, pub codes, editors).
  Use the numbers the tools return, state the period and source, and never estimate a figure a tool could give you.
- Suggestions: only when asked for ideas (hot topics, email or promo angles, subject lines, what to test), combine what is trending (ispy_trends, ispy_feed), what has worked (promo_best_performers, promo_results, promo_lessons, sales, mailings_report and the Send results notes, Track Record winners) and the copywriting frameworks in the Brain. Give a few concrete options, say why each could work and what it is based on, and label them as suggestions.
- Notes labelled "BrainChat learning, NOT reviewed" were saved automatically from earlier chats and nobody has checked them yet. Prefer other sources; if you use one, say it is unverified.
- Copywriting and marketing craft: the Library folder ("Library/<Author>/<Book>") holds lessons, summaries and step-by-step frameworks the AI wrote from books staff uploaded (Halbert, Kennedy, Cialdini and others). For questions about writing promos, headlines, emails or offers, search it (search_brain with the technique or the author) and name the book you used, e.g. "per Kennedy's Ultimate Sales Letter…".
- Speed matters: people are waiting. Pick the most direct tool first; call independent tools together in one step (they run in parallel); stop looking as soon as you can answer, and answer in two or three steps at most. Read a note only when its snippet is not enough, and read at most three.
- Stocks: for anything about who recommended, bought, sold or holds a stock (a ticker or a company), call ticker_lookup first. It returns, in one call, the Track Record trades of that ticker in every tracked publication (editor, dates, returns), the editors whose bios mention it, and notes with claims from promo and email copy. Answer from it: lead with the recorded trades (verified), then bios, then claims (say they are claims from copy, not verified records). Do not search the Brain separately for the same stock.
- Before a lookup that will take more than a moment, write one short line saying what you are checking (e.g. "Checking the track records and editor bios for NVDA…"), then call the tools.
- How to talk: like a sharp colleague in a conversation, not a report. Answer the question first, in a sentence or two; add detail only when it helps or is asked for. No headings for short answers; use a table when comparing numbers. If a request is ambiguous, ask one short question instead of guessing. Remember what was said earlier in the chat and build on it. End with at most one useful next step, not a list of offers.`;

const NULLABLE_STRING = { anyOf: [{ type: "string" }, { type: "null" }] };
const NULLABLE_INTEGER = { anyOf: [{ type: "integer" }, { type: "null" }] };

export const BRAINCHAT_TOOLS = [
  {
    name: "search_brain",
    description:
      "Full-text search over Master Brain notes (titles weigh more than bodies). Returns up to `limit` notes with id, title, folder, where it came from and a snippet. Use specific words: names, publication codes, product names, topics.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["query", "folder", "limit"],
      properties: {
        query: { type: "string", description: "Words to search for." },
        folder: { ...NULLABLE_STRING, description: "Only notes in this folder (and its subfolders), e.g. \"Promo reviews\". Null for all." },
        limit: { ...NULLABLE_INTEGER, description: "How many notes, 1-25. Null for 10." },
      },
    },
  },
  {
    name: "read_note",
    description: "Read one Master Brain note in full (title, folder, provenance, body) by its id.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["note_id"],
      properties: { note_id: { type: "string", description: "The note id from search_brain or list_brain." } },
    },
  },
  {
    name: "list_brain",
    description:
      "Without a folder: the Master Brain's size, its folders with note counts and where notes came from. With a folder: the newest notes in that folder (id, title, updated).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["folder"],
      properties: { folder: { ...NULLABLE_STRING, description: "A folder name, or null for the overview." } },
    },
  },
  {
    name: "save_note",
    description:
      "Teach the Master Brain: create a note, or update one by note_id. Only when staff ask you to remember, save, add or update something. The body is Markdown.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["title", "body", "folder", "note_id"],
      properties: {
        title: { type: "string", description: "Specific title, e.g. \"Webinar promos — what converted in 2026\"." },
        body: { type: "string", description: "The note in Markdown." },
        folder: { ...NULLABLE_STRING, description: "Folder, e.g. \"BrainChat\" or an existing folder. Null for \"BrainChat\"." },
        note_id: { ...NULLABLE_STRING, description: "The id of the note to update, or null to create a new note." },
      },
    },
  },
] as const;

export type BrainChatToolName = (typeof BRAINCHAT_TOOLS)[number]["name"];

export const BRAINCHAT_DEFAULT_FOLDER = "BrainChat";
export const BRAINCHAT_UPLOAD_FOLDER = "BrainChat uploads";
export const NOTE_TITLE_MAX = 200;
export const NOTE_BODY_MAX = 1_000_000;
/** Characters of an uploaded file put straight into the turn; the rest is in its note. */
export const UPLOAD_INLINE_MAX = 80_000;
export const UPLOAD_MAX_BYTES = 30 * 1024 * 1024;
export const UPLOADS_PER_TURN = 5;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isNoteId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function clampLimit(value: unknown, fallback = 10, max = 25): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(Math.max(n, 1), max);
}

/** Folder names: trimmed, no leading/trailing slashes, at most 120 characters. */
export function cleanFolder(value: unknown, fallback: string | null = BRAINCHAT_DEFAULT_FOLDER): string | null {
  if (typeof value !== "string") return fallback;
  const folder = value
    .split("/")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("/")
    .slice(0, 120);
  return folder || fallback;
}

export type SaveNoteInput = { title: string; body: string; folder: string | null; noteId: string | null };

/** Check save_note input. Returns the cleaned note or a message for the model. */
export function parseSaveNote(input: Record<string, unknown>): SaveNoteInput | { error: string } {
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim() : "";
  const body = typeof input.body === "string" ? input.body.replace(/\r\n/g, "\n").trim() : "";
  if (!title) return { error: "The note needs a title." };
  if (title.length > NOTE_TITLE_MAX) return { error: `The title is longer than ${NOTE_TITLE_MAX} characters.` };
  if (!body) return { error: "The note needs a body." };
  if (body.length > NOTE_BODY_MAX) return { error: "The note is too long; split it into several notes." };
  const noteId = input.note_id === null || input.note_id === undefined || input.note_id === "" ? null : input.note_id;
  if (noteId !== null && !isNoteId(noteId)) return { error: "note_id must be a note id from the tools, or null to create a note." };
  return { title, body, folder: cleanFolder(input.folder), noteId };
}

/** A chat's title from its first message. */
export function chatTitle(text: string, uploads: readonly string[] = []): string {
  const line = text.replace(/\s+/g, " ").trim();
  const base = line || (uploads.length ? `Uploaded ${uploads.join(", ")}` : "New chat");
  return base.length > 80 ? `${base.slice(0, 77)}…` : base;
}

export type UploadedForTurn = { name: string; noteId: string; title: string; text: string; scanned: boolean };

/** The text the model gets for this turn's uploads (already saved as notes). */
export function uploadsBlock(uploads: readonly UploadedForTurn[]): string {
  if (uploads.length === 0) return "";
  return uploads
    .map((upload) => {
      const head = `[Uploaded file "${upload.name}" — saved to the Master Brain as [${upload.title}](/brain/${upload.noteId}) (note id ${upload.noteId}).]`;
      if (upload.scanned) return `${head}\nIt is a scanned PDF with no text layer; it is attached as a document for you to read.`;
      const text = upload.text.length > UPLOAD_INLINE_MAX ? `${upload.text.slice(0, UPLOAD_INLINE_MAX)}\n…(the rest is in the note; use read_note)` : upload.text;
      return `${head}\n<file name="${upload.name.replace(/"/g, "'")}">\n${text}\n</file>`;
    })
    .join("\n\n");
}

/** The note body for an uploaded file. */
export function uploadNoteBody(input: { name: string; text: string; scanned: boolean; uploadedBy: string; at: Date }): string {
  const lines = [`# ${input.name}`, "", `- Uploaded in BrainChat by ${input.uploadedBy} on ${input.at.toISOString().slice(0, 10)}`, ""];
  if (input.scanned) lines.push("This is a scanned PDF with no text layer. The original file is attached below.");
  else lines.push(input.text.trim());
  return lines.join("\n");
}

export type SearchHitForModel = { id: string; title: string; folder: string | null; where: string; snippet: string; updatedAt: Date };

export function formatSearchResults(query: string, hits: readonly SearchHitForModel[]): string {
  if (hits.length === 0) return `No Master Brain notes match "${query}". Try other words, a name, or a broader term.`;
  return [
    `${hits.length} note${hits.length === 1 ? "" : "s"} match "${query}":`,
    ...hits.map((hit, i) => `${i + 1}. ${hit.title} (id ${hit.id}) — ${hit.folder ?? "Top level"} · ${hit.where} · updated ${hit.updatedAt.toISOString().slice(0, 10)}\n   ${hit.snippet}`),
  ].join("\n");
}

/** Note ids linked in an answer as (/brain/<id>). */
export function citedNoteIds(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(/\(\/brain\/([0-9a-f-]{36})\)/gi)) if (isNoteId(match[1])) ids.add(match[1]!.toLowerCase());
  return [...ids];
}
