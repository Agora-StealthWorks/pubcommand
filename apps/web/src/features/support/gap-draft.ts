import { runStructured } from "@pubcommand/ai";
import { tenantDb } from "@pubcommand/db";
import { brandScope } from "../../../../../modules/knowledge/visibility";
import { GAP_DRAFT_SCHEMA, GAP_DRAFT_SYSTEM, gapDraftPrompt, type DraftSource } from "../../../../../modules/support/gap-draft";
import { scrubPersonal } from "../../../../../modules/support/faq-import";
import { noteToText } from "../../../../../modules/support/sources";
import { RECORD_CATEGORIES } from "../../../../../modules/support/taxonomy";
import { logAiUsage } from "../ai/usage";
import { getVisibleNote } from "../brain/notes";
import { searchNotes } from "../brain/search";
import { saveRecord } from "./records";
import { searchKnowledge } from "./search";

type Scope = { organizationId: string; brandId: string; brandName: string; actorId: string; brainEntitled: boolean };
type Draft = { found: boolean; title: string; answer: string; category: string; audience: string };

/** Ask the AI for an answer to one open gap; save it as a DRAFT record linked to the gap. */
export async function draftGapAnswer(scope: Scope, gapId: string): Promise<{ ok: true; recordId: string } | { ok: false; error: string }> {
  const db = tenantDb(scope.organizationId);
  const gap = await db.supportGap.findFirst({ where: { id: gapId, brandId: scope.brandId, status: "open" }, select: { id: true, question: true } });
  if (!gap) return { ok: false, error: "That gap is no longer open." };

  const sources: DraftSource[] = [];
  const hits = await searchKnowledge({ organizationId: scope.organizationId, brandId: scope.brandId, scope: { categories: RECORD_CATEGORIES, audiences: ["public", "member"] } }, gap.question, { k: 6, includeDrafts: true });
  for (const hit of hits) sources.push({ kind: "record", title: hit.title, text: hit.content });
  if (scope.brainEntitled) {
    const notes = await searchNotes({ organizationId: scope.organizationId, scope: brandScope(scope.brandId), query: gap.question, limit: 8 });
    for (const hit of notes.filter((n) => n.brandId === scope.brandId).slice(0, 3)) {
      const note = (await getVisibleNote(scope.organizationId, brandScope(scope.brandId), hit.id)) as { title: string; body: string } | null;
      if (note) sources.push({ kind: "brain", title: note.title, text: noteToText(note.body) });
    }
  }
  if (!sources.length) return { ok: false, error: "Nothing in Support Knowledge or the Brain covers this question yet. Write the answer by hand." };

  const result = await runStructured<Draft>({
    feature: "support.gap-draft",
    system: GAP_DRAFT_SYSTEM,
    input: [{ type: "text", text: gapDraftPrompt(scope.brandName, gap.question, sources) }],
    schema: GAP_DRAFT_SCHEMA as unknown as Record<string, unknown>,
    effort: "low",
    maxTokens: 4000,
  });
  if ("usage" in result && result.usage) await logAiUsage({ organizationId: scope.organizationId, moduleId: "support", feature: "support.gap-draft", actorId: scope.actorId, usage: result.usage });
  if (result.status !== "ok") return { ok: false, error: `The AI could not draft it: ${result.reason}` };
  if (!result.data.found || !result.data.answer.trim()) return { ok: false, error: "What you have does not answer this question. Write the answer by hand." };

  const saved = await saveRecord(
    { organizationId: scope.organizationId, brandId: scope.brandId, actorId: scope.actorId, canPublish: false },
    null,
    { category: result.data.category, audience: result.data.audience, status: "draft", title: scrubPersonal(result.data.title || gap.question).slice(0, 300), body: scrubPersonal(result.data.answer) },
    { source: "gap", note: "Drafted by AI from a gap" },
  );
  if (!saved.ok) return saved;
  await db.supportGap.updateMany({ where: { id: gap.id }, data: { status: "resolved", recordId: saved.id, resolvedAt: new Date() } });
  return { ok: true, recordId: saved.id };
}
