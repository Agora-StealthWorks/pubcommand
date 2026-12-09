SET lock_timeout = '5s';

-- Live Rooms: the name shown on a staff member's chat messages instead of the role ("Publisher"). Empty = the role's name.
ALTER TABLE "memberships" ADD COLUMN "chatroom_label" TEXT NOT NULL DEFAULT '';
