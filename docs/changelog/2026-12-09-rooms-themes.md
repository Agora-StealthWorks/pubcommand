---
title: "Live Rooms: shared themes, background pictures and a live preview"
date: 2026-12-09
summary: Rooms can now share themes. Make, copy, rename and delete them in Live Rooms → Themes, and pick a room's theme in its Settings. The theme editor shows a live preview as you type, has one-click colour sets, and can put a picture behind the page.
apps: [rooms]
---

- **Themes** (`/rooms/themes`, new tab in Live Rooms and in the module nav): the brand's themes (`ownerRef` = brand id) as cards with colour swatches and "Used by N rooms". **New theme** (from the brand's look), **Duplicate**, **Rename**, **Edit** (`/rooms/themes/<id>`) and **Delete** (only for a theme no room uses; a Webinar Rooms build without theme delete shows a message). New and duplicated themes carry the brand's top bar and chat rules (`brandShared` / `sharedParts`).
- **Room Settings → General → Theme** picks which of the brand's themes the room uses (`updateRoomAction` checks the theme is the brand's own, then sends `themeId`). The room's **Branding** tab edits the room's current theme and says how many rooms use it.
- **Theme editor** (`features/rooms/theme-editor.tsx`, shared by Branding and Themes): sections Logo, Colours (presets Navy and gold, Light, Dark; six colours under "Advanced colours"), Background, Fonts, Disclosure and the brand-wide Top bar. `THEME_FIELDS` gained `group`, `advanced` and `link`.
- **Background picture**: new theme fields `backgroundImageUrl` (https link or upload via `uploadRoomFile`; empty sends null, which clears it), `backgroundOverlay` (0–95, default 70) and `backgroundFixed` (default on), parsed by `parseThemeForm` and sent by `themeApiBody` / `themeCopyBody`. Needs Webinar Rooms a40471a or later; older builds ignore the fields.
- **Live preview** (`theme-preview.tsx`): an iframe of `{ROOMS_PUBLIC_URL}/preview/theme?id=<themeId>&t=<base64url JSON of the valid unsaved fields>` (`themePreviewBody`, `themePreviewUrl`), refreshed 300 ms after the last change, with a Desktop / Phone width toggle. No CSP change was needed: PubCommand sends no frame-src limits and Webinar Rooms no frame-ancestors.
- **Audit**: `rooms.theme.created|duplicated|renamed|updated|reset_to_brand|deleted` (target `room_theme`), `rooms.room.theme_changed` (target `room`). Theme delete calls `assertAgentMay("delete", "rooms")` first.
