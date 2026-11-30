"use server";

import type { AiInput } from "@pubcommand/ai";
import { appendPlatformAudit, type Prisma } from "@pubcommand/db";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { chatTitle, UPLOAD_MAX_BYTES, UPLOADS_PER_TURN, type UploadedForTurn } from "../../../../../modules/knowledge/brain-chat";
import { mainBrain } from "../main-brain/db";
import { requireBrainStaff } from "../main-brain/staff";
import { runBrainChatTurn, saveUploadAsNote, type StoredUpload } from "./server";
import { publishLive } from "./live-bus";

const UUID = /^[0-9a-f-]{36}$/i;
const MESSAGE_MAX = 40_000;

function go(path: string, kind: "error" | "notice", message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`);
}

/** Send a message (and files) to a chat; a new chat when chatId is empty. The answer streams in the background. */
export async function sendBrainChatMessage(formData: FormData) {
  const staff = await requireBrainStaff();
  const chatIdRaw = String(formData.get("chatId") ?? "");
  const text = String(formData.get("message") ?? "").replace(/\r\n/g, "\n").trim().slice(0, MESSAGE_MAX);
  const files = formData.getAll("files").filter((value): value is File => value instanceof File && value.size > 0);
  const back = UUID.test(chatIdRaw) ? `/brain/chat/${chatIdRaw}` : "/brain/chat";
  if (!text && files.length === 0) go(back, "error", "Type a message or attach a file.");
  if (files.length > UPLOADS_PER_TURN) go(back, "error", `Attach up to ${UPLOADS_PER_TURN} files at a time.`);
  const tooBig = files.find((file) => file.size > UPLOAD_MAX_BYTES);
  if (tooBig) go(back, "error", `${tooBig.name} is over ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`);

  let chatId = UUID.test(chatIdRaw) ? chatIdRaw : null;
  if (chatId) {
    const chat = await mainBrain((tx) => tx.mainBrainChat.findFirst({ where: { id: chatId!, createdById: staff.userId, deletedAt: null }, select: { id: true } }));
    if (!chat) go("/brain/chat", "error", "That chat no longer exists.");
    const running = await mainBrain((tx) => tx.mainBrainChatMessage.count({ where: { chatId: chatId!, status: "RUNNING" } }));
    if (running) go(back, "error", "Wait for the answer to finish before sending another message.");
  }

  // Files become Master Brain notes first, so the turn can read and cite them.
  const uploads: UploadedForTurn[] = [];
  const stored: StoredUpload[] = [];
  const pdfs: AiInput[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const saved = await saveUploadAsNote(file, staff);
    if ("error" in saved) {
      problems.push(saved.error);
      continue;
    }
    uploads.push(saved.upload);
    stored.push(saved.stored);
    if (saved.pdf) pdfs.push(saved.pdf);
  }
  if (!text && uploads.length === 0) go(back, "error", problems.join(" ") || "Nothing to send.");

  if (!chatId) {
    const chat = await mainBrain((tx) => tx.mainBrainChat.create({ data: { title: chatTitle(text, stored.map((u) => u.name)), createdById: staff.userId }, select: { id: true } }));
    chatId = chat.id;
  }
  const content = text || (stored.length ? `Here ${stored.length === 1 ? "is a file" : "are some files"} for the Brain.` : "");
  const [userMessage, assistantMessage] = await mainBrain(async (tx) => {
    const user = await tx.mainBrainChatMessage.create({ data: { chatId: chatId!, role: "user", content, uploads: stored as unknown as Prisma.InputJsonValue }, select: { id: true } });
    const assistant = await tx.mainBrainChatMessage.create({ data: { chatId: chatId!, role: "assistant", status: "RUNNING", content: "" }, select: { id: true } });
    await tx.mainBrainChat.update({ where: { id: chatId! }, data: { updatedAt: new Date() } });
    return [user, assistant];
  });
  after(() => runBrainChatTurn({ chatId: chatId!, userMessageId: userMessage.id, assistantMessageId: assistantMessage.id, staff: { userId: staff.userId, email: staff.email, role: staff.role }, uploads, pdfs }));
  const notice = problems.length ? `?error=${encodeURIComponent(`Not uploaded: ${problems.join(" ")}`)}` : "";
  redirect(`/brain/chat/${chatId}${notice}#latest`);
}

