import { redirect } from "next/navigation";
import { movedAdminPath } from "@/features/navigation/admin-nav";

/** Moved: publishers, publications and gurus are the console's Publications menu now. Old links land there. */
export default async function MovedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  redirect(movedAdminPath("/ispy/publications", query.toString())!);
}
