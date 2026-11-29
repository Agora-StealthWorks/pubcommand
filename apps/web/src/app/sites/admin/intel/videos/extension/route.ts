import { POST as orgPOST } from "@/app/sites/org/[slug]/intel/videos/extension/route";
import { withConsoleSlug } from "@/lib/console-params";

/** The admin console's copy of this org route; it runs in the console workspace. */
export const dynamic = "force-dynamic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function POST(request: Request, context: { params: Promise<any> }) {
  return orgPOST(request, { params: withConsoleSlug(context.params) });
}
