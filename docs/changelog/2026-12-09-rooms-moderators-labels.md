---
title: "Live Rooms: Moderators tab and staff chat labels"
date: 2026-12-09
summary: A new Moderators tab in Live Rooms lets you give people in your organization a chat role. You can also give someone a chat label like "Publisher", which shows on their messages instead of the role name.
apps: [rooms, settings]
---

- **Moderators tab:** `/rooms/moderators` (`rooms.manage`) lists the organization's people, each with a chat role and a chat label. It writes `memberships.chatroom_role` and the new `chatroom_label`, the same record that Settings → Users and Console → Users edit.
- **Chat labels:** up to 24 characters, editable on all three screens. Changes are audited as `member.chatroom_role.changed`, which now includes the label.
- **Sign-in token:** the staff sign-in token now carries `roles[].label` when a label is set.
- **Migration:** `20261213100000_chatroom_labels`.
