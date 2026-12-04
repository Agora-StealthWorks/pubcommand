import { NextResponse } from "next/server";
import { readAgentPassFromRequest } from "@/lib/auth";
import { researchContext } from "@/features/research/context";
import { linkedResearch } from "@/features/research/links";

/**
 * Research linked to a Big Idea or a promo project, for AI agents (list_linked_research). The same rules as the
 * Research cards: only research this agent may open, so owner-only research (linked to an idea with no project yet)
 * is listed only for the idea's owner. GET ?idea=<id> or ?promo_project=<id>.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!(await readAgentPassFromRequest())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { slug } = await params;
  const context = await researchContext(slug);
  if (!context.ok) return NextResponse.json({ error: context.error }, { status: context.status });
  const url = new URL(request.url);
  const idea = url.searchParams.get("idea") ?? "";
  const project = url.searchParams.get("promo_project") ?? "";
  if (!UUID.test(idea) && !UUID.test(project)) return NextResponse.json({ error: "Send idea or promo_project (an id)." }, { status: 400 });
  const items = await linkedResearch(context.viewer, UUID.test(idea) ? { ideaId: idea } : { promoProjectId: project });
  return NextResponse.json({
    research: items.map((r) => ({ id: r.id, name: r.name, cards: r.cards, sources: r.sources, owner_only: r.ownerOnly, access: r.access, page: `/research/${r.id}` })),
  });
}
