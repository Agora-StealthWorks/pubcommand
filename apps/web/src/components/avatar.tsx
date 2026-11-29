import { profileInitials } from "@pubcommand/core";

/** The picture URL for a person (served on every host by /api/avatar/<userId>), or null when they have none. */
export function avatarSrc(userId: string, version: number | null | undefined): string | null {
  return version ? `/api/avatar/${userId}?v=${version}` : null;
}

const SIZES = { xs: "h-7 w-7 text-[11px]", sm: "h-8 w-8 text-xs", md: "h-10 w-10 text-sm", lg: "h-16 w-16 text-xl", xl: "h-24 w-24 text-3xl" } as const;

/** Colors for the initials circle, picked from the name so a person keeps the same one. */
const COLORS = ["#1e3a8a", "#155e75", "#166534", "#854d0e", "#9a3412", "#6b21a8", "#9d174d", "#334155"];

function colorFor(seed: string): string {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}

/** A round profile picture, or the person's initials when they have not uploaded one. Decorative next to their name (alt=""). */
export function Avatar({
  src,
  name,
  email,
  size = "sm",
  label,
  className = "",
}: {
  src: string | null;
  name: string | null | undefined;
  email?: string | null;
  size?: keyof typeof SIZES;
  /** Set when the picture stands alone (no name beside it). */
  label?: string;
  className?: string;
}) {
  const base = `inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${SIZES[size]} ${className}`;
  if (src) {
    return <img src={src} alt={label ?? ""} className={`${base} bg-canvas object-cover`} width={96} height={96} />;
  }
  return (
    <span className={`${base} font-semibold text-white`} style={{ background: colorFor(name || email || "?") }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {profileInitials(name, email)}
    </span>
  );
}
