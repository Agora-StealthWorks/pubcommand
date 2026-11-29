/** Teach the brand's Brain one note per tracked publication, refreshed on every successful sync. */
import { teachBrain } from "@/features/brain/teach";
import { recordBrainNote, statsByGroup, statsByPeriod, todayNY } from "../../../../../../modules/performance/record-stats";
import { headlineTrades, statInput, tradesFor, type PublicationLite } from "./data";
import type { ServiceRow } from "./sync";

export async function teachRecord(organizationId: string, service: ServiceRow, publication: Pick<PublicationLite, "code" | "name">, actorId: string | null) {
  try {
    const trades = headlineTrades(service, (await tradesFor(organizationId, [service.id])).get(service.id) ?? []).map(statInput);
    if (!trades.length) return;
    const today = todayNY();
    const note = recordBrainNote({
      publication: publication.name,
      code: publication.code,
      kind: service.kind === "INVESTING" ? "Long-term" : service.kind === "HYBRID" ? "Trading and investing" : "Trading",
      weighted: service.weighted,
      stats: statsByPeriod(trades, today),
      editors: service.byEditor ? statsByGroup(trades, (t) => t.editor, "inception", today) : [],
      today,
    });
    await teachBrain({
      organizationId,
      brandId: service.brandId,
      sourceRef: `trackrecord-publication:${service.publicationId}`,
      title: note.title,
      body: note.body,
      folder: "Track Record",
      source: "trackrecord",
      actorId,
    });
  } catch (error) {
    console.error("track record brain note failed", error);
  }
}
