import { platformTx, rawPrisma, type Prisma } from "@pubcommand/db";
import { strToU8, zipSync } from "fflate";
import {
  configureAgent,
  createDocument,
  createSecret,
  createTool,
  deleteDocument,
  deleteTool,
  ElevenLabsError,
  getDocumentText,
  updateDocument,
  updateTool,
  type ElevenClient,
  type Fetch,
} from "../../../../../modules/support/elevenlabs";
import { decryptSecret, encryptSecret, secretHint } from "../../../../../modules/support/keys";
import { AGENTS_ONLY, PLATFORM_WIDE, articleDocs, platformSupportGuide, platformSupportTools, platformWebhookToolConfig } from "../../../../../modules/support/platform-kb";
import { contentHash, docFileName, type Doc } from "../../../../../modules/support/render";
import { planPush, planSummary } from "../../../../../modules/support/sync";
import { authSecret } from "../support/guard";
import { mintPlatformSupportKey } from "./api-keys";
import { audienceNames } from "./data";
import { regenerateOrgAppsArticle } from "./org-apps";

/**
 * Platform Support on ElevenLabs, built on Support Knowledge's client and push plan.
 * One platform API key (encrypted with AUTH_SECRET, PlatformSetting `support_elevenlabs`).
 * Each access profile with an ElevenLabs agent id gets: one knowledge document per tutorial in
 * the profile's audiences (pushed by content hash), the webhook tools get_user_context,
 * search_tutorials and get_tutorial (calling the read API with the profile's key, held in an
 * ElevenLabs workspace secret, and the person's context token from the widget's dynamic
 * variables), and the Platform Support guide as its prompt. Without a key, the same documents
 * download as a bundle.
 */

export const ELEVENLABS_SETTING = "support_elevenlabs";

export type ElevenSetting = { apiKeyEnc: string; keyHint: string };

export async function readElevenSetting(): Promise<ElevenSetting | null> {
  const row = await rawPrisma().platformSetting.findUnique({ where: { key: ELEVENLABS_SETTING } });
  const value = (row?.value ?? null) as Partial<ElevenSetting> | null;
  if (!value?.apiKeyEnc) return null;
  return { apiKeyEnc: value.apiKeyEnc, keyHint: value.keyHint ?? "…" };
}

export async function connectElevenLabs(input: { apiKey: string; actorId: string }): Promise<void> {
  const apiKey = input.apiKey.trim();
  const value = { apiKeyEnc: encryptSecret(apiKey, authSecret()), keyHint: secretHint(apiKey) };
  await rawPrisma().platformSetting.upsert({ where: { key: ELEVENLABS_SETTING }, create: { key: ELEVENLABS_SETTING, value, updatedById: input.actorId }, update: { value, updatedById: input.actorId } });
}

export async function disconnectElevenLabs(): Promise<void> {
  await rawPrisma().platformSetting.deleteMany({ where: { key: ELEVENLABS_SETTING } });
  // Secrets lived in that workspace: the next connection makes new ones.
  await platformTx((tx) => tx.platformSupportProfile.updateMany({ data: { remoteSecretId: null } }));
}

function client(setting: ElevenSetting, fetchImpl: Fetch = fetch as unknown as Fetch): ElevenClient {
  return { apiKey: decryptSecret(setting.apiKeyEnc, authSecret()), baseUrl: process.env.ELEVENLABS_API_BASE || undefined, fetch: fetchImpl };
}

/** The tutorials as knowledge documents, only those in these audiences. */
export async function supportDocs(audiences: readonly string[]): Promise<Doc[]> {
  const [rows, names] = await Promise.all([
    platformTx((tx) => tx.platformSupportArticle.findMany({ where: { archivedAt: null }, select: { slug: true, title: true, summary: true, body: true, category: true, audience: true, moduleId: true } })),
    audienceNames(),
  ]);
  return articleDocs(rows, audiences, names);
}

export type PushResult = { create: number; update: number; remove: number; unchanged: number; held: number; tools: number; agentConfigured: boolean; warnings: string[]; errors: string[] };

function message(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}

