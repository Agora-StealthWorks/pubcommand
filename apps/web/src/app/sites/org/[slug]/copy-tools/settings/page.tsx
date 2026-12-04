import { notFound, redirect } from "next/navigation";
import { copyToolsContext } from "@/features/copy-tools/context";

/** The copy platform email moved to organization Settings → Calendar (per brand). Old links land there. */
export default async function CopyEmailSettingsMoved({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const context = await copyToolsContext(slug);
  if (!context.ok) notFound();
  redirect(`/settings/calendar?brand=${context.viewer.brandId}#email`);
}
