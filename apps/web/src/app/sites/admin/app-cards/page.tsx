import { redirect } from "next/navigation";

/** App cards moved into Admin → Apps (each app's Configure). Old links and flash messages land there. */
export default async function AppCardsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const params = new URLSearchParams();
  if (query.error) params.set("error", query.error);
  if (query.notice) params.set("notice", query.notice);
  const search = params.toString();
  redirect(`/apps${search ? `?${search}` : ""}`);
}
