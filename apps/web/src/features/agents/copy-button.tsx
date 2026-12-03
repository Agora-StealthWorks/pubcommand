"use client";

import { useState } from "react";

/** A "Copy" button for a value shown next to it (the MCP address, an mcp.json entry, a command). */
export function CopyButton({ value, label = "Copy", className = "" }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <button type="button" onClick={copy} aria-live="polite" className={`inline-flex min-h-11 shrink-0 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold text-ink ${className}`}>
      {copied ? "Copied" : label}
    </button>
  );
}
