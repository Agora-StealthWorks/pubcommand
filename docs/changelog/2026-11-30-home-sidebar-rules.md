---
title: The home page fits who you are
date: 2026-11-30
summary: If you belong to just one organization, PubCommand now always takes you straight into it. PubCommand staff see the usual console menu on the home page, and people with several organizations see a simple page to pick one.
apps: [dashboard, console]
---

- `app/sites/app/page.tsx`: a non-staff person with exactly one active membership is always redirected to that organization (the `?home=1` exception is gone).
- `components/app-host-frame.tsx` (`AppHostShell`): platform staff (2FA done) get `AdminNav` with `base` set to the console's address (links go to the console, nothing highlighted) plus the organization switcher; everyone else gets the plain top bar (`AppHostBar`) and no sidebar. The app-host-only nav (`app-host-nav.tsx`) is removed.
