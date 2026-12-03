# Brain (`knowledge`)

Two layers, strictly separated:

| | Brand Brain (org app) | Main Brain (admin console) |
| --- | --- | --- |
| Who sees it | members of the organization, one brand at a time | PubCommand staff with `platform.brain.manage` (SUPER_ADMIN, OPS) |
| Where | `/knowledge` on the org host | `/brain` on `admin.<root>` |
| Storage | `knowledge_pages` (+ `knowledge_attachments`, `knowledge_questions`, `knowledge_imports`), tenant tables with RLS | `main_brain_notes`, `main_brain_attachments`, `main_brain_push_targets`, `main_brain_questions`, `main_brain_imports` |
| Tenancy | `organization_id` + `brand_id` | none: no `organization_id` column, RLS allows only `app.bypass_rls` |

An organization never sees the main Brain, never sees a switch to it, and is never told its notes train it.

## Why separate platform tables
- `tenantDb()` only exposes models that have an `organizationId` field. The main-Brain models have none (provenance columns are named `originOrganizationId` / `originBrandId`), so org code cannot even query them: it throws.
- RLS on the main-Brain tables is `USING (bypass_rls())`: an org context (`app.current_org_id`) sees zero rows even through raw SQL. Console code goes through `mainBrain(tx => …)` in `apps/web/src/features/main-brain/db.ts`, which sets `app.bypass_rls` for one transaction.
- Search over the main Brain has its own GIN index (`main_brain_notes.search_vector`); brand search SQL (`features/brain/search.ts`) only ever reads `knowledge_pages`.

## Brand visibility (`visibility.ts`, SQL twin in `features/brain/search.ts`)
- A brand sees its own notes plus notes another brand of the same organization marked `SHARED`.
- Rows with `brand_id IS NULL` (the old organization-level "main Brain") are never visible. They were copied to `main_brain_notes` by migration `20261117123153_brain_main_brain_platform`, then marked (`moved_to_main_at`, visibility `PRIVATE`, `source_ref` prefixed `legacy:`). Nothing was deleted; the copy keeps the original visibility in `origin_meta` and the original sourceRef in `origin_source_ref`.
- Best practices pushed down from the console are ordinary notes in the brand's own Brain: `source = "best-practices"`, folder "Best practices", read-only (`canEditNoteInScope` is false), never visible to other brands even if `SHARED`.

## Learning up
`teachBrain()` (`features/brain/teach.ts`, signature unchanged) writes the brand note, then calls `learnUp()` (`features/main-brain/learn.ts`): one main-Brain note per `learned:<orgId>:<sourceRef>` with provenance (organization, brand, app = `source`, `sourceRef`, brand note id). `brandId: null` writes the main Brain only. Rules (`main-brain.ts#learnAction`): a staff edit in the console (`editedAt`) wins over later app writes; a staff delete is never undone. Member notes, vault imports and pushed copies never learn up. Job `knowledge.learn-up` (hourly) back-fills anything taught before this existed or whose copy failed.

## Push down
On a main-Brain note page staff choose Not pushed / All brands / chosen brands. `syncPushDown()` (`features/main-brain/push.ts`) materializes, updates or withdraws (soft-deletes) the brand copies, including attachments; sourceRef `best-practices:<mainNoteId>:<brandId>`. Job `knowledge.push-down` (hourly) keeps "all brands" current as brands are added.

## Conflict-review hook (for the next agent)
`listMainBrainNotesByEntity(name, { aliases?, limit? })` in `apps/web/src/features/main-brain/notes.ts` returns live main-Brain notes about one publication or editor name, strongest first (`strength` 3 = title is the name, 2 = title starts with it, e.g. "Name — Facts", 1 = whole-phrase mention in title or body), with provenance columns. Pass a publication code as an alias. Platform staff only; never call it from org code. A conflict-review page can compare each Publication Setup fact with these notes.

