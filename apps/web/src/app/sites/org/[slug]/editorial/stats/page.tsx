import { redirect } from "next/navigation";
import { statsRedirect } from "../../../../../../../../../modules/editorial/analytics";

/** Send stats is part of Analytics now (its Sends table): old links land there with their period. */
export default async function StatsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(statsRedirect(await searchParams));
}
