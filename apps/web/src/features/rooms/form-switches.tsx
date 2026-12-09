"use client";

import { useEffect, useRef } from "react";

/**
 * Shows only the parts of the surrounding form that apply to what is picked. A part marked
 * `data-when="field=A|B"` shows while that field's value is A or B (a checkbox counts as "on").
 * Hidden parts are disabled too, so their fields are not sent.
 */
export function FormSwitches() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const update = () => {
      // Read the inputs themselves (FormData skips disabled ones, so a read-only form would hide everything).
      const valueOf = (field: string) => {
        const els = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[name="${field}"]`)];
        const picked = els.find((el) => (el instanceof HTMLInputElement && (el.type === "radio" || el.type === "checkbox") ? el.checked : true));
        return picked ? picked.value : "";
      };
      form.querySelectorAll<HTMLElement>("[data-when]").forEach((el) => {
        const [field = "", values = ""] = (el.dataset.when ?? "").split("=");
        const on = values.split("|").includes(valueOf(field));
        el.hidden = !on;
        // A read-only form stays disabled anyway: its outer fieldset disables everything inside.
        if (el instanceof HTMLFieldSetElement) el.disabled = !on;
      });
    };
    update();
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    return () => {
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
    };
  }, []);
  return <span ref={ref} hidden />;
}
