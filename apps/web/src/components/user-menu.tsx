"use client";

import { useRef } from "react";
import type { UserMenuModel } from "@/features/navigation/user-menu";
import { Avatar } from "./avatar";
import { useDropdown } from "./use-dropdown";

const ICONS: Record<UserMenuModel["links"][number]["key"], string> = { settings: "⚙️", downloads: "⬇️", support: "❓" };

/**
 * Top right of every signed-in shell: your picture and name. Opens a menu with Your settings,
 * Downloads, Support and Log out. Escape or a click outside closes it.
 */
export function UserMenu({ model }: { model: UserMenuModel }) {
  const root = useRef<HTMLDivElement>(null);
  const { open, toggle, buttonRef } = useDropdown(root);
  const display = model.name || model.email;
  return (
    <div ref={root} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="pc-user-menu"
        onClick={toggle}
        className="flex min-h-11 max-w-[14rem] items-center gap-2 rounded-full border border-transparent py-1 pl-1 pr-2 text-sm font-medium text-ink hover:border-line hover:bg-canvas"
        data-testid="user-menu"
      >
        <Avatar src={model.avatarSrc} name={model.name} email={model.email} size="sm" />
        <span className="hidden min-w-0 truncate sm:inline">{display}</span>
        <span className="sr-only sm:hidden">Account menu for {display}</span>
        <span aria-hidden className="text-xs text-muted">
          ▾
        </span>
      </button>
      {open ? (
        <div id="pc-user-menu" className="absolute right-0 top-full z-40 mt-1 w-64 max-w-[calc(100vw-1.5rem)] rounded-lg border border-line bg-white py-1 shadow-lg">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Avatar src={model.avatarSrc} name={model.name} email={model.email} size="md" />
            <div className="min-w-0">
              {model.name ? <p className="truncate text-sm font-semibold">{model.name}</p> : null}
              <p className="truncate text-xs text-muted">{model.email}</p>
            </div>
          </div>
          <ul className="py-1">
            {model.links.map((link) => (
              <li key={link.key}>
                <a href={link.href} className="flex min-h-10 items-center gap-2 px-3 text-sm text-ink hover:bg-canvas">
                  <span aria-hidden className="w-5 text-center">
                    {ICONS[link.key]}
                  </span>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <form action="/api/auth/logout" method="post" className="border-t border-line pt-1">
            <button type="submit" className="flex min-h-10 w-full items-center gap-2 px-3 text-left text-sm text-ink hover:bg-canvas">
              <span aria-hidden className="w-5 text-center">
                ↪
              </span>
              Log out
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
