/**
 * Sidebar pieces that show in both the full and the collapsed menu (globals.css: pc-hide-collapsed,
 * pc-show-collapsed, pc-only-light, pc-only-dark).
 */
import { BrandLogo } from "./brand";

/**
 * A menu item's icon: the round images staff uploaded (Console → Apps → Menu & icons), a light and
 * a dark version that follow the theme, else the built-in emoji.
 */
export function NavIcon({ emoji, light, dark }: { emoji: string; light?: string | null; dark?: string | null }) {
  const lightSrc = light ?? dark ?? null;
  const darkSrc = dark ?? light ?? null;
  if (!lightSrc || !darkSrc) {
    return (
      <span aria-hidden className="inline-flex w-6 shrink-0 justify-center">
        {emoji}
      </span>
    );
  }
  const img = "h-6 w-6 shrink-0 rounded-full object-cover";
  if (lightSrc === darkSrc) return <img src={lightSrc} alt="" aria-hidden className={img} />;
  return (
    <span aria-hidden className="inline-flex w-6 shrink-0">
      <img src={lightSrc} alt="" className={`pc-only-light ${img}`} />
      <img src={darkSrc} alt="" className={`pc-only-dark ${img}`} />
    </span>
  );
}

/** Two letters in a circle for console menu items (Pr, Pu…), shown only in the collapsed menu. */
export function NavInitial({ label, always = false }: { label: string; /** Also in the full menu (console icons on, no icon uploaded). */ always?: boolean }) {
  return (
    <span className={always ? "inline-flex shrink-0" : "pc-show-collapsed"} aria-hidden>
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-canvas text-[11px] font-semibold text-ink">{label.slice(0, 1).toUpperCase() + label.slice(1, 2).toLowerCase()}</span>
    </span>
  );
}

/** PubCommand's logo at the top of the sidebar; just the round mark when the menu is collapsed. */
export function SidebarLogo({ href }: { href: string }) {
  return (
    <a href={href} className="block" aria-label="PubCommand home: choose an organization">
      <span className="pc-hide-collapsed block">
        <BrandLogo fill themed className="w-full" />
      </span>
      <span className="pc-show-collapsed">
        <img src="/brand/icon.svg" alt="" className="mx-auto block h-8 w-8" />
      </span>
    </a>
  );
}
