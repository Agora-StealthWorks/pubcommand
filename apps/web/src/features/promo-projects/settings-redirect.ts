import { redirect } from "next/navigation";

const PAGE = "/settings/calendar";

/**
 * Back to Settings → Calendar for a brand ("default" for the organization default), at a section (`#stages`,
 * `#schedules`, `#sched-<publication id>`), with a message and any extra query values. Shared by the page's actions
 * (not a server action itself, so it lives outside the "use server" files).
 */
export function back(brandId: string | null, hash: string, message: { error?: string; notice?: string }, extra: Record<string, string> = {}): never {
  const params = new URLSearchParams({ brand: brandId ?? "default", ...extra });
  if (message.error) params.set("error", message.error);
  if (message.notice) params.set("notice", message.notice);
  redirect(`${PAGE}?${params.toString()}${hash}`);
}
