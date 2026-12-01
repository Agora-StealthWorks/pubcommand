import { redirect } from "next/navigation";
import PublishersDirectory from "./publishers/page";

export const metadata = { title: "Publications · Publishers" };

/** Query keys the old Publishers & publications editor used: such links (and its actions' redirects) land on Manage. */
const MANAGE_KEYS = ["feed", "error", "notice"] as const;

/**
 * Console → Publications opens on the Publishers directory. Old links to the editor that used to live here
 * (/publications?feed=…, and its save redirects with a notice or error) go to Publications → Manage, query kept.
 */
export default async function PublicationsHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  if (MANAGE_KEYS.some((k) => query[k] !== undefined)) {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) qs.append(key, v);
    redirect(`/publications/manage?${qs.toString()}`);
  }
  return PublishersDirectory({ searchParams: Promise.resolve(query) });
}
