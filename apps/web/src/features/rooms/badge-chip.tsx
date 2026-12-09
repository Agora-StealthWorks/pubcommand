/** A user badge as the room chat draws it: an outlined chip in the badge's color, icon first. */
export function BadgeChip({ badge, size = "sm" }: { badge: { name: string; color: string; icon: string }; size?: "sm" | "md" }) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border bg-white font-semibold leading-tight ${size === "md" ? "px-2.5 py-1 text-sm" : "px-1.5 py-px text-[11px]"}`}
      style={{ borderColor: badge.color, color: badge.color }}
      title={badge.name}
    >
      {badge.icon ? <span aria-hidden="true">{badge.icon}</span> : null}
      <span className="truncate">{badge.name || "Badge"}</span>
    </span>
  );
}
