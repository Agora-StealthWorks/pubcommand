/** The extension calls these routes from its own origin (chrome-extension://…) with a Bearer key, never cookies. */
export const EXTENSION_CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, x-pubcommand-extension",
  "cache-control": "no-store",
};

export function extensionReply(status: number, body: unknown) {
  return Response.json(body, { status, headers: EXTENSION_CORS });
}

export const SIGNED_OUT = { error: "Your PubCommand sign-in ended. Sign in again from the extension." };
