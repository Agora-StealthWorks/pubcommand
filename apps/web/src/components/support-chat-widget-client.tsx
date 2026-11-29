"use client";

import { useEffect, useRef } from "react";

/**
 * Mounts the staff-set widget snippet. HTML put in with innerHTML never runs its scripts, so
 * each <script> is re-created as a real script element (src and attributes copied), the way a
 * pasted embed code expects. Every <elevenlabs-convai> element gets the signed-in person's
 * context as its `dynamic-variables` attribute (merged over any the snippet already sets).
 * Removed again when the page unmounts.
 */
export function SupportChatWidgetClient({ html, variables }: { html: string; variables: Record<string, string> }) {
  const ref = useRef<HTMLDivElement>(null);
  const serialized = JSON.stringify(variables);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const template = document.createElement("template");
    template.innerHTML = html;
    const vars = JSON.parse(serialized) as Record<string, string>;
    if (Object.keys(vars).length) {
      for (const element of Array.from(template.content.querySelectorAll("elevenlabs-convai"))) {
        let existing: Record<string, unknown> = {};
        try {
          existing = JSON.parse(element.getAttribute("dynamic-variables") ?? "{}") as Record<string, unknown>;
        } catch {
          existing = {};
        }
        element.setAttribute("dynamic-variables", JSON.stringify({ ...existing, ...vars }));
      }
    }
    const added: Node[] = [];
    for (const node of Array.from(template.content.childNodes)) {
      if (node instanceof HTMLScriptElement) {
        const script = document.createElement("script");
        for (const attr of Array.from(node.attributes)) script.setAttribute(attr.name, attr.value);
        if (!node.src) script.textContent = node.textContent;
        document.body.appendChild(script);
        added.push(script);
      } else {
        host.appendChild(node);
        added.push(node);
      }
    }
    return () => {
      for (const node of added) node.parentNode?.removeChild(node);
    };
  }, [html, serialized]);
  return <div ref={ref} data-support-widget="" className="fixed bottom-4 right-4 z-50 print:hidden" />;
}
