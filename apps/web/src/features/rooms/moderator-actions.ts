"use server";

import { appendOrgAudit, tenantDb } from "@pubcommand/db";
import { redirect } from "next/navigation";
import { chatroomRoleLabel, cleanChatroomLabel, isChatroomRole } from "@/features/live-rooms-sso/roles";
import { roomsAction, withMessage } from "./guard";

/**
 * Live Rooms → Moderators: a person's chat role and label. Writes the one record, the membership's
 * chatroom_role / chatroom_label (the same fields Settings → Users and Console → Users edit).
 */
export async function saveModeratorAction(formData: FormData) {
  const back = "/rooms/moderators";
  const ctx = await roomsAction("rooms.manage", back);
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("chatroomRole") ?? "");
  if (!isChatroomRole(role)) redirect(withMessage(back, "error", "Choose a chat role."));
  const label = cleanChatroomLabel(formData.get("chatroomLabel"));
  if (label === null) redirect(withMessage(back, "error", "Use a chat label of 24 characters or fewer."));
  if (userId === ctx.actorId) redirect(withMessage(back, "error", "You cannot change your own chat role."));
  const db = tenantDb(ctx.resolved.id);
  const member = await db.membership.findFirst({ where: { userId, status: { in: ["ACTIVE", "INVITED"] } }, select: { id: true, chatroomRole: true, chatroomLabel: true } });
  if (!member) redirect(withMessage(back, "error", "That person is not in this organization."));
  if (await db.aiAgent.count({ where: { userId } })) redirect(withMessage(back, "error", "AI agents cannot have a Live Rooms chat role."));
  if (member.chatroomRole === role && member.chatroomLabel === label) redirect(back);
  await db.membership.updateMany({ where: { id: member.id }, data: { chatroomRole: role, chatroomLabel: label } });
  await appendOrgAudit(ctx.resolved.id, {
    actorId: ctx.actorId,
    action: "member.chatroom_role.changed",
    targetType: "membership",
    targetId: member.id,
    metadata: { userId, from: member.chatroomRole, to: role, label, via: "rooms", app: "rooms" },
  });
  redirect(withMessage(back, "notice", `Chat role saved: ${chatroomRoleLabel(role)}${label ? ` ("${label}")` : ""}.`));
}
