# 2026-12-07 — Promo downloads, Promo Directory fixes, VidRipper promos in their organization, video player, speakers

## Shipped
- #192 (https://github.com/Agora-StealthWorks/pubcommand/pull/192): promo record downloads, **Original file** and
  **Transcript (Word)** with the headline block on top.
- #193 (https://github.com/Agora-StealthWorks/pubcommand/pull/193): Promo Directory stopped timing out (default
  visibility written into the query instead of a per-row SQL function).
- #194 (https://github.com/Agora-StealthWorks/pubcommand/pull/194): tenant client allows `groupBy`/`aggregate`
  (Support Knowledge → Agents and Publication Setup → Integrations crashed).
- #196 (https://github.com/Agora-StealthWorks/pubcommand/pull/196, child session): Track Record sync P2028 fix.
- #199 (https://github.com/Agora-StealthWorks/pubcommand/pull/199): staff captures (ownership external) of an
  organization's publication show in that organization's Promo Directory and wiki (Paradigm's BILLAUNCH-1); Brand line
  is the publication's registry brand. QA: limited to staff captures (never another organization's own promo), wiki
  keeps the brand filter and requires the registry publication to be linked to the organization.
- #200 (https://github.com/Agora-StealthWorks/pubcommand/pull/200): VidRipper video plays on its page, on the promo
  record (More → Copy) and under **Watch the video** on shared/market pages (`modules/intel/embed.ts`).
- #201 (https://github.com/Agora-StealthWorks/pubcommand/pull/201): Rev AI speaker detection; AI read names speakers
  and records `hosts` (never gurus).
- #203 (https://github.com/Agora-StealthWorks/pubcommand/pull/203): shared page says "Captured by the PubCommand team"
  instead of the console workspace's "Org Name · Brand Name".

## Verified live
- paradigm-press.pubcommand.com Promo Directory lists BILLAUNCH-1 (Brand: Paradigm Press, James Altucher); the BIL wiki
  page lists it; its shared page plays the Wistia video.

## Open
- Older captures have no speaker labels; re-capture to get them. **Run again** on the read separates a host.
- Guru association by publication: a promo shows under a guru only through its promo_gurus links; Altucher is linked to
  ALN in the registry. Linking him to BIL etc. is registry data (Console → Publications).
- A duplicate console record "SEI ELON AUG - 1" (copy needed) sits next to SEIELONAUG-1: merge in the console.

## Lesson
- A staff-capture rule written as "promo of a publication linked to the viewer" also matched other organizations' own
  promos: always pin cross-organization exceptions to `ownership = 'external'`.
- Rev AI numbers speakers per 20-minute job: decide "one voice" per part, or a long narrator gets one label per part.
- A worktree from `origin/main` without a fresh `git fetch` starts stale: fetch first.
