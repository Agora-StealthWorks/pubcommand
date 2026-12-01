import { redirect } from "next/navigation";

/** The old "Publishers & gurus" page (per-brand renames) was replaced by the read-only standard records view. */
export default function OldDirectoryPage(): never {
  redirect("/promo-studio/publishers");
}
