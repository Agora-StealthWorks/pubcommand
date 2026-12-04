# VidRipper

VidRipper captures publication videos (sales pages, webinar replays, YouTube, Vimeo, Wistia, Vidalytics, Brightcove) for one brand: a transcript (the promo, by Rev AI when configured), the headline block, 12 screenshots, the page text and the AI read, and sends the transcript to Promo Analyzer, named by its creative code or the promo name you give it (never the headline) and shown to all organizations by default. It is its own app in every organization (sidebar **VidRipper** 🎬 under Research & Knowledge, dashboard card), at `/vidripper` and `/vidripper/<id>`.

## Who can use it

- The organization needs the **VidRipper** app (plan entitlement `vidripper`, the organization's switch in Settings → Apps, staff overrides in the console) (iSpy alone does not open it; switching VidRipper off always closes it). Organizations that had iSpy keep their videos: the switch, plans, overrides, role grants and exclusions were copied from iSpy when VidRipper became its own app (migration `20261129210000_user_profiles`), and a niche whose default apps include iSpy also starts with VidRipper on.
- `vidripper.read` sees the brand's videos, transcripts and screenshots; `vidripper.write` captures, edits the promo name and creative code, sets the publisher, re-captures, deletes and sends to Promo Analyzer.
- The **PubCommand Extension** (`docs/EXTENSION.md`) captures from the page you are on, in any brand where you have `vidripper.write`.
- Platform staff have the console's own VidRipper (Admin → VidRipper, `/intel/videos`), which runs in the console workspace and feeds the Master Brain. Its list shows every live organization's videos (Organization filter and column) and opens them read-only where they live; see `modules/intel/README.md`.

## Rules

- Captures belong to the current organization and brand (`intel_videos`, tenant data with `organization_id`); other organizations never see them. Publishers come from iSpy's shared publisher list.
- A capture of another brand of the same organization opens by switching to that brand: `/vidripper/<id>` sees the capture is in another brand and goes through `/vidripper/<id>/brand`, which sets the current brand (the `pc_brand` cookie, as the brand switcher does) and reopens it. A member limited to one brand is never switched (`features/intel/video-brand.ts`). This is what the extension's link needs when it filed a capture by its creative code under a brand the person does not have open.
- Every capture, edit, publisher change, delete and send is audited (`intel.video.*`, target type `intel_video`).

## Code

The pages are iSpy's video pages: `apps/web/src/app/sites/org/[slug]/vidripper/*` re-exports `.../intel/videos/*` under its own header. Access: `intelAccess(need, slug, "vidripper")` in `apps/web/src/features/intel/context.ts`. Actions: `features/intel/more-actions.ts`. Capture: `features/intel/video.ts`, `modules/intel/video.ts`; the queue job is `intel.video-capture` (declared by the intel module). Screens and capture details: `modules/intel/README.md` (Videos).
