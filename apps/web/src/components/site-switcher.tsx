"use client";

import { useRef, useState } from "react";
import type { SwitcherLink, SwitcherModel } from "@/features/navigation/switcher";
import { useDropdown } from "./use-dropdown";

/** Above this many organizations, the switcher shows a search box. */
const SEARCH_FROM = 7;

/**
 * Where you are, and where else you can go: every organization you can open (the super admin
 * sees all of them), the Platform console (staff) and all workspaces. Your settings and Log out
 * are in the user menu.
 *
 * `bar` (the default) is the compact button in the top bar, with a menu that drops down.
 * `inline` is a plain <details> that opens in place, for the phone menu (and works before JS loads).
 */
export function SiteSwitcher({ model, variant = "bar" }: { model: SwitcherModel; variant?: "bar" | "inline" }) {
  return variant === "inline" ? <InlineSwitcher model={model} /> : <BarSwitcher model={model} />;
}

function BarSwitcher({ model }: { model: SwitcherModel }) {
  const root = useRef<HTMLDivElement>(null);
  const { open, toggle, buttonRef } = useDropdown(root);
  return (
    <div ref={root} className="relative" data-testid="site-switcher">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="pc-site-switcher"
        onClick={toggle}
        className="flex min-h-11 max-w-[14rem] items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1 text-left hover:bg-canvas"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-medium uppercase leading-3 tracking-wide text-muted">{model.currentKind}</span>
          <span className="block truncate text-sm font-semibold text-ink">{model.currentLabel}</span>
        </span>
        <span aria-hidden className="text-xs text-muted">
          ▾
        </span>
        <span className="sr-only">Switch organization or site</span>
      </button>
      {open ? (
        <div id="pc-site-switcher" className="absolute right-0 top-full z-40 mt-1 w-72 max-w-[calc(100vw-1.5rem)] rounded-lg border border-line bg-white shadow-lg">
          <SwitcherList model={model} />
        </div>
      ) : null}
    </div>
  );
}

function InlineSwitcher({ model }: { model: SwitcherModel }) {
  return (
    <details className="group rounded-lg border border-line bg-white" data-testid="site-switcher-inline">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-1.5 hover:bg-canvas [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-medium text-muted">{model.currentKind}</span>
          <span className="block truncate text-sm font-semibold text-ink">{model.currentLabel}</span>
        </span>
        <span aria-hidden className="text-xs text-muted transition-transform group-open:rotate-180">
          ▾
        </span>
        <span className="sr-only">Switch organization or site</span>
      </summary>
      <div className="border-t border-line">
        <SwitcherList model={model} />
      </div>
    </details>
  );
}

function SwitcherList({ model }: { model: SwitcherModel }) {
  const [query, setQuery] = useState("");
  const others = [model.console, model.chooser].filter((link): link is SwitcherLink => Boolean(link));
  const organizations = filterOrganizations(model.organizations, query);
  return (
    <div className="py-1">
      {model.organizations.length > 0 ? (
        <>
          <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Organizations</p>
          {model.organizations.length > SEARCH_FROM ? (
            <div className="px-2 pb-1">
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find an organization"
                aria-label="Find an organization"
                className="min-h-9 w-full rounded-md border border-line px-2 text-sm"
              />
            </div>
          ) : null}
          <ul className="max-h-[60vh] overflow-y-auto">
            {organizations.map((org) => (
              <li key={org.key}>
                <SwitchLink link={org} />
              </li>
            ))}
            {organizations.length === 0 ? <li className="px-3 py-2 text-sm text-muted">Nothing matches “{query}”.</li> : null}
          </ul>
        </>
      ) : null}
      {others.length > 0 ? (
        <ul className={model.organizations.length > 0 ? "mt-1 border-t border-line pt-1" : ""}>
          {others.map((link) => (
            <li key={link.key}>
              <SwitchLink link={link} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Organizations whose name (or hint, e.g. "Suspended") matches. */
function filterOrganizations(organizations: SwitcherLink[], query: string): SwitcherLink[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return organizations;
  return organizations.filter((org) => org.label.toLowerCase().includes(needle) || org.hint?.toLowerCase().includes(needle));
}

function SwitchLink({ link }: { link: SwitcherLink }) {
  return (
    <a
      href={link.href}
      aria-current={link.current ? "page" : undefined}
      className={`flex min-h-10 items-center gap-2 px-3 py-1 text-sm ${link.current ? "bg-[#f1f4fb] font-semibold text-[#1e3a8a]" : "text-ink hover:bg-canvas"}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{link.label}</span>
        {link.hint ? <span className="block truncate text-xs font-normal text-muted">{link.hint}</span> : null}
      </span>
      {link.current ? (
        <span aria-hidden className="text-xs">
          ✓
        </span>
      ) : null}
    </a>
  );
}
