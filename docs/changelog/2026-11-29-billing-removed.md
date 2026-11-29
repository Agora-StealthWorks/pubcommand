---
title: The Billing page is gone
date: 2026-11-29
summary: PubCommand no longer has a Billing page, because there are no plans to bill through it. It no longer shows up anywhere, and its help guide is gone too.
apps: [settings, console]
---

- Removed the `billing` module (`modules/billing`), its organization page (`/billing`), its viewport fixture, its tutorial (`docs/tutorials/billing.md`, archived on the next sync), its Pro-plan seed entry and its admin-role ordering.
- Migration `20261129250000_remove_billing_app` deletes every row that pointed at it: `plan_modules`, `organization_modules`, `organization_app_access`, `member_app_access`, `role_app_overrides`, group app rows, `billing.*` role permissions, exclusions and platform role template grants, `known_modules` entries and its app card.
- Plans stay as rows (every organization keeps one; it sets the apps it starts with), changed by super admins on an organization's console page.
