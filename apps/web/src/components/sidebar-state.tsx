"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

/**
 * The sidebar's two remembered choices on this browser: collapsed to its icons (wider screens) and
 * the dark theme. Both live on <html> as data attributes, set before the first paint by
 * THEME_SCRIPT (components/app-frame.tsx), so the page never flashes the other look.
 */

export const SIDEBAR_KEY = "pc-sidebar";
export const THEME_KEY = "pc-theme";

/** Runs before paint on PubCommand's own screens. Never on customers' public pages (they have no AppFrame). */
export const THEME_SCRIPT = `try{var d=document.documentElement;if(localStorage.getItem("${THEME_KEY}")==="dark")d.setAttribute("data-theme","dark");if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed")d.setAttribute("data-sidebar","collapsed")}catch(e){}`;

type SidebarState = {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  dark: boolean;
  setDark: (value: boolean) => void;
};

const Context = createContext<SidebarState>({ collapsed: false, setCollapsed: () => {}, dark: false, setDark: () => {} });

export function useSidebar(): SidebarState {
  return useContext(Context);
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private windows can refuse storage; the choice still applies to this page.
  }
}

export function SidebarStateProvider({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);
  const [dark, setDarkState] = useState(false);

  // The script already set the attributes; read them back into state after hydration.
  useEffect(() => {
    const root = document.documentElement;
    setCollapsedState(root.getAttribute("data-sidebar") === "collapsed");
    setDarkState(root.getAttribute("data-theme") === "dark");
  }, []);

  const setCollapsed = useCallback((value: boolean) => {
    setCollapsedState(value);
    if (value) document.documentElement.setAttribute("data-sidebar", "collapsed");
    else document.documentElement.removeAttribute("data-sidebar");
    remember(SIDEBAR_KEY, value ? "collapsed" : null);
  }, []);

  const setDark = useCallback((value: boolean) => {
    setDarkState(value);
    if (value) document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
    remember(THEME_KEY, value ? "dark" : null);
  }, []);

  return <Context.Provider value={{ collapsed, setCollapsed, dark, setDark }}>{children}</Context.Provider>;
}
