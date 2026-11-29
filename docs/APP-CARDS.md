# App cards and the dashboard

An organization's dashboard (the home page of `{slug}.pubcommand.com`) shows one card per app: the card artwork (2:1) with the app's name under it. Clicking a card opens the app.

## Who sees which card

A card appears only when all of these hold:

1. Staff left the card **on the dashboard** (Admin → Apps → the app's **Configure**).
2. The organization **has the app**: it is not switched off for everyone (Admin → Apps), its plan or a staff override includes it, and the organization has not switched it off in Settings → Apps.
3. The person may open the app (their role's permissions), and the app fits the brand's niche (ChartBuilder and Track Record are finance only).

Cards are in the order staff set. Turning a card off removes it from dashboards only; the app stays in the sidebar and keeps working.

## Admin → Apps

The platform console has an **Apps** page (`admin.pubcommand.com/apps`) for staff who manage apps (permission `platform.modules.manage`: super admins and Ops). The old `/app-cards` and `/plans` addresses redirect to it. It has two tabs.

**Apps** lists every app in dashboard order, each with its card, an "Available" or "Off for everyone" badge and an "On dashboards" badge.

- **Turn off for everyone / Turn on for everyone.** An app turned off for everyone cannot be opened by any organization, whatever its plan, a staff override or its own switch says: it leaves sidebars, dashboards, public pages, APIs and jobs at once, because the check sits in the one place entitlements are worked out (`loadEntitlementStates` in `packages/db/src/entitlements.ts`, rule in `moduleAllowed` in `packages/core/src/entitlements.ts`). Settings can never be turned off. No data is deleted; turning it back on restores the app where plans and switches allow it. Stored in `platform_settings` key `disabled_apps` as `{ disabled: [moduleId…] }`.
- **Configure** opens the card's settings:
  - **Rename the card.** The name also shows in the sidebar. Leaving it as the built-in name keeps the default.
  - **Turn it on or off the dashboard.**
  - **Upload card artwork**: PNG, JPEG or WebP, up to 2 MB, 2:1 (1200 × 600, or 2400 × 1200 for sharp screens). Other shapes are cropped to fit. **Remove upload** goes back to the default.
  - **Move it up or down** to set the dashboard order.

**Defaults by niche** sets, per niche (Finance, Health, General), which apps a new organization starts with switched on. The niche is picked when the organization is created and becomes its first brand's niche. Apps left out start switched off; the organization can turn them on in Settings → Apps. A niche without its own list uses the General list (**Use General instead** removes a niche's own list); with nothing saved, every app on the plan starts on. Existing organizations are not changed. Apps turned off for everyone stay off whatever is checked. Stored in `platform_settings` key `default_apps` as `{ byNiche: { finance?, health?, general? } }`; an older single list (`{ enabled }`) counts as General. Logic: `packages/core/src/app-availability.ts`.

**New apps.** Any app module with pages but no built-in card (today: Billing) is listed with a "New app" badge and starts off the dashboards. Turning it on adds its card to dashboards and the app to the sidebar under **More apps**, for organizations that have it. This is how a newly built app gets a card without a code change.

Defaults: the built-in apps are on, in the built-in order. Calendar, Brain, Wiki, Funnels, Mini-Blog, Forms, iSpy (the Intel app), Websites, Testimonials and Support Knowledge ship with artwork (`apps/web/public/brand/app-cards/`). Apps with neither an upload nor bundled artwork show a simple drawing.

## Where it lives

- Settings: the `app_cards` table (one row per app that staff changed; a platform table with no organization). Uploaded images are stored in the row and served from `/api/app-cards/{moduleId}?v=…` on every host.
- Logic: `apps/web/src/lib/apps.ts` (`visibleApps`, `dashboardCards`, `cardableApps`, `appCardImage`).
- Every save, upload, removal and move writes a platform audit row (`app_card.updated`, `app_card.image_uploaded`, `app_card.image_removed`, `app_card.moved`, target `app_card` / the module id). Turning an app off or on for everyone writes `platform.app.disabled` / `platform.app.enabled`, and saving niche defaults writes `platform.default_apps.changed` / `platform.default_apps.cleared` (target `platform_setting`).
