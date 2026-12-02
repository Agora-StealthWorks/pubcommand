"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

/**
 * The look of PubCommand's own screens, on <html> as data attributes set before the first paint
 * (components/app-frame.tsx), so the page never flashes the other look:
 * - data-theme="dark": the person's choice in Your settings → Appearance (users.theme), the same on every host.
 * - data-sidebar="collapsed": the sidebar collapsed to its icons, remembered in this browser.
 */

export const SIDEBAR_KEY = "pc-sidebar";

/** Runs before paint on PubCommand's own screens. Never on customers' public pages (they have no AppFrame). */
export function themeScript(theme: "light" | "dark"): string {
  const dark = theme === "dark" ? 'd.setAttribute("data-theme","dark")' : 'd.removeAttribute("data-theme")';
  return `try{var d=document.documentElement;${dark};if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed")d.setAttribute("data-sidebar","collapsed")}catch(e){}`;
}

type SidebarState = {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
};

const Context = createContext<SidebarState>({ collapsed: false, setCollapsed: () => {} });

/** True inside the desktop sidebar; false in the phone menu, which never collapses. */
export const DesktopAsideContext = createContext(false);

/** `collapsed` is only true where the menu really is collapsed: the desktop sidebar. */
export function useSidebar(): SidebarState {
  const state = useContext(Context);
  const desktop = useContext(DesktopAsideContext);
  return desktop ? state : { ...state, collapsed: false };
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; the choice still applies to this page.
  }
}

export function SidebarStateProvider({ theme, children }: { theme: "light" | "dark"; children: React.ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);

  // Apply the theme and the remembered menu (the script did on a full load; a client-side move into
  // the app does not run it), and take them off when leaving the frame, so pages without it stay light.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    let saved = false;
    try {
      saved = window.localStorage.getItem(SIDEBAR_KEY) === "collapsed";
    } catch {
      saved = root.getAttribute("data-sidebar") === "collapsed";
    }
    if (saved) root.setAttribute("data-sidebar", "collapsed");
    setCollapsedState(saved);
    return () => {
      root.removeAttribute("data-theme");
      root.removeAttribute("data-sidebar");
    };
  }, [theme]);

  const setCollapsed = useCallback((value: boolean) => {
    setCollapsedState(value);
    if (value) document.documentElement.setAttribute("data-sidebar", "collapsed");
    else document.documentElement.removeAttribute("data-sidebar");
    remember(SIDEBAR_KEY, value ? "collapsed" : null);
  }, []);

  return <Context.Provider value={{ collapsed, setCollapsed }}>{children}</Context.Provider>;
}