export async function pushProfileToElevenLabs(input: { profileId: string; force?: boolean; origin: string; fetchImpl?: Fetch }): Promise<PushResult> {
  const setting = await readElevenSetting();
  if (!setting) throw new Error("Connect ElevenLabs first (the platform's API key), or download the bundle and upload it by hand.");
  const profile = await platformTx((tx) => tx.platformSupportProfile.findFirst({ where: { id: input.profileId, archivedAt: null } }));
  if (!profile) throw new Error("That profile no longer exists.");
  const eleven = client(setting, input.fetchImpl);
  await regenerateOrgAppsArticle().catch(() => undefined);
  const docs = await supportDocs(profile.audiences);
  const rows = await platformTx((tx) => tx.platformSupportSyncDoc.findMany({ where: { profileId: profile.id, kind: "doc" } }));
  const plan = planPush(docs, rows, { force: input.force });
  const result: PushResult = { ...planSummary(plan), tools: 0, agentConfigured: false, warnings: [], errors: [] };
  const where = (docKey: string, kind = "doc") => ({ profileId_kind_docKey: { profileId: profile.id, kind, docKey } });
  const prefix = `[${profile.name.slice(0, 40)}]`;
  const nameOf = (d: Doc) => `${prefix} ${d.name}`.slice(0, 250);

  const saved = async (d: Doc, remoteId: string) => {
    const remoteHash = contentHash(await getDocumentText(eleven, remoteId).catch(() => d.text));
    const data = { name: nameOf(d), remoteId, contentHash: d.hash, remoteHash, status: "synced", error: null, lastPushedAt: new Date() };
    await platformTx((tx) => tx.platformSupportSyncDoc.upsert({ where: where(d.docKey), create: { profileId: profile.id, kind: "doc", docKey: d.docKey, ...data }, update: data }));
  };
  const failed = async (d: Doc, error: unknown) => {
    result.errors.push(`${d.docKey}: ${message(error)}`);
    await platformTx((tx) =>
      tx.platformSupportSyncDoc.upsert({
        where: where(d.docKey),
        create: { profileId: profile.id, kind: "doc", docKey: d.docKey, name: nameOf(d), contentHash: d.hash, status: "error", error: message(error) },
        update: { status: "error", error: message(error) },
      }),
    );
  };
  for (const d of plan.create) {
    try {
      await saved(d, await createDocument(eleven, nameOf(d), d.text));
    } catch (error) {
      await failed(d, error);
    }
  }
  for (const { doc: d, row } of plan.update) {
    try {
      await updateDocument(eleven, row.remoteId as string, nameOf(d), d.text);
      await saved(d, row.remoteId as string);
    } catch (error) {
      if (error instanceof ElevenLabsError && error.status === 404) {
        try {
          await saved(d, await createDocument(eleven, nameOf(d), d.text));
        } catch (inner) {
          await failed(d, inner);
        }
      } else await failed(d, error);
    }
  }
  for (const row of plan.remove) {
    try {
      if (row.remoteId) await deleteDocument(eleven, row.remoteId);
      await platformTx((tx) => tx.platformSupportSyncDoc.delete({ where: { id: row.id } }));
    } catch (error) {
      result.errors.push(`${row.docKey} (remove): ${message(error)}`);
    }
  }

  // Tools: a fresh profile key is made and stored only as an ElevenLabs workspace secret (never here, never shown).
  let secretId = profile.remoteSecretId;
  if (!secretId) {
    try {
      const minted = mintPlatformSupportKey();
      secretId = await createSecret(eleven, `${profile.name.slice(0, 60)} Platform Support key`, `Bearer ${minted.key}`);
      await platformTx((tx) => tx.platformSupportProfile.update({ where: { id: profile.id }, data: { keyHash: minted.hash, keyPrefix: minted.prefix, keyCreatedAt: new Date(), remoteSecretId: secretId } }));
      if (profile.keyHash) result.warnings.push("The profile's key was replaced by one stored in ElevenLabs; a key copied earlier no longer works.");
    } catch (error) {
      result.errors.push(`tools secret: ${message(error)}`);
    }
  }
  const toolRows = await platformTx((tx) => tx.platformSupportSyncDoc.findMany({ where: { profileId: profile.id, kind: "tool" } }));
  const previousToolIds = toolRows.map((r) => r.remoteId).filter((id): id is string => Boolean(id));
  if (secretId) {
    for (const tool of platformSupportTools()) {
      const config = platformWebhookToolConfig(tool, { apiBase: input.origin, secretId });
      const hash = contentHash(JSON.stringify(config));
      const row = toolRows.find((r) => r.docKey === tool.name);
      try {
        let remoteId = row?.remoteId ?? null;
        if (remoteId && row?.contentHash === hash && !input.force) continue;
        if (remoteId) await updateTool(eleven, remoteId, config);
        else remoteId = await createTool(eleven, config);
        result.tools += 1;
        const data = { name: tool.name, remoteId, contentHash: hash, status: "synced", error: null, lastPushedAt: new Date() };
        await platformTx((tx) => tx.platformSupportSyncDoc.upsert({ where: where(tool.name, "tool"), create: { profileId: profile.id, kind: "tool", docKey: tool.name, ...data }, update: data }));
      } catch (error) {
        result.errors.push(`tool ${tool.name}: ${message(error)}`);
      }
    }
    const wanted = new Set(platformSupportTools().map((tool) => tool.name));
    for (const row of toolRows.filter((r) => !wanted.has(r.docKey))) {
      try {
        if (row.remoteId) await deleteTool(eleven, row.remoteId);
        await platformTx((tx) => tx.platformSupportSyncDoc.delete({ where: { id: row.id } }));
      } catch (error) {
        result.errors.push(`tool ${row.docKey} (remove): ${message(error)}`);
      }
    }
  }

  if (profile.remoteAgentId) {
    try {
      const [attached, ownTools] = await Promise.all([
        platformTx((tx) => tx.platformSupportSyncDoc.findMany({ where: { profileId: profile.id, kind: "doc", remoteId: { not: null }, status: "synced" } })),
        platformTx((tx) => tx.platformSupportSyncDoc.findMany({ where: { profileId: profile.id, kind: "tool", remoteId: { not: null } } })),
      ]);
      await configureAgent(eleven, profile.remoteAgentId, {
        prompt: platformSupportGuide({ personaName: profile.personaName, apiBase: input.origin, withTools: ownTools.length > 0, agentContext: profile.agentContext }),
        docs: attached.map((row) => ({ id: row.remoteId as string, name: row.name || row.docKey })),
        ownToolIds: ownTools.map((row) => row.remoteId as string),
        previousOwnToolIds: previousToolIds,
      });
      result.agentConfigured = true;
    } catch (error) {
      result.errors.push(`agent: ${message(error)}`);
    }
  } else result.warnings.push("No ElevenLabs agent id on this profile: documents and tools were uploaded but not attached to an agent.");

  await platformTx((tx) =>
    tx.platformSupportProfile.update({ where: { id: profile.id }, data: { lastPushedAt: new Date(), lastPushResult: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue } }),
  );
  return result;
}

