# 2026-12-08 · Mini-Blog custom ad types, bottom slot, ad library

## Shipped
- https://github.com/Agora-StealthWorks/pubcommand/pull/215: custom ad types per slot (text ad, space ad, space ad stack), a bottom ad slot above or below "Action to take", and a per-site ad library (`text_sites.ad_library`) with clicks and click rate per library ad. Space ads have two layouts ("headline, image, then text" or "image on the right"), a choice between a "Details here" link and a button, and optional background and border colors.
- Migration `20261210100000_miniblog_custom_ads` (additive, with defaults). The database review rated it SAFE.

## Open
- The library is a JSON array read and written as a whole. Two editors saving the library at the same moment can overwrite each other. The risk is low; if it matters, add an `updatedAt` check.
- No DB tests yet for the server actions: `readSlot` field names, save-to-library, `deleteLibraryAd` resetting slots, and the re-sync of library links.
- UI proposals waiting for Stephen's OK: collapse filled or empty slots into one-line summaries; one "Saved ads" list combining the library and ad zones; hide the bottom position when "Action to take" is empty; show "used on" post titles for library ads.
- Follow-up still not started: teach the Brain how Mini-Blog posts and ad types perform.

## Lesson
- The user changed the space-ad design twice during the build (layout, then colors). Keep the ad model in one pure module (`custom-ads.ts`) with a parser that fills defaults, so new fields are a one-file change plus the editor.
