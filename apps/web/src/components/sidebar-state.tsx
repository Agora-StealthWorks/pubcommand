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

export function SidebarStateProvider({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsedState] = useState(false);
  const [dark, setDarkState] = useState(false);

  // Apply the saved choices (the script did on a full load; a client-side move into the app does
  // not run it), and take them off again when leaving PubCommand's frame, so pages without it stay light.
  useEffect(() => {
    const root = document.documentElement;
    let savedDark = false;
    let savedCollapsed = false;
    try {
      savedDark = window.localStorage.getItem(THEME_KEY) === "dark";
      savedCollapsed = window.localStorage.getItem(SIDEBAR_KEY) === "collapsed";
    } catch {
      savedDark = root.getAttribute("data-theme") === "dark";
      savedCollapsed = root.getAttribute("data-sidebar") === "collapsed";
    }
    if (savedDark) root.setAttribute("data-theme", "dark");
    if (savedCollapsed) root.setAttribute("data-sidebar", "collapsed");
    setDarkState(savedDark);
    setCollapsedState(savedCollapsed);
    return () => {
      root.removeAttribute("data-theme");
      root.removeAttribute("data-sidebar");
    };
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
