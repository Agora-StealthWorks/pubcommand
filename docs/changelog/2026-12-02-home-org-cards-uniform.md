---
title: "Home page organization cards look the same"
date: 2026-12-02
summary: "On your home page, every organization card now has the same blue Open button and the same black line under its logo, whatever that organization's brand color is."
apps: [home]
---

- `apps/web/src/app/sites/app/page.tsx`: the **Open** button uses the platform accent (`bg-accent`) instead of the
  organization's primary color, and the logo banner always has a 4px black bottom border (it was the brand color, or
  none). The brand color still fills the banner when an organization only has a logo for dark backgrounds or no logo.