export async function renameBrainChat(formData: FormData) {
  const staff = await requireBrainStaff();
  const id = String(formData.get("chatId") ?? "");
  const title = String(formData.get("title") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!UUID.test(id) || !title) go("/brain/chat", "error", "Give the chat a name.");
  await mainBrain((tx) => tx.mainBrainChat.updateMany({ where: { id, createdById: staff.userId, deletedAt: null }, data: { title } }));
  redirect(`/brain/chat/${id}`);
}

export async function deleteBrainChat(formData: FormData) {
  const staff = await requireBrainStaff();
  const id = String(formData.get("chatId") ?? "");
  if (UUID.test(id)) await mainBrain((tx) => tx.mainBrainChat.updateMany({ where: { id, createdById: staff.userId }, data: { deletedAt: new Date() } }));
  go("/brain/chat", "notice", "Chat removed. Notes it saved stay in the Master Brain.");
}

/** Mark an answer that never finished (server restarted mid-turn) as failed, so a new message can be sent. */
export async function stopBrainChatAnswer(formData: FormData) {
  const staff = await requireBrainStaff();
  const id = String(formData.get("chatId") ?? "");
  if (!UUID.test(id)) redirect("/brain/chat");
  const chat = await mainBrain((tx) => tx.mainBrainChat.findFirst({ where: { id, createdById: staff.userId }, select: { id: true } }));
  if (chat) {
    const running = await mainBrain((tx) => tx.mainBrainChatMessage.findMany({ where: { chatId: id, status: "RUNNING" }, select: { id: true } }));
    await mainBrain((tx) => tx.mainBrainChatMessage.updateMany({ where: { chatId: id, status: "RUNNING" }, data: { status: "FAILED", error: "Stopped." } }));
    // Open streams end at once; later updates from a turn still running are ignored.
    for (const message of running) publishLive(message.id, { status: "FAILED", error: "Stopped." });
  }
  redirect(`/brain/chat/${id}`);
}

const FEEDBACK_NOTE_MAX = 4000;
const STRICT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Rate an answer: helpful (1) or not right (-1), with an optional note on what was wrong and what
 * is right. The nightly learning job (brain.chat-learn) reads it again: a correction becomes a
 * flagged Brain note.
 */
export async function rateBrainChatAnswer(input: { messageId: string; value: 1 | -1 | 0; note?: string }): Promise<{ ok: boolean; error?: string }> {
  const staff = await requireBrainStaff();
  const messageId = String(input?.messageId ?? "");
  const value = Number(input?.value);
  if (!STRICT_UUID.test(messageId) || ![1, -1, 0].includes(value)) return { ok: false, error: "That answer was not found." };
  const note = String(input?.note ?? "").trim().slice(0, FEEDBACK_NOTE_MAX) || null;
  const where = { id: messageId, role: "assistant", status: { not: "RUNNING" }, chat: { createdById: staff.userId, deletedAt: null } };
  const current = await mainBrain((tx) => tx.mainBrainChatMessage.findFirst({ where, select: { feedback: true, feedbackNote: true } }));
  if (!current) return { ok: false, error: "That answer was not found." };
  const nextNote = value === -1 ? note : null;
  // Only a new thumbs down or a new correction makes the learning job read the answer again.
  const relearn = value === -1 && (current.feedback !== -1 || current.feedbackNote !== nextNote);
  const updated = await mainBrain((tx) =>
    tx.mainBrainChatMessage.updateMany({
      where,
      data: value === 0 ? { feedback: null, feedbackNote: null, feedbackAt: null } : { feedback: value, feedbackNote: nextNote, feedbackAt: new Date(), ...(relearn ? { learnedAt: null, learnAttempts: 0 } : {}) },
    }),
  );
  if (updated.count !== 1) return { ok: false, error: "That answer was not found." };
  await appendPlatformAudit({ actorId: staff.userId, action: "main_brain_chat.feedback", targetType: "main_brain_chat_message", targetId: messageId, metadata: { value, withNote: Boolean(nextNote) } });
  return { ok: true };
}
