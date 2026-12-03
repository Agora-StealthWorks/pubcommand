"use server";

import { appendPlatformAudit } from "@pubcommand/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkListingUrl, MCP_LISTINGS_SETTING, readMcpListings, writeMcpListings, type McpListings } from "./mcp-listings";
import { superAdminCtx } from "./platform-access";

const PAGE = "/agents/connectors";

function back(kind: "error" | "notice", message: string): never {
  redirect(`${PAGE}?${kind}=${encodeURIComponent(message)}`);
}

/** Console → AI Agents MCP → Connectors: the Claude and ChatGPT directory listing addresses. Super admins only. */
export async function saveMcpListings(formData: FormData) {
  const ctx = await superAdminCtx();
  if (!ctx) back("error", "Only super admins can change the directory listings.");
  const next: McpListings = {};
  for (const field of ["claudeUrl", "chatgptUrl"] as const) {
    const checked = checkListingUrl(field, String(formData.get(field) ?? ""));
    if (!checked.ok) back("error", checked.error);
    if (checked.url) next[field] = checked.url;
  }
  const before = await readMcpListings();
  const saved = await writeMcpListings(next, ctx.userId);
  await appendPlatformAudit({
    actorId: ctx.userId,
    action: "agents.mcp_listings.updated",
    targetType: "platform_setting",
    targetId: MCP_LISTINGS_SETTING,
    metadata: { before, after: saved },
  });
  revalidatePath(PAGE);
  back("notice", "Directory listings saved. The Connect cards use them now.");
}
