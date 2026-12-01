import { redirect } from "next/navigation";

/** The old "Publishers & gurus" page was replaced by the read-only standard records view (/promo-studio/publishers). */
export default function OldConsoleDirectoryPage(): never {
  redirect("/promo-studio/publishers");
}
