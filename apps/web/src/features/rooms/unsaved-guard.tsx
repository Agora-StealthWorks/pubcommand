"use client";

import { useEffect } from "react";

/** A form's name for the warning: its first heading, or "another section". */
function formName(form: HTMLFormElement): string {
  return form.querySelector("h2, h3")?.textContent?.trim() || "another section";
}

/**
 * Pages with several forms (each with its own Save) lose a change made in one form when another
 * form is saved: only the pressed form is sent. This warns first, and before leaving the page.
 * Inputs tied to a form by the `form` attribute count for that form.
 */
export function UnsavedGuard() {
  useEffect(() => {
    const dirty = new Set<HTMLFormElement>();
    const owner = (el: EventTarget | null) => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el.form : null);
    const onChange = (e: Event) => {
      const form = owner(e.target);
      if (form) dirty.add(form);
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      const others = [...dirty].filter((f) => f !== form && f.isConnected);
      if (others.length && !window.confirm(`You have unsaved changes in ${others.map(formName).join(", ")}. Saving here will not save them. Save here anyway?`)) {
        e.preventDefault();
        return;
      }
      dirty.clear();
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if ([...dirty].some((f) => f.isConnected)) e.preventDefault();
    };
    document.addEventListener("input", onChange, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, []);
  return null;
}