/** The hand-upload bundle for one profile's audiences (default: platform-wide): README, guide, tool definitions and one Markdown file per tutorial. */
export async function supportBundle(origin: string, audiences: readonly string[] = [PLATFORM_WIDE, AGENTS_ONLY], label = "pubcommand-support", agentContext = ""): Promise<{ filename: string; bytes: Uint8Array; documents: number }> {
  const docs = await supportDocs(audiences);
  const tools = platformSupportTools();
  const files: Record<string, Uint8Array> = {
    "README.txt": strToU8(
      [
        `Platform Support knowledge bundle (audiences: ${audiences.join(", ")}).`,
        "",
        "1. In ElevenLabs (or any AI chat tool), create or open the support agent.",
        "2. Paste guide.md into its system prompt.",
        "3. Upload every file in documents/ to its knowledge base.",
        "4. Optional, recommended: create a workspace secret holding \"Bearer <the profile's pcs_ key>\" and add each tool from tools-elevenlabs.json as a webhook tool with an Authorization header from that secret.",
        "   The tools take the person's context token from the conversation's dynamic variable user_context_token, which the PubCommand chat widget sets.",
        "",
        `Generated ${new Date().toISOString()}. Download again after tutorials change.`,
      ].join("\n"),
    ),
    "guide.md": strToU8(platformSupportGuide({ apiBase: origin, agentContext })),
    "tools-elevenlabs.json": strToU8(JSON.stringify(tools.map((tool) => platformWebhookToolConfig(tool, { apiBase: origin, secretId: "<your secret id>" })), null, 2)),
  };
  docs.forEach((d, i) => {
    files[`documents/${docFileName(d, i)}`] = strToU8(d.text);
  });
  return { filename: `${label}.zip`, bytes: zipSync(files, { level: 6 }), documents: docs.length };
}
