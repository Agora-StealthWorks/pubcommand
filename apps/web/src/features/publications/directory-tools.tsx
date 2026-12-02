import Link from "next/link";
import { Flash } from "@/components/ui";
import { FEEDS, FEED_LABELS, PUBLISHER_TYPES, PUBLISHER_TYPE_LABELS } from "../../../../../modules/ispy/index";
import { ispyDb } from "../ispy/db";
import { pickerTypes } from "../publication-types/core";
import { loadPublicationTypes } from "../publication-types/store";
import { bulkRemoveAction, undoBulkRemoveAction } from "./bulk-actions";
import { BulkBar } from "./bulk-bar";
import type { BulkKind } from "./bulk";
import type { QuickAddOptions } from "./quick-add-form";
import type { RecordDirectory } from "./records";

/** Shared pieces of the Publications directories' bulk remove and quick add (server side). */

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

const FLASH_KEYS = new Set(["error", "notice", "undo", "exists", "existsName", "existsRemoved"]);

/** The directory's own path with its filters (no flash), for actions to come back to. */
export function directoryBack(base: string, params: Params): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v && !FLASH_KEYS.has(k)) qs.set(k, v);
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

/** The result of a bulk remove (with Undo), an undo, or a quick add that found the record already there. */
export function DirectoryFlash({ params, kind, back }: { params: Params; kind: BulkKind; back: string }) {
  const notice = one(params.notice);
  const undo = one(params.undo);
  const exists = one(params.exists);
  if (exists.startsWith("/publications/")) {
    const removed = one(params.existsRemoved) === "1";
    return (
      <p className="mb-4 rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]" role="status">
        Already exists: <Link href={exists} className="font-semibold underline">{one(params.existsName) || "open it"}</Link>
        {removed ? " (removed: open Manage gurus and untick Ignored to bring it back)." : ". Nothing was added."}
      </p>
    );
  }
  if (notice && /^[0-9a-f-]{36}$/i.test(undo)) {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-[#abefc6] bg-[#ecfdf3] px-3 py-2 text-sm text-[#067647]" role="status">
        <span>{notice}</span>
        <form action={undoBulkRemoveAction}>
          <input type="hidden" name="batch" value={undo} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="min-h-11 font-semibold underline hover:no-underline">Undo</button>
        </form>
      </div>
    );
  }
  return <Flash error={one(params.error) || undefined} notice={notice || undefined} />;
}

/** What removing does, in plain words, for the confirm step. */
export const REMOVE_CONSEQUENCE: Record<BulkKind, string> = {
  publication: "They leave the directories and pickers (nothing is deleted for good). Promos linked to them keep their rows, but the link clears, so those promos show up again in Unlinked promo fields to be linked again.",
  guru: "They are marked ignored and leave the directories, pickers and the Brain (nothing is deleted for good). Promos linked to them keep their rows, but the guru link clears, so those promos show up again in Unlinked promo fields.",
  brand: "They leave the directories (nothing is deleted for good). Their publications stay, without a brand.",
  publisher: "They leave the directories, with their publications (nothing is deleted for good). Promos linked to them keep their rows, but the publisher link clears. Publishers linked to an organization are skipped.",
};

const NOUNS: Record<BulkKind, [string, string]> = { publisher: ["publisher", "publishers"], brand: ["brand", "brands"], publication: ["publication", "publications"], guru: ["guru", "gurus"] };

/** The bulk remove form: tick boxes in the list submit with it (RecordList `select={bulkFormId(kind)}`). Two or more ticked also offer "Merge N…". */
export function BulkForm({ kind, back }: { kind: BulkKind; back: string }) {
  const [singular, plural] = NOUNS[kind];
  return (
    <form id={bulkFormId(kind)} action={bulkRemoveAction}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="back" value={back} />
      <BulkBar form={bulkFormId(kind)} one={singular} many={plural} consequence={REMOVE_CONSEQUENCE[kind]} merge={{ kind, back }} />
    </form>
  );
}

export const bulkFormId = (kind: BulkKind) => `bulk-${kind}`;

/** The quick add pickers, from the directory's data (cached) plus organizations with no publisher yet. */
export async function quickAddOptions(data: RecordDirectory): Promise<QuickAddOptions> {
  const linked = new Set(data.publishers.map((p) => p.org?.id).filter((x): x is string => Boolean(x)));
  const orgs = await ispyDb((tx) => tx.organization.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, take: 1000, select: { id: true, name: true } }));
  const byName = <T extends { name: string }>(rows: T[]) => [...rows].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  return {
    publishers: byName(data.publishers.filter((p) => p.type !== "GROUP").map((p) => ({ id: p.id, name: p.name, feed: p.feed }))),
    brands: byName(data.brands.map((b) => ({ id: b.id, name: b.name, publisherId: b.publisher.id }))),
    publications: byName(data.publications.map((p) => ({ id: p.id, name: p.name, publisherId: p.publisher.id }))),
    editors: byName(data.gurus.filter((g) => !g.contributorOnly).map((g) => ({ id: g.id, name: g.name, publisherId: g.publisher?.id ?? null }))),
    organizations: orgs.filter((o) => !linked.has(o.id)),
    feeds: FEEDS.map((f) => ({ value: f, label: FEED_LABELS[f] })),
    types: PUBLISHER_TYPES.filter((t) => t !== "GROUP").map((t) => ({ value: t, label: PUBLISHER_TYPE_LABELS[t] })),
    publicationTypes: pickerTypes(await loadPublicationTypes()).map((t) => ({ value: t.key, label: t.label })),
  };
}
