import { articleResponse } from "@/features/platform-support/api";

export const dynamic = "force-dynamic";

/** One PubCommand Support tutorial, full text. Key: pcs_… */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return articleResponse(request, slug);
}