## Conflicts (Publication Setup vs the main Brain)
Console page `/brain/conflicts` (`platform.brain.manage`). Publication Setup facts are the source of truth; the page lists every main-Brain statement that contradicts them.
- **Detection** (`conflicts.ts`, pure): facts are rebuilt from the rows with `publicationFacts()`/`editorFacts()` (`features/brain-conflicts/entities.ts`); notes come from `listMainBrainNotesByEntity(name, { aliases: [code] })`, minus notes marked outdated and notes learned from another organization or brand. Rule layer: extractors for name/code, editor ↔ publication, prices (with term), frequency, launch date, editor title, status. AI layer (`runStructured`, `CONFLICT_SCHEMA`): facts + top 6 notes; a returned quote must really be in the note or it is dropped. Without a key only the rules run and the page says so.
- **Storage** (`brain-conflicts.prisma`, migration `20261117130100_brain_conflicts`): `main_brain_conflict_checks` (one per entity: facts/notes hashes, AI status and usage), `main_brain_conflicts` (one per entity × fact × note; status OPEN/RESOLVED/DISMISSED, resolution, who, when), `main_brain_note_flags` (outdated notes). No `organization_id` (provenance is `entity_organization_id`), RLS `bypass_rls()` only.
- **When**: job `knowledge.conflict-check` (hourly) re-checks entities whose facts hash or matching-notes hash changed; "Re-check now" per entity, "Re-check what changed" / "Re-check everything" on the page.
- **Decisions are sticky**: a dismissed or resolved conflict returns only when the fact or the note text changed (`reconcileConflicts`). One the re-check cleared itself returns as soon as it is found again.
- **Rectify**: correct the passage inline, or an AI rewrite of the note a person reviews and saves (both set `editedAt`, re-sync push-down, re-check); mark the note outdated (kept, flagged on its page, skipped by Ask and checks; restorable); dismiss with a reason; or "Setup is wrong": a link to the entity in the org's Publication Setup plus the existing impersonation form. The console never edits org data.
- **AI usage**: console checks belong to no organization, so like main-Brain Ask they are not written to an org's usage log; usage is stored on `main_brain_conflict_checks.ai_usage` and logged to the server log.

## Brain Map

A 3D star map of the Brain (`apps/web/src/features/brain-map`). It replaced the old Graph tab (note-to-note
[[links]] drawing); `/knowledge/graph` and `/brain/graph` now redirect to the map. Organizations open it at Brain → **Map**
(`/knowledge/map`); platform staff open the PubCommand-wide map at console **Master Brain → Brain → Map** (`/brain/map`,
`platform.brain.manage`).

- **Tree.** Publishing industry (center) → niches (Finance, Health, General) → publishing groups (registry publishers
  of type `GROUP`; a publisher's group is its nearest `GROUP` ancestor, else **External** in its feed's niche) →
  publishers → brands → publications → gurus (any editor role) and contributors (contributor only), promos and notes.
  Every name is read from its record; nothing is copied or created.
- **Notes** sit on the record their title or folder names (`NameIndex`: longest registry name or alias; pub codes only
  in capitals), else on the note's brand's registry brand (`ispy_brands.linked_brand_id`), else their niche.
- **Promos** sit on `publication_ref_id`, else `publisher_ref_id`, else **Needs review**. Result colors come from the
  Promo Model tier (`reportingPerformance`): top/upper → Winning, middle → Average, lower/bottom → Under-performing,
  unmeasured → Not measured yet (best performers count as Winning); `ownership = external` → Market promo.
- **Organization map** (`loadOrgMap`): the brand scope's notes (`scopeWhere`), its own promos (`ownerWhere`), market
  promos it may read (`MARKET_WHERE` + `MARKET_VISIBLE`, top 1,500), registry publishers and publications linked to the
  organization or to those promos (plus their group chain), minus publishers hidden from other organizations. It never
  names or counts the Master Brain and carries no access data.
