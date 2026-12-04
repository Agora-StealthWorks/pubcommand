import { NextResponse } from "next/server";
import { copyToolsContext } from "@/features/copy-tools/context";
import { findPlatform } from "@/features/copy-tools/data";
import { platformDocx } from "@/features/copy-tools/docx";
import { platformView } from "@/features/copy-tools/send";
import { displayDate, platformFilename } from "../../../../../../../../../../../modules/copy-tools/platform";

/** The platform's "COPY PLATFORM" Word document (the same one its email attached). */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; platformId: string }> }) {
  const { slug, platformId } = await params;
  const context = await copyToolsContext(slug);
  if (!context.ok) return NextResponse.json({ error: context.error }, { status: context.status });
  const platform = await findPlatform(context.viewer, platformId);
  if (!platform) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const view = await platformView(context.viewer, platform);
  const buffer = await platformDocx({
    date: displayDate(platform.platformDate ? platform.platformDate.toISOString().slice(0, 10) : ""),
    copywriter: view.copywriter,
    promoTitle: view.title,
    publication: view.publication,
    format: view.sections.format,
    gurus: view.gurus,
    sections: view.sections,
  });
  const filename = platformFilename(view.title, platform.versionNo);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="${filename.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "private, no-store",
    },
  });
}
