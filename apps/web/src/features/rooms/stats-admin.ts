import { readAgentFromRequest, readStaff, staffReady } from "@/lib/auth";
import { canResetRoomStats } from "../../../../../modules/rooms/stats";

/**
 * True when the person on this request may reset a room's stats: a PubCommand platform admin
 * (super admin or admin) with a ready staff session, as themselves (not impersonating) and not an
 * AI agent. Organization admins never may. The Stats page uses it to show the button, and the
 * reset actions check it again.
 */
export async function mayResetRoomStats(ctx: {
  auth: { user: { id: string }; session: { mfaVerified: boolean } | null };
  impersonatingHere: unknown;
}): Promise<boolean> {
  const [staff, agent] = await Promise.all([readStaff(ctx.auth.user.id), readAgentFromRequest()]);
  return canResetRoomStats({
    staffRole: staff?.role,
    staffReady: staffReady(staff, ctx.auth.session),
    impersonating: Boolean(ctx.impersonatingHere),
    agent: Boolean(agent),
  });
}
