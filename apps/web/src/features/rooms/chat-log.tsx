import type { ReactNode } from "react";
import { formatZoned } from "../../../../../modules/miniblog/time";
import { HELD_REASON_LABELS, chatInitials, messageBadges, messageTag, roomsImageUrl } from "../../../../../modules/rooms/badges";
import { BadgeChip } from "./badge-chip";
import type { RemoteBadge, RemoteChatMessage } from "./client";

/**
 * The admin chat log, drawn like the room chat: avatar (picture or initials), name, role label,
 * badges, the message it replies to, and held / hidden marks. The pinned message sits on top.
 */
export function ChatLog({
  messages,
  pinned,
  badges,
  publicUrl,
  zone,
  channelName,
  actions,
  empty = "No chat messages yet.",
}: {
  messages: RemoteChatMessage[];
  pinned?: RemoteChatMessage | null;
  badges: RemoteBadge[];
  publicUrl: string;
  zone: string;
  /** When the log mixes channels: each message's channel name. */
  channelName?: (channelId: string) => string;
  /** Buttons next to a message (Live controls: Hide / Restore). */
  actions?: (m: RemoteChatMessage) => ReactNode;
  empty?: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      {pinned ? (
        <div className="border-b border-line bg-[#fffbeb] px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#92400e]">📌 Pinned</p>
          <ChatLine m={pinned} badges={badges} publicUrl={publicUrl} zone={zone} channelName={channelName} />
        </div>
      ) : null}
      {messages.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">{empty}</p> : null}
      <ul className="divide-y divide-line/60">
        {messages.map((m) => (
          <li key={m.id} className={`flex items-start gap-2 px-3 py-2 ${m.held ? "bg-[#fffbeb]" : m.hidden ? "bg-canvas" : m.role || m.staff ? "bg-[#f5f7ff]" : ""}`}>
            <div className="min-w-0 flex-1">
              <ChatLine m={m} badges={badges} publicUrl={publicUrl} zone={zone} channelName={channelName} />
            </div>
            {actions ? <div className="shrink-0">{actions(m)}</div> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChatLine({ m, badges, publicUrl, zone, channelName }: { m: RemoteChatMessage; badges: RemoteBadge[]; publicUrl: string; zone: string; channelName?: (id: string) => string }) {
  const tag = messageTag(m);
  const shownBadges = messageBadges(m.badgeIds, badges);
  return (
    <div className="flex items-start gap-2">
      <Avatar name={m.name} url={roomsImageUrl(m.avatarUrl, publicUrl)} color={m.avatarColor ?? null} bot={m.role === "BOT"} staff={!!m.role && m.role !== "BOT"} />
      <div className="min-w-0 flex-1 text-sm">
        {m.replyTo ? (
          <p className="mb-0.5 truncate border-l-2 border-line pl-2 text-xs text-muted">
            <b className="font-semibold">{m.replyTo.name}</b> {m.replyTo.body}
          </p>
        ) : null}
        <p className="[overflow-wrap:anywhere]">
          <b className="font-semibold">{m.name}</b>
          {tag ? <span className={`ml-1 rounded px-1.5 py-px text-[11px] font-semibold ${m.role === "BOT" ? "bg-[#e0f2fe] text-[#075985]" : "bg-accent/10 text-accent"}`}>{tag}</span> : null}
          {shownBadges.map((b) => (
            <span key={b.id} className="ml-1 inline-block align-middle">
              <BadgeChip badge={b} />
            </span>
          ))}{" "}
          <span className={m.hidden ? "text-muted line-through" : ""}>{m.body}</span>
        </p>
        <p className="text-[11px] text-muted">
          {channelName ? `${channelName(m.channelId)} · ` : ""}
          {formatZoned(new Date(m.createdAt), zone)}
          {m.held ? <span className="ml-1 rounded bg-[#fef3c7] px-1 font-semibold text-[#92400e]">Held: {HELD_REASON_LABELS[m.heldReason ?? ""] ?? "review"}</span> : null}
          {m.hidden ? <span className="ml-1 rounded bg-canvas px-1 font-semibold">Hidden</span> : null}
          {m.reportCount ? <span className="ml-1">· {m.reportCount} report{m.reportCount === 1 ? "" : "s"}</span> : null}
        </p>
      </div>
    </div>
  );
}

function Avatar({ name, url, color, bot, staff }: { name: string; url: string | null; color: string | null; bot: boolean; staff: boolean }) {
  if (url) return <img src={url} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-full object-cover" />;
  return (
    <span
      aria-hidden="true"
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white ${staff ? "ring-2 ring-accent/40" : ""}`}
      style={{ background: color ?? (staff ? "#334155" : "#64748b") }}
    >
      {bot ? "🤖" : chatInitials(name)}
    </span>
  );
}
