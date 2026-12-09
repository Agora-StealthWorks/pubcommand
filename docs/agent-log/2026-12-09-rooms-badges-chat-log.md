# 2026-12-09: Live Rooms user badges, chat log, question box

What shipped (branch `claude/rooms-badges-chatlog`):

- Live Rooms → **User badges** (`/rooms/badges`): badges per brand in Webinar Rooms (PRODUCT / PAID / MANUAL), live chip preview, member search for MANUAL.
- Room → **Chat** reads chat first: the **Chat log** drawn like the room chat (avatars, role labels, badges, replies, held/hidden, pinned on top), settings in a side column. Live controls' chat list uses the same look.
- Room → Chat → **Moderator chat above the room chat** (`modChat`); room → Settings → **Question box title** / **Line under the title**.

Open:

- Webinar Rooms' `GET rooms/<id>/channels` lists only `kind: CHANNEL`, so the moderator chat (STAFF) is found as "messages in a channel of this room that is not listed". If Rooms starts listing STAFF channels with `kind`, the label still works (`channelLabel`).
- A pinned message older than the channel's latest 200 does not show on top.

Lesson: in a worktree-isolated agent, shell commands that `cd` elsewhere and then run git (or that mix git with `$var` paths) are refused; read other repos' files directly instead of `git -C`.
