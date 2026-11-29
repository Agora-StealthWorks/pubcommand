import { redirect } from "next/navigation";

/** The old per-brand publication (competitor) pages are retired: videos and emails use iSpy's publisher list. */
export default function RetiredCompetitorPage() {
  redirect("/ispy/publishers");
}
