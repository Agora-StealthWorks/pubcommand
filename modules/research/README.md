# Research Extractor

Route: `/research`. Permissions: `research.read`, `research.write`. Plan entitlement: `research`.

A research organizer for copywriters built on the index-card method. Writers drop in sources, the AI writes 5 to 15 index cards per source (topic, summary, detail, and the exact facts and quotes with their location), cards are sorted into topic groups, and an outline of sections and bullets is built by placing cards on bullets. It organizes research; it does not write copy.

## Pure logic (this folder, unit tested)

- `ingest.ts`: the SSRF URL check (`checkFetchUrl`, `isBlockedAddress` for IPv4/IPv6 private, loopback, link-local, CGNAT, multicast, mapped and NAT64 forms), HTML to readable text, YouTube id and caption parsing, text normalization.
- `extract.ts`: the card and grouping prompts, JSON schemas, clean-up (`normalizeExtraction`), truncation message, grouping mapping, and the opt-in Brain note.
- `outline.ts`: reorder and card-placement operations and `positionChanges` (only changed rows are written).
- `export.ts`: one block list for Markdown and Word (`exportBlocks`, `outlineMarkdown`).
- `access.ts`: project access (owner, admin, edit, view, none) and the owner-only rule for research linked to a Big Idea (`isOwnerOnly`).

## Server (`apps/web/src/features/research/`)

- `fetch.ts`: `safeFetch` checks every hop (redirects included) and resolves DNS inside the socket connect, refusing private answers, so a hostname cannot rebind to an internal address between check and connect.
- `ingest.ts`: paste, URL (HTML or PDF), PDF/DOCX/TXT upload (`unpdf`, `mammoth`; PDFs with no text layer go to the AI as a document, up to 20 MB), YouTube (pasted transcript, else public captions, else ask for a transcript).
- `server.ts`: background extraction and grouping (`after()`, status columns polled by the page), AI usage logging, Brain note refresh.
- `actions.ts`, `outline-actions.ts`: every action re-checks entitlement, permission and project access.
- `visibility.ts`: who may see which project, for every reader (`visibleResearchWhere` for lists and search, `findVisibleProject` for the page, exports and agent routes, `NOT_OWNER_ONLY` for the public page). `links.ts` / `link-actions.ts`: the Big idea and Promo project links. `research-card.tsx`: the Research card on a Big Idea and a promo project.

## Access

- Projects belong to the current brand and are private to their owner.
- Workspace admins (anyone with `settings.manage`) see and manage every project in the brand.
- Shares are keyed by email (view or edit), so a project can be shared before the teammate first signs in. Edit also needs `research.write`.
- Shares, the public link and the Brain toggle are shown only to the owner and admins.
- **Linked to a promo project** (and the project is still on the Calendar): everyone who can open that project (Calendar access) may read the research too; editing still needs ownership, an edit share or admin.
- **Owner-only**: research linked to a Big Idea whose copy platform is not sent yet (no live promo project) is seen only by the idea's owner, and read-only by a platform super admin. The admins' override, shares and project viewers do not apply; it is left out of the list and its search, the page and exports, the public link (no public page), the Brain (no note; one written earlier is removed), Usage snapshots and AI agents (unless the agent acts for the owner). While it is owner-only, Sharing & settings shows one line ("Sharing opens when the copy platform is sent.") instead of the share, public link and Brain cards, and the server refuses new shares and turning the public link on (turning it off still works). Any link change that leaves research owner-only turns its public link off.
- **An admin who makes research owner-only** (unlinks the promo project from idea research) can no longer open it: they are sent back to the list with "Now only its owner can see it". The idea's owner is told "Only you can see it".
- **Super admin**: the bypass covers owner-only research only (elsewhere a super admin gets what their organization role gives). The page, the export and the list show "Owner-only (you are viewing as super admin)", and every such view is logged on the platform audit log (`research_project.viewed`, ids only). Never while impersonating or as an agent.
- `visibleResearchWhere` (the database filter) and `projectAccess` (one project) say the same thing; a test checks both.

## Links (Big idea and promo project)

- A project can link to one **Big idea** (`research_projects.idea_id`, Copy tools) and/or one **promo project** (`promo_project_id`, the Calendar), by id. Pickers on **New project** (folded under "Link to a Big Idea or promo project") and in **Sharing & settings → Linked to**; on a Big Idea's page and on a promo project's page, the **Research projects** card lists the linked research with **+ Link** (link existing research or start new research for it) and ✕ to unlink (the research is kept).
- Only the research's owner links it to an idea, and only to one of their own ideas in the brand. Linking an idea whose copy platform was already sent puts the research straight on that promo project. Linking an idea turns the public link off.
- **New project with a Big idea or promo project picked**: the links are checked first and the project is created with them in one step; a refused link creates nothing.
- **Unlinking the idea never quietly reopens sharing**: the notice says what turns back on (workspace admins see it, the people it is shared with, the Brain if its switch is on) and that the research keeps its name. The public link stays off until the owner turns it on again.
- Linking a promo project needs Calendar access; the project must be in the research's brand and on the Calendar. Owners and admins of the research may link and unlink it.
- **Sending the idea's copy platform** (Copy tools `send.ts`) sets the promo project on all of the idea's research in the same transaction: it stops being owner-only. The new promo is a draft, so the research does not teach the Brain yet (see Brain).
- **Taking a promo project off the Calendar** clears its research's project link; the idea link stays, so research of an idea is owner-only again (its public link goes off).
- Every link and unlink is in the audit log on the research project (`research.idea.linked` / `unlinked`, `research.promo_project.linked` / `unlinked`), with ids only.
- The public read-only page is `/p/research/<token>` (`apps/web/src/app/sites/public/[slug]/research/[token]`). It shows the outline and cards, never source text or files. Regenerating the link kills the old one.

