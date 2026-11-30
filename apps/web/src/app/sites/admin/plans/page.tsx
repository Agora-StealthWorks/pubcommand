import { redirect } from "next/navigation";

/**
 * Plans are no longer managed in the console: Admin → Apps decides which apps exist for everyone
 * and which a new organization starts with. Plan rows stay (every organization keeps its plan,
 * and new organizations get the default plan). Old links land on Apps.
 */
export default async function PlansPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const params = new URLSearchParams();
  if (query.error) params.set("error", query.error);
  if (query.notice) params.set("notice", query.notice);
  const search = params.toString();
  redirect(`/apps${search ? `?${search}` : ""}`);
}
