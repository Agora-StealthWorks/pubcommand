import { readAvatar } from "@pubcommand/db";
import { readSession } from "@/lib/auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A person's profile picture (Your settings), on every host. Only signed-in people see pictures.
 * The URL carries ?v=<updated time>, so the browser keeps it for a long time (private cache only).
 * No picture: 404, and the page shows initials instead.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!UUID.test(userId)) return new Response("Not found", { status: 404 });
  const auth = await readSession({ touch: false });
  if (!auth.user) return new Response("Sign in to see pictures.", { status: 401 });
  const avatar = await readAvatar(userId);
  if (!avatar) return new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store" } });
  return new Response(Buffer.from(avatar.data), {
    headers: {
      "content-type": avatar.mime,
      "cache-control": "private, max-age=31536000, immutable",
      "last-modified": avatar.updatedAt.toUTCString(),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