## Promo or Editorial

Every project says what it is for (`research_projects.kind`): **PROMO** (the default) or **EDITORIAL**. A Promo project
must be linked to its promo project, or to the Big Idea whose copy platform becomes one: `createResearchWithLinks`
refuses a Promo project with neither ("Pick the promo project this research is for, or choose Editorial"). Editorial
projects have no promo link. A Promo project that loses its link shows a banner ("Link it, or mark it Editorial") and a
"Promo not linked" badge on the list; the kind is changed in Sharing & settings (`setProjectKind`, audited as
`research.project.kind_set`). The migration made existing projects with no idea and no promo project Editorial. The
extraction prompt is framed by the kind: editorial research favors citable facts, data and quotes; promo research
favors proof, stories and claims.

New project, step 2: "Also start a Content Aggregator feed on this topic" (shown with aggregator.write) opens the feed
wizard prefilled; the feed is linked back (`research_projects.feed_id`, shown in Sharing & settings). Content
Aggregator's "Send to Research Extractor" adds articles as sources from their stored text (`from-aggregator.ts`,
`read_via` "aggregator").


## Brain

Off by default (the old app was fully private by design). The per-project toggle "Share cards with the Brain" keeps one note (`sourceRef research-project:<id>`, folder "Research") in the brand's mini-brain current after each extraction, grouping and card edit. Turning it off, or deleting the project, removes that note. While the project is owner-only (linked to a Big Idea with no promo project yet), or is on a promo project whose promo is still a draft, it never teaches the Brain (or Usage) and its note is removed. It is taught when the promo goes live: the promo project's own Brain teaching (`promo-projects/brain.ts` `teachProject`, run after every project change and at launch) calls `refreshProjectResearchNotes`. When the note is removed, a Master Brain copy learned from it (`main_brain_notes.origin_source_ref = research-project:<id>`) is soft-deleted too (marked `origin_meta.retiredBy = research-left-brain`) and the platform audit log records `main_brain.note.retired`. When the research can teach again (the promo goes live, it stops being owner-only, sharing is turned back on), the copies with that marker are restored (`main_brain.note.restored`) so learning up keeps them current. Any other restore or delete of a Master Brain note (console, `restore_notes`, `delete_notes`) clears the marker (`main-brain/retired-marker.ts`), so a copy staff restored or deleted themselves is never brought back by the research.

## AI agents

Agents use Research Extractor through PubCommand's MCP server (`docs/AI-AGENTS.md`), with the same project access as a person (owner, admin, shared edit or view):

- **Plain page forms** (`open_page` / `submit_form`): start a project (`/research`), Suggest groups, Condense, add / edit / delete a card, rename a group, re-run or remove a source, sharing, the public link, Brain sharing, name and description, delete.
- **Own tools** for what works only with JavaScript:
  - `get_research_project`: sources with their extraction status and errors, cards, groups, the outline (sections, bullets, card ids), the Markdown export, and `working` while the AI is still running.
  - `add_research_source`: the "Add and extract cards" form (`addSource`) for text, a web link, a PDF / Word / text file (base64, up to 40 MB), YouTube or an X post.
  - `edit_research_outline`: outline board changes, applied in order through `outlineAction`; `addSection` / `addBullet` can take an `as` name for later changes in the same call.
  - `list_linked_research` (read): research linked to a Big Idea or a promo project that the agent may open (`/agent-api/research/linked`).
  - `link_research` (write) and `unlink_research` (delete): the Big idea and Promo project links, through the same `saveResearchLinks` action (PATCH `/agent-api/research/<id>`). `get_research_project` shows the links and `owner_only`; an idea's id only to its owner.
  - Owner-only research is invisible to agents unless the agent acts for the idea's owner.
- Adding a source, re-running it, Suggest groups and Condense run PubCommand's own AI (the extraction, grouping and condensing prompts), exactly as when a person presses the button; the AI usage is logged to the organization as usual.
- The endpoint is `/agent-api/research/<id>` (`apps/web/src/app/sites/org/[slug]/agent-api/research/[projectId]/route.ts`); it answers only requests with a valid agent pass.
