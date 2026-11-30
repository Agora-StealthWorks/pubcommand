---
title: Brand logos show again, and staff can set an organization's branding from the console
date: 2026-11-30
summary: Logos for a second brand in an organization (for example Grey Swan) now show on their Brand defaults page, and organization logos on the Home page load reliably. Platform staff can now add or change each brand's logos and main color from the console's organization page, under Branding.
apps: [pubsetup, dashboard, console]
---

- Image routes on organization hosts (`/settings/publication-setup/image/<kind>/<id>`, `/wiki/image/<kind>/<id>`, `/brand-logo/<brandId>`) scoped brand images to the brand picked in the switcher (`ctx.brand`), so a second brand's logo 404'd on its own Brand defaults page. They now look up the image's brand (`imageBrandId()`) and serve it when the person may see that brand (`visibleBrandIds()`: a brand-limited membership sees only its brand).
- Home's organization cards loaded logos from each organization's own host, which refuses suspended organizations and depends on that host's context. They now load from the app host: `/org-logo/<orgId>/<brandId>` (members of the organization, brand-limited members only their brand, and super admins).
- Console → Organizations → an organization → **Branding**: each brand's light and dark logos and main color, with previews (`/orgs/<id>/brand-logo/<brandId>/<light|dark>`, staff who can view organizations). Saving needs `platform.orgs.manage`, writes the brand's `pub_brand_branding` row, syncs the brand look (form themes, Mini-Blogs) and writes a platform audit row plus an organization audit row (`targetType: brand`).
