import { articleResponse } from "@/features/platform-support/api";

export const dynamic = "force-dynamic";

/** get_tutorial (ElevenLabs tool): one tutorial by ?slug=, narrowed to the person behind ?token=. Key: pcs_… */
export async function GET(request: Request) {
  return articleResponse(request);
}
