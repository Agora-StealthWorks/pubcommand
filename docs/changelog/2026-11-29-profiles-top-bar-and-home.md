---
title: Your profile, a new top bar and home page, and VidRipper as its own app
date: 2026-11-29
summary: Add your picture, position and social links in Your settings, from the menu under your picture at the top right. Switch organization and brand from the top bar, and click the PubCommand logo to see all your organizations and what's new. VidRipper now has its own place in the menu.
apps: [account, dashboard, getting-help, vidripper, intel, extension]
---

- **Your settings** (`app.<root>/account`; an organization's `/account` redirects there): picture (`user_avatars`, cropped to 256 px in the browser, served by `GET /api/avatar/<userId>`), name, position, primary organization, social links (X, LinkedIn, Facebook, Instagram, YouTube, website) and password. Email is read-only. Data `packages/db/src/profile.ts`, rules `packages/core/src/profile.ts`, actions `server/account-actions.ts`; audited `account.profile.updated` (field names only), `account.avatar.*`, `account.password.*`.
- **Top bar**: the organization switcher and the **Brand** picker, then the user menu at the far right (`components/user-menu.tsx`: Your settings, Downloads, Support, Log out) (in the phone menu on small screens). The switcher no longer holds brands or account links.
- **Sidebar**: PubCommand's logo links to the app home (`/?home=1`); the current brand's logo (Settings → Brands → Brand defaults) sits under it.
- **App home** (`app.<root>/`): organization cards with brand logos and Open (primary organization first), What's new (latest changelog entries; full list at `/whats-new`), quick links. One-organization non-staff people still go straight in after login.
- **Downloads** (`/downloads`, `features/downloads/items.ts`): the PubCommand Extension today.
- **VidRipper** is its own organization app (module `vidripper`, `/vidripper`, `vidripper.read` / `vidripper.write`, plan entitlement `vidripper`). Pages re-export iSpy's video pages; access via `intelAccess(need, slug, "vidripper")`, so it also opens with iSpy on. Switches, plans, overrides, role grants and exclusions were copied from iSpy. Old `/ispy/videos` links redirect.
- Migration `20261129210000_user_profiles`. See `docs/ARCHITECTURE.md` (The signed-in shell, The app host) and `modules/vidripper/README.md`.
