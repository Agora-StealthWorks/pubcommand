import { platformTx } from "@pubcommand/db";

/**
 * The names a captured email or video shows for its publisher, brand and publication, read from the records its ids
 * point at when it is shown (docs/DATA-MODEL.md: "Read the name from the owner"). The copied text columns
 * (publisher_name, assigned_brand_name, assigned_publication_name / _code) are used only when there is no id: a
 * publisher that is not a PubCommand organization has a typed publication and pub code and no record to read.
 */
export type CaptureNameRow = {
  ispyPublisherId: string | null;
  publisherName: string | null;
  assignedBrandId?: string | null;
  assignedBrandName?: string | null;
  assignedPublicationId?: string | null;
  assignedPublicationName?: string | null;
  assignedPublicationCode?: string | null;
};

export type CaptureNames = { publisher: string | null; brand: string | null; publicationName: string | null; publicationCode: string | null };

export type NameMaps = {
  publishers: Map<string, string>;
  brands: Map<string, string>;
  /** Publication Setup record id → its registry publication's name and pub code (else the record's own). */
  publications: Map<string, { name: string; code: string | null }>;
};

/** Pure: one row's names from the owners; the row's text only where it has no id (or the owner is gone). */
export function captureNames(row: CaptureNameRow, maps: NameMaps): CaptureNames {
  const publisher = row.ispyPublisherId ? (maps.publishers.get(row.ispyPublisherId) ?? row.publisherName) : row.publisherName;
  const brand = row.assignedBrandId ? (maps.brands.get(row.assignedBrandId) ?? row.assignedBrandName ?? null) : (row.assignedBrandName ?? null);
  const owned = row.assignedPublicationId ? maps.publications.get(row.assignedPublicationId) : undefined;
  return {
    publisher: publisher ?? null,
    brand,
    publicationName: owned ? owned.name : (row.assignedPublicationName ?? null),
    publicationCode: owned ? owned.code : (row.assignedPublicationCode ?? null),
  };
}

export const EMPTY_NAME_MAPS: NameMaps = { publishers: new Map(), brands: new Map(), publications: new Map() };

/** Loads the owners of every id in `rows` (platform read: ids only come from rows the caller may already see). */
export async function loadNameMaps(rows: readonly CaptureNameRow[]): Promise<NameMaps> {
  const ids = (pick: (row: CaptureNameRow) => string | null | undefined) => [...new Set(rows.map(pick).filter((id): id is string => Boolean(id)))];
  const publisherIds = ids((row) => row.ispyPublisherId);
  const brandIds = ids((row) => row.assignedBrandId);
  const calendarIds = ids((row) => row.assignedPublicationId);
  if (!publisherIds.length && !brandIds.length && !calendarIds.length) return EMPTY_NAME_MAPS;
  return platformTx(async (tx) => {
    const [publishers, brands, records, registry] = await Promise.all([
      publisherIds.length ? tx.ispyPublisher.findMany({ where: { id: { in: publisherIds } }, select: { id: true, name: true } }) : [],
      brandIds.length ? tx.brand.findMany({ where: { id: { in: brandIds } }, select: { id: true, name: true } }) : [],
      calendarIds.length ? tx.calendarPublication.findMany({ where: { id: { in: calendarIds } }, select: { id: true, name: true, code: true } }) : [],
      calendarIds.length
        ? tx.ispyPublication.findMany({ where: { linkedCalendarPublicationId: { in: calendarIds }, deletedAt: null }, select: { linkedCalendarPublicationId: true, name: true, code: true } })
        : [],
    ]);
    const publications = new Map<string, { name: string; code: string | null }>();
    for (const record of records) publications.set(record.id, { name: record.name, code: record.code?.trim() || null });
    // The registry publication owns the name and pub code; the Publication Setup record keeps a synced copy.
    for (const pub of registry) if (pub.linkedCalendarPublicationId) publications.set(pub.linkedCalendarPublicationId, { name: pub.name, code: pub.code ?? publications.get(pub.linkedCalendarPublicationId)?.code ?? null });
    return {
      publishers: new Map(publishers.map((p) => [p.id, p.name])),
      brands: new Map(brands.map((b) => [b.id, b.name])),
      publications,
    };
  });
}

/** Rows with their names resolved (`names`), for lists, exports and pages. */
export async function withCaptureNames<T extends CaptureNameRow>(rows: readonly T[]): Promise<(T & { names: CaptureNames })[]> {
  const maps = await loadNameMaps(rows);
  return rows.map((row) => ({ ...row, names: captureNames(row, maps) }));
}

/** A publisher label for a pub code line: "WAR · The War Room", or the one that is set. */
export function publicationLabel(names: Pick<CaptureNames, "publicationName" | "publicationCode">): string | null {
  if (names.publicationCode && names.publicationName) return `${names.publicationCode} · ${names.publicationName}`;
  return names.publicationCode ?? names.publicationName;
}
