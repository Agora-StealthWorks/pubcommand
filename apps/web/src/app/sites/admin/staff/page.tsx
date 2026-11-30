import { redirect } from "next/navigation";

/** The Staff page moved into Users ("Staff only"). Old links and flash messages still land there. */
export default async function StaffPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const query = await searchParams;
  const params = new URLSearchParams({ staff: "1" });
  if (query.error) params.set("error", query.error);
  if (query.notice) params.set("notice", query.notice);
  redirect(`/users?${params.toString()}`);
}