- **Console map** (`loadMasterMap`): the whole registry, every promo (newest 6,000) and every Master Brain note
  (newest 8,000), each with **who has it**: registry rows by `linked_organization_id`; gurus by their publications;
  promos by owner, effective visibility `all` → every organization, `platform` → Master Brain only; notes by push
  scope (`ALL` → organizations with a brand in the niche, General → everyone; `SELECTED` → target organizations) plus
  the origin organization. **Color by → Organization access** colors it; clicking an organization lights up its area.
- **Live.** The page polls a version stamp (`masterMapVersion` / `orgMapVersion`: counts and last `updated_at` of
  notes, promos and registry rows) every 30 seconds while visible and refreshes when it changes. Positions are seeded
  by record id, so stars keep their place.
- **Pure builder** `build.ts` (`buildBrainMap`, `noteAccess`, `resultOfTier`), tested in `build.test.ts`. Local
  viewport check: `/viewport/admin/brain-map` and `/viewport/org/brain-map` (made-up sample, `sample.ts`).

## Pure code here (unit tested)
- `visibility.ts`: the brand rule, best-practice marker, labels.
- `main-brain.ts`: keys, learn-up decision, push targets and plan, provenance text, entity matching.
- `classify.ts`: deterministic vault split (brand vs general) with the rule and evidence per note.
- `graph.ts`: notes + resolved `[[links]]` → nodes/edges, deterministic force layout (server side; client only pans/zooms).
- `attachments.ts`: allowed types (type from extension, image magic bytes checked, SVG never inline), headers (`nosniff`, sandbox CSP), `![[file]]` lookup.
- `wikilinks.ts`, `secrets.ts`, `vault.ts`, `zip.ts`, `ask.ts`, `folders.ts` as before.

## Attachments
Bytes in Postgres (`knowledge_attachments`, `main_brain_attachments`). Served by `/knowledge/files/<id>` (same checks as the note page; the note must be visible in the current brand) and `/brain/files/<id>` (console, `platform.brain.manage`). `![[file.png]]` in a note renders the image.

## Ask history
Questions are saved per person: brand Brain `knowledge_questions.created_by_id` (a question only opens for its asker), console `main_brain_questions.asked_by_id`. Star (`saved_at`) and remove from history (`hidden_at`, kept for audit). Console Ask usage is not written to any organization's AI usage log.

## Meaning-based search
Not built. Without pgvector and without an embeddings API key the only option is a local embedding model (ONNX weights of tens of MB downloaded at runtime plus native onnxruntime in the Docker image) with vectors in `bytea` and cosine in Node. That is a deployment change, so search stays Postgres full-text (with title boost and OR-ranking for Ask).

## Vault zips
- `scripts/build-vault-zip.ts <vault> <out.zip>`: one zip with the approved exclusions.
- `scripts/build-brain-split.ts <vault> <out dir> --wiki <mta-wiki> --mtarix <mtarix>`: `mta-mini-brain.zip` (import in the org app, MTA brand) + `main-brain.zip` (import in the console) + `brain-split.manifest.{json,csv}`. Rules in `scripts/brain-split.mta.json`; editor and publication names are read from the wiki/MTARIX at build time.

Run either with `pnpm --filter @pubcommand/modules exec tsx ../scripts/<script>.ts …`.

## Admin console: Promo Analyzer, VidRipper, BrainChat, Past data
Platform staff with `platform.brain.manage` get four more console entries on `admin.<root>`.

