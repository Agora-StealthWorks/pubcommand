import { tenantDb } from "@pubcommand/db";
import { EDITOR_SOURCE_REGISTRY } from "../../../../../modules/pubsetup/fields";
import { contributorEditorIds } from "../wiki/data";

/**
 * Which Publication Setup editors a brand website leaves out (docs/DATA-MODEL.md, "Editors are registry gurus"):
 * - an editor made from a Publications registry guru (pubsetup_editors.source "publications_registry") until staff
 *   write its short bio: an editor added from Publications shows on the brand's website once it has a short bio;
 * - an editor that is a contributor-only registry guru (support staff seen in mail), like the wiki.
 * Editors staff made keep showing as before, bio or not.
 */
export async function websiteHiddenEditorIds(organizationId: string, editorIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(editorIds)];
  if (!ids.length) return new Set();
  const [registryMade, contributors] = await Promise.all([
    tenantDb(organizationId).pubEditor.findMany({ where: { id: { in: ids }, source: EDITOR_SOURCE_REGISTRY }, select: { id: true, shortBio: true } }),
    contributorEditorIds(ids),
  ]);
  const hidden = new Set(contributors);
  for (const e of registryMade) if (!e.shortBio?.trim()) hidden.add(e.id);
  return hidden;
}

/** The brand's editors and publications as a website shows them: hidden editors left out of both. */
export async function forWebsite<E extends { id: string }, P extends { editors: { id: string }[] }>(
  organizationId: string,
  editors: E[],
  publications: P[],
): Promise<{ editors: E[]; publications: P[] }> {
  const hidden = await websiteHiddenEditorIds(organizationId, [...editors.map((e) => e.id), ...publications.flatMap((p) => p.editors.map((e) => e.id))]);
  if (!hidden.size) return { editors, publications };
  return {
    editors: editors.filter((e) => !hidden.has(e.id)),
    publications: publications.map((p) => (p.editors.some((e) => hidden.has(e.id)) ? { ...p, editors: p.editors.filter((e) => !hidden.has(e.id)) } : p)),
  };
}
