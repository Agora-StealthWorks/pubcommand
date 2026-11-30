import { moduleRegistry } from "@pubcommand/modules";
import { KB_FEATURES } from "../../../../../modules/support/platform-kb";
import { renderNote } from "../brain/markdown";

/** Shared bits of the reader (app.<root>/support) and the console editor. */

/** "Last updated November 29, 2026": when the article's content last changed (a repository sync or a staff edit). */
export function lastUpdatedLabel(date: Date | string): string {
  const day = new Date(date).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
  return `Last updated ${day}`;
}

export function appName(moduleId: string | null): string | null {
  if (!moduleId) return null;
  return moduleRegistry.getById(moduleId)?.name ?? KB_FEATURES.find((feature) => feature.key === moduleId)?.name ?? moduleId;
}

/** Tutorial Markdown → safe HTML (sanitized like Brain notes; no scripts or styles). */
export function ArticleBody({ body }: { body: string }) {
  const { html } = renderNote(body, () => null);
  return <div className="brain-prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
