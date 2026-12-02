"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { tabActive, type TabRule } from "@/features/navigation/tab-active";

/**
 * A page tab that highlights itself from the browser's current address. Use it for every tab bar drawn by a
 * layout: layouts are not re-rendered on navigation, so a highlight computed on the server goes stale.
 */
export function TabLink({
  className = "",
  activeClassName,
  inactiveClassName,
  children,
  ...rule
}: TabRule & { className?: string; activeClassName: string; inactiveClassName: string; children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const search = useSearchParams();
  const active = tabActive(pathname, search, rule);
  return (
    <Link href={rule.href} aria-current={active ? "page" : undefined} className={`${className} ${active ? activeClassName : inactiveClassName}`}>
      {children}
    </Link>
  );
}

/**
 * A Brain folder that opens when the address's `folder` is it or one of its subfolders. Read in the browser for the
 * same reason as TabLink: the folder tree is drawn by a layout that is not re-rendered on navigation.
 */
export function FolderDetails({ path, className, children }: { path: string; className?: string; children: React.ReactNode }) {
  const folder = useSearchParams().get("folder");
  const open = Boolean(folder && (folder === path || folder.startsWith(`${path}/`)));
  return (
    <details open={open} className={className}>
      {children}
    </details>
  );
}
