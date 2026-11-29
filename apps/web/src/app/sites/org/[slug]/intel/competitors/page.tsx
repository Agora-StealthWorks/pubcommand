import { redirect } from "next/navigation";

/** The old per-brand publication (competitor) list is retired: videos and emails use iSpy's publisher list. */
export default function RetiredCompetitorsPage() {
  redirect("/ispy/publishers");
}
