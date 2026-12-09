SET lock_timeout = '5s';

-- Live Rooms: a person's chat role in each organization (none | moderator | host | admin | guest_expert).
ALTER TABLE "memberships" ADD COLUMN "chatroom_role" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_chatroom_role_check" CHECK ("chatroom_role" IN ('none', 'moderator', 'host', 'admin', 'guest_expert'));

-- Website members: the public name and picture shown in Live Rooms chat.
ALTER TABLE "web_members" ADD COLUMN "display_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "web_members" ADD COLUMN "avatar_asset_id" UUID;
ALTER TABLE "web_members" ADD COLUMN "avatar_color" TEXT;
ALTER TABLE "web_members" ADD COLUMN "display_name_changed_at" TIMESTAMP(3);
ALTER TABLE "web_members" ADD CONSTRAINT "web_members_avatar_asset_id_fkey" FOREIGN KEY ("avatar_asset_id") REFERENCES "web_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "web_members_avatar_asset_id_idx" ON "web_members"("avatar_asset_id");
