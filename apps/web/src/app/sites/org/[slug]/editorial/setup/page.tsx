import { redirect } from "next/navigation";
import { setupRedirect } from "@/features/calendar/setup-sections";

/** The Calendar has no Setup tab any more: its sections live in Settings → Calendar. Old links land there. */
export default async function SetupRedirectPage({ searchParams }: { searchParams: Promise<{ tab?: string; error?: string; notice?: string }> }) {
  redirect(setupRedirect(await searchParams));
}