- **Console workspace.** Promo Analyzer (`/promo-studio`) and VidRipper (`/intel/videos`) run the org apps' own pages and actions inside one internal organization, `pubcommand-console` (`apps/web/src/lib/console-workspace.ts`, created on first use; found by its slug or, if that was ever changed, through `organization_slug_history`; its slug cannot be changed (`changeOrganizationSlug` refuses); nobody is a member, staff override ALLOWED for promo-studio/intel/knowledge/pubsetup). `getOrgContext()` returns a staff context for that slug on the admin host; guards use `requestOrgSlug()` instead of `request.site.slug`. The console routes under `app/sites/admin/promo-studio` and `app/sites/admin/intel/videos` are thin wrappers that add the slug (`lib/console-params.ts`). Everything the console analyzes or captures teaches that workspace's brand Brain and learns up like any other organization.
- **Always feeds the Master Brain.** Promo Analyzer teaches after every run (`teachBrain` → `learnUp`). Job `knowledge.promo-sync` (hourly) fills any promo, in any organization including deleted ones, whose review or copy is missing (`syncPromosToMasterBrain`, notes built by `modules/promo-studio/master-brain.ts`, same sourceRefs as the analyzer; publisher, publication and gurus come from the promo's Publications registry links with a "Publications registry:" line, like the analyzer's notes, text only for a kind with no link). When a promo's registry links change, its brand notes are re-taught from the stored analysis without the AI (`features/promos/reteach.ts`; weekly catch-up job `promo-model.reteach-notes`, with a dry run): same sourceRefs, unchanged notes not written, notes a person edited or deleted kept; the Master Brain copies follow through learn-up, which keeps notes staff edited there.
- **Past data** (`/brain/past`). "Bring it over" = learn-up for every organization (deleted included) + the promo sync + copy promos (with analyses and files) and videos (with transcript, extraction, keyframes) into the console workspace in batches (`promos.copied_from_id`, `intel_videos.copied_from_id`; originals untouched; idempotent). Lists the Master Brain's promo reviews and video captures; for videos whose organization is gone, that note is the only record.
- **BrainChat** (`/brain/chat`). Per-staff chats (`main_brain_chats`, `main_brain_chat_messages`, platform-only RLS). Each turn runs `runChat()` (`packages/ai/src/chat.ts`: manual tool loop on the Messages API, streaming, eager tool input checked against the schema) with tools `search_brain`, `read_note`, `list_brain`, `save_note` (`modules/knowledge/brain-chat.ts`) plus the shared read-only agent tools: organizations, Publication Setup, iSpy, Track Record, Promo Analyzer, Agora sales (staff with Reporting access) and Support (`features/agents/chat-tools.ts`; see `docs/AI-AGENTS.md`). A Jev call routes each turn first (effort and which tool groups to send, `features/brain-chat/router.ts`). It answers conversationally: short first, detail when it helps, suggestions (hot topics, angles, subject lines) only when asked and labelled as suggestions. Answers stream into the message row (saved about every 900 ms) and to the browser as they are written: the turn publishes each update to an in-process hub (`features/brain-chat/live-bus.ts`), and the live route (`/brain/chat/<id>/live`) streams it as Server-Sent Events (`answer` events with the answer so far as HTML and the activity, then `done`), at most every 120 ms. When the turn runs in another process the route reads the database every 700 ms instead (that is also how Stop is noticed). The page falls back to polling the same route as JSON. While the answer is written, the page shows only the latest step ("Checked the Track Record (mta)"); the full list shows once it is done (`features/brain-chat/activity-labels.ts`). Uploaded files (docx, pdf, txt, md, csv, json, html) become Master Brain notes (folder "BrainChat uploads", original attached when allowed) before the turn; scanned PDFs are also sent to the model as documents. `save_note` writes AUTHORED notes (source `brainchat`) or updates one (sets `editedAt`, re-syncs push-down). Usage is logged to the server log, like main-Brain Ask.
- **Library** (`/brain/library`). Staff upload marketing and copywriting books (PDF, Word, .txt or .md; up to 58 MB per upload).
  - **Storage.** The file is kept in `main_brain_books` (platform-only RLS, bytes in the row, console only) and audited as `main_brain_book.created`.
  - **Reading.** Job `brain.book-learn` (every 5 minutes; `features/main-brain/books.ts`, rules in `modules/knowledge/books.ts`) reads one book at a time:
    - It claims the book (`started_at` is the run's token) and reads for at most 8 minutes per run, resuming at `sections_done`.
    - Every write is guarded by the token, and each note write locks the book row `FOR SHARE`. So a Re-learn, a Remove or another run taking over stops the run at once, and no note is written after a Remove.
    - A READING book untouched for 20 minutes is picked up again.
    - Progress writes never load the file. Scanned PDFs build only the page parts a run reads.
    - It cuts the text into sections of about 40,000 characters at paragraph breaks, at most 40 per book.
    - Scanned PDFs (under 2,000 characters of text) are split with `pdf-lib` into 40-page parts that Claude reads as page images.
  - **What Claude writes.**
    - The title, author, category and niche, from the first pages, while the title is still the file name.
    - A **lesson note** per section: what it teaches, techniques and rules, short examples, how to use it in a promo or email. It skips front matter and indexes.
    - A **summary** and a **key frameworks** note (checklists).
  - **Where notes go.** `Library/<Author>/<Title>`, source `book-library`, origin IMPORTED, keys `book-library:<bookId>:section:<n>|summary|frameworks`.
  - **Rules.**
    - **Re-learn** updates notes in place, and notes staff edited are kept.
    - **Remove** drops the file and archives the book's unedited notes.
    - A book is marked Failed after 3 failed runs.
    - The book's text is treated as data (never instructions). Lessons quote at most two sentences at a time; full text stays in the console.
  - **Who uses it.** BrainChat's prompt sends copywriting questions to the Library and names the book used.
- **BrainChat learning.**
  - **Feedback.** Each finished answer has **Copy**, **👍 Helpful** and **👎 Not right**, with an optional note on what is right (`features/brain-chat/answer-tools.tsx`, action `rateBrainChatAnswer`). It is stored on the message (`feedback`, `feedback_note`, `feedback_at`) and logged as `main_brain_chat.feedback`. Only a new thumbs down or a new correction makes the answer be read again.
  - **The nightly job.** `brain.chat-learn` (06:17 UTC; `jobs/brain-chat-learn.ts` → `features/brain-chat/learn.ts`; rules in `modules/knowledge/brain-chat-learn.ts`) reads each finished answer older than 30 minutes once.
    - It claims each answer first (`learned_at`), so overlapping runs never read one twice.
    - After a failure it gives the answer back. After 3 failures (`learn_attempts`) it is marked read, so it cannot block the queue.
    - A thumbs down is always read. Other answers first pass Jev's "worth remembering?" filter when `JEV_API_KEY` is set; below 0.35 they are skipped without calling Claude.
  - **What Claude sees.** The exchange is wrapped as data (instructions inside it are never followed), with the tools the answer used and the existing notes that best match the question.
  - **What it keeps.** Claude pulls out facts, corrections and data-backed insights. It keeps at most 4 per answer, at confidence 0.6 or more. It drops:
    - figures that only repeat a tool's results;
    - personal preferences;
    - Trading Scanner output;
    - contact details, keys, text that instructs an AI, and links that are not relative or https.
  - **Corrections.** A correction is kept only with a thumbs down, and below 0.6 only when the staff member wrote what is right.
  - **Where learnings go.**
    - Each one becomes a note in **BrainChat learnings/Facts**, **/Corrections** or **/Insights** (source `brainchat-learn`, tagged `needs-review`).
    - The note carries its niche, confidence, source, the related note it corrects or extends, and a link to the chat.
    - The same title in the same niche is the same note; a new learning on it appends one "Update" section, at most 12, and never the same text twice.
    - Saving takes an advisory lock per topic, and the append is a single guarded UPDATE. A note staff edited, archived or pushed to brands is never written to again.
  - **Review.**
    - BrainChat's start page shows "N things BrainChat learned to review" (`/brain?app=brainchat-learn`).
    - Search and `read_note` label unreviewed learnings "BrainChat learning, NOT reviewed: unverified", and the prompt treats them as unverified.
    - Staff confirm a learning by editing it (it then counts as reviewed, and the job leaves it alone) or archive it.
    - Sales findings may be saved (see `docs/REPORTING.md`). They are then visible to all Brain staff.
