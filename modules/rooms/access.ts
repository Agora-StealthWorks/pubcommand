import { can, type AccessScope, type AccessSubject } from "@pubcommand/core";

export const ROOMS_MODULE = "rooms";
export type RoomsPermission = "rooms.read" | "rooms.write" | "rooms.live" | "rooms.manage";

export function canRooms(subject: AccessSubject, scope: AccessScope, permission: RoomsPermission): boolean {
  return subject.entitledModuleIds.includes(ROOMS_MODULE) && can(subject, permission, scope);
}
