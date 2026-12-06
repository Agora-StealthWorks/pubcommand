import { runStructured } from "@pubcommand/ai";
import { Prisma, appendOrgAudit, tenantDb } from "@pubcommand/db";
import { normalizeQuestion } from "../../../../../modules/support/gaps";
import { FAQ_IMPORT_SYSTEM, FAQ_SCHEMA, cleanPairs, faqPrompt, splitForFaq, type FaqPair } from "../../../../../modules/support/faq-import";
import { logAiUsage } from "../ai/usage";
import { ensureSettings } from "./data";
import { saveRecord } from "./records";

export type FaqImportStatus = {
  status: "running" | "done" | "failed";
  file: string;
  at: string;
  created?: number;
  skipped?: number;
  gapsAnswered?: number;
  truncated?: boolean;
  reason?: string;
};

type Scope = { organizationId: string; brandId: string; brandName: string; actorId: string };

async function setStatus(scope: Scope, value: FaqImportStatus) {
  await tenantDb(scope.organizationId).supportSettings.updateMany({ where: { brandId: scope.brandId }, data: { lastFaqImport: value as unknown as Prisma.InputJsonValue } });
}

/** An import that says "running" for longer than this is treated as stopped (the server restarted mid-import). */
const RUNNING_MAX_MS = 15 * 60_000;

export function isStuck(status: FaqImportStatus | null, now = Date.now()): boolean {
  return status?.status === "running" && now - new Date(status.at).getTime() > RUNNING_MAX_MS;
}

export async function faqImportRunning(scope: Scope): Promise<boolean> {
  const row = await tenantDb(scope.organizationId).supportSettings.findFirst({ where: { brandId: scope.brandId }, select: { lastFaqImport: true } });
  const status = (row?.lastFaqImport ?? null) as FaqImportStatus | null;
  return status?.status === "running" && !isStuck(status);
}

/** Audit metadata keeps the file type only: export file names often carry a customer's name. */
export function fileKind(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1]!.toLowerCase() : name === "Google file" ? "google" : "text";
}

export async function markFaqImportRunning(scope: Scope, file: string) {
  await ensureSettings(scope.organizationId, scope.brandId);
  await setStatus(scope, { status: "running", file, at: new Date().toISOString() });
}

/**
 * Read the text with the AI, part by part, and save every new question as a DRAFT record
 * (source faq-import). Questions already in Support Knowledge are skipped; an open gap with the
 * same question is linked to its new draft and marked answered.
 */
export async function runFaqImport(scope: Scope, file: string, text: string): Promise<void> {
  const db = tenantDb(scope.organizationId);
  try {
    const existing = await db.supportRecord.findMany({ where: { brandId: scope.brandId, status: { not: "archived" } }, select: { title: true } });
    const known = new Set(existing.map((r) => normalizeQuestion(r.title)).filter(Boolean));
    const { parts, truncated } = splitForFaq(text);
    const pairs: FaqPair[] = [];
    let lastError = "";
    for (const [i, part] of parts.entries()) {
      const answer = await runStructured<{ faqs: unknown[] }>({
        feature: "support.faq-import",
        system: FAQ_IMPORT_SYSTEM,
        input: [{ type: "text", text: faqPrompt(scope.brandName, file, part, i + 1, parts.length) }],
        schema: FAQ_SCHEMA as unknown as Record<string, unknown>,
        effort: "low",
        maxTokens: 16000,
      });
      if ("usage" in answer && answer.usage) await logAiUsage({ organizationId: scope.organizationId, moduleId: "support", feature: "support.faq-import", actorId: scope.actorId, usage: answer.usage });
      if (answer.status !== "ok") {
        lastError = answer.reason;
        continue;
      }
      const cleaned = cleanPairs(answer.data.faqs, new Set([...known, ...pairs.map((p) => normalizeQuestion(p.question))]));
      pairs.push(...cleaned);
    }
    if (!pairs.length && lastError) throw new Error(lastError);

    let created = 0;
    let skipped = 0;
    let gapsAnswered = 0;
    for (const pair of pairs) {
      const key = normalizeQuestion(pair.question);
      const result = await saveRecord(
        { organizationId: scope.organizationId, brandId: scope.brandId, actorId: scope.actorId, canPublish: false },
        null,
        { category: pair.category, audience: pair.audience, status: "draft", title: pair.question, body: pair.answer, tags: "faq-import" },
        { source: "faq-import", sourceRef: `faq:${key.slice(0, 200)}`, note: `Imported from ${file}` },
      ).catch((error: unknown) => {
        // The same question saved by another import at the same moment: skip it. Anything else is a real failure.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { ok: false as const, error: "duplicate" };
        throw error;
      });
      if (!result.ok) {
        skipped += 1;
        continue;
      }
      created += 1;
      const answered = await db.supportGap.updateMany({ where: { brandId: scope.brandId, normalized: key, status: "open" }, data: { status: "resolved", recordId: result.id, resolvedAt: new Date() } });
      gapsAnswered += answered.count;
    }
    await setStatus(scope, { status: "done", file, at: new Date().toISOString(), created, skipped, gapsAnswered, truncated });
    await appendOrgAudit(scope.organizationId, { actorId: scope.actorId, action: "support.faq.imported", targetType: "brand", targetId: scope.brandId, metadata: { kind: fileKind(file), created, skipped, gapsAnswered, truncated } });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[support] faq import failed", scope.organizationId, reason);
    await setStatus(scope, { status: "failed", file, at: new Date().toISOString(), reason: reason.slice(0, 300) });
  }
}
