# PubCommand Extension (Chrome)

PubCommand in the browser: one Chrome extension, **PubCommand Extension**, with features inside it. Today it has one feature, **VidRipper**; more are added to the same extension.

## Getting it
- `app.<root>/extension` (the one address for every organization): **Download the extension (.zip)** (`GET /api/extension/download`), then chrome://extensions → Developer mode → **Load unpacked** → the `pubcommand-extension` folder, and pin it. VidRipper (and the console's VidRipper) links there ("Get the extension"), and so does Downloads (user menu → Downloads, `app.<root>/downloads`).
- The download carries no key and no organization: it is the same for everyone and only knows PubCommand's app address (`config.js`). To update, download again, replace the folder's files and reload it in chrome://extensions.

## Signing in
- The popup's **Sign in to PubCommand** opens Chrome's sign-in window on `app.<root>/extension/connect`. Signed-out people get the PubCommand login page first. The page lists the organizations and brands the extension will be able to work in; **Connect** creates a key for that person (`pcx_…`) and hands it to the extension (Chrome's `launchWebAuthFlow`; the key goes only to the extension's own `https://<id>.chromiumapp.org/connected` address).
- Keys belong to a person, not an organization (`extension_tokens`, a platform table; only the SHA-256 is stored). They stop working when revoked, or when the person is disabled or deleted. **Sign out** in the popup revokes that browser's key; **Sign out everywhere** on `app.<root>/extension` revokes them all. Audited (platform audit): `extension.signed_in`, `extension.signed_out`, `extension.signed_out_everywhere`, target type `extension_token`.

## Organizations and brands
- People often belong to several organizations. `GET /api/extension/me` (Bearer key) lists every organization the person is an active member of (not suspended or deleted), each brand there, and which features they can use in it. Platform staff who manage the Brain also get the admin console's workspace (its VidRipper).
- The popup's **Organization and brand** picker shows them all ("Organization — Brand") and remembers the choice in the browser. Every feature call names the organization and brand, and access is checked again on that call.

## Features
- Each feature is a module: `features/<id>.js` registers on `self.PCFeatures[id]` in the service worker, the popup draws its panel from `FEATURE_PANELS[id]`, and the server lists the feature per brand (`apps/web/src/features/extension/workspaces.ts`, `EXTENSION_FEATURES`). The code lives in `apps/web/src/features/extension/package.ts`.
- **VidRipper** (`vidripper`; needs the VidRipper app with `vidripper.write` in that brand): **Capture this page's video** finds the video on the open page (Wistia, Brightcove, Vidalytics, player iframes, media the player loaded, `<video>`), takes the visible top of the page (the headline) and its hero text in the person's own browser, and sends them to `POST /api/extension/vidripper/capture`. Works on Cloudflare-protected pages because the page is read in the browser. The panel has a **Creative code** field (it links the promo's stats; see `modules/intel/README.md`) and a field to **paste a page or video link**, which is captured like a paste on the Videos page. The new video opens in a tab on the organization's own address. Every capture from the page also sends the **whole page** top to bottom (scrolled and stitched in the browser), which becomes the capture's PDF. Under **HTML Transcript Page?**, **Capture Transcript** sends the page's copy instead of looking for a video (for promo pages that carry their transcript as text). **Non-Agora** turns the creative code field into **Promo name** for promos from outside Agora. See `modules/intel/README.md`.

## Rules
- The extension's API (`/api/extension/*`) takes only the Bearer key, never cookies, and answers CORS for the extension. It is allowed through the admin console's staff gate (it checks its own key).
- Captured pages, screenshots and text belong to the organization and brand picked, like any capture there.
