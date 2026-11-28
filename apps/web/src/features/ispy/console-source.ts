/** Where an email came from, for the console only (organizations never see this). */
export type SourceKey = "IMPORT" | "GMAIL" | "MACHINEMAIL" | "INBOUND" | "OTHER";

export const SOURCE_LABELS: Record<SourceKey, string> = {
  IMPORT: "iSpy import",
  GMAIL: "Gmail (legacy)",
  MACHINEMAIL: "MachineMail",
  INBOUND: "Inbound endpoint",
  OTHER: "Other",
};

export function sourceOf(email: { legacyId: string | null; providerMeta: unknown; receivedInbox?: { provider: string } | null }): SourceKey {
  if (email.legacyId) return "IMPORT";
  const provider = String(((email.providerMeta ?? {}) as Record<string, unknown>).provider ?? "").toLowerCase();
  if (provider === "gmail") return "GMAIL";
  if (provider === "machinemail") return "MACHINEMAIL";
  if (provider === "inbound") return "INBOUND";
  if (email.receivedInbox?.provider === "GMAIL_LEGACY") return "GMAIL";
  if (email.receivedInbox?.provider === "MACHINEMAIL") return "MACHINEMAIL";
  return "OTHER";
}

/** Prisma filter for one source. */
export function sourceWhere(source: SourceKey): Record<string, unknown> {
  switch (source) {
    case "IMPORT":
      return { legacyId: { not: null } };
    case "GMAIL":
      return { legacyId: null, receivedInbox: { provider: "GMAIL_LEGACY" } };
    case "MACHINEMAIL":
      return { legacyId: null, receivedInbox: { provider: "MACHINEMAIL" } };
    case "INBOUND":
      return { legacyId: null, receivedInbox: { provider: "MANUAL" } };
    default:
      return {};
  }
}
