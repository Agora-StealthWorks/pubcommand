# 2026-12-02: Sidebar collapse, dark mode, menu order and icons, Pub Size in the console menu

## Shipped

- Sidebar collapses to icons (desktop) with **Collapse menu**; **Dark mode** button at the bottom of the sidebar. Both per browser (`pc-sidebar`, `pc-theme`), applied before paint on `<html>`. Tailwind tokens are CSS variables; dark overrides for white and common light tints live in `app/globals.css`.
- Console → Apps → **Menu & icons** with two tabs: **Organizations menu** (drag sections and apps across sections, platform setting `sidebar_menu`; round light/dark icons per item on `app_cards`, migration `20261202130000_app_card_icons`) and **Admin console menu** (drag entries and pages within groups, platform setting `admin_menu`).
- Console **Reporting** is a group: Sales, **Pub Size**, Sources.
- [PR #118](https://github.com/Agora-StealthWorks/pubcommand/pull/118): merged, deployed (Railway SUCCESS, migration `20261202130000_app_card_icons` applied, health OK).

## Open

- Dark mode covers the shared surfaces and ~50 most common hard-coded tints. Rarer `bg-[#…]` / inline-style colors may still look light; fix as Stephen reports them.
- Dark/collapsed choices are per host (localStorage), so admin, app and each organization domain remember separately. A per-user setting would need a column on `users`.
- Console menu items have no icons (collapsed shows two letters). Could reuse the icon upload with `admin:` ids if wanted.
- UI review suggested moving the icon upload into each menu-order row (one list instead of two). Not done.

## Lesson

- dnd-kit: give `DndContext` an `id`, or its generated aria ids differ between server and client (hydration warning).
- In Playwright, drag handles must be on screen; for long lists use the keyboard sensor (focus handle, Space, arrows, Space).
- `prisma format` on the schema folder rewrites every file's alignment: run it on nothing, or revert the unrelated files.
