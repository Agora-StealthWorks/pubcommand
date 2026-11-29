import { moduleRegistry } from "@pubcommand/modules";
import { KB_FEATURES } from "../../../../../modules/support/platform-kb";
import { renderNote } from "../brain/markdown";

/** Shared bits of the reader (app.<root>/support) and the console editor. */

export function appName(moduleId: string | null): string | null {
  if (!moduleId) return null;
  return moduleRegistry.getById(moduleId)?.name ?? KB_FEATURES.find((feature) => feature.key === moduleId)?.name ?? moduleId;
}

/** Tutorial Markdown → safe HTML (sanitized like Brain notes; no scripts or styles). */
export function ArticleBody({ body }: { body: string }) {
  const { html } = renderNote(body, () => null);
  return <div className="brain-prose" dangerouslySetInnerHTML={{ __html: html }} />;
}
