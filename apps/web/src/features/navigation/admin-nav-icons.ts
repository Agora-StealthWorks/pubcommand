import { navIconImages, type AppCardSettings } from "@/lib/apps";
import { adminIconId, adminIconItems } from "./admin-nav";

/** Uploaded round icons of the console menu's entries and pages, by key (Console → Apps → Menu & icons → Admin console menu). */
export function adminNavIconImages(settings: AppCardSettings): Record<string, { light: string | null; dark: string | null }> {
  return Object.fromEntries(adminIconItems().map((item) => [item.key, navIconImages(adminIconId(item.key), settings[item.id])]));
}
