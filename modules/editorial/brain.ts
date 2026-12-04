/** Short Brain notes for saved calendar items. Facts only, as people entered them. */
import { itemCategoryLabel } from "./categories";
import { fmtDayFull, fmtTime } from "./dates";

const line = (label: string, value: string | number | null | undefined) =>
  value == null || value === "" ? null : `- **${label}:** ${value}`;

export function issueBrainNote(issue: {
  title: string;
  publicationCode: string;
  publicationName: string | null;
  mailDate: string | null;
  status: string;
  issueType: string | null;
  writer: string | null;
  subjectLines: string[];
  offer: string | null;
  notes: string | null;
}): { title: string; body: string } {
  const lines = [
    `Editorial issue on the Calendar.`,
    "",
    line("Publication", issue.publicationName ? `${issue.publicationName} (${issue.publicationCode})` : issue.publicationCode),
    line("Mail date", issue.mailDate ? fmtDayFull(issue.mailDate) : "Not scheduled"),
    line("Status", issue.status),
    line("Type", itemCategoryLabel(issue.issueType)),
    line("Writer", issue.writer),
    line("Subject lines", issue.subjectLines.length ? issue.subjectLines.join(" | ") : null),
    line("Offer", issue.offer),
    issue.notes ? `\n${issue.notes.trim().slice(0, 1200)}` : null,
  ].filter((l): l is string => l != null);
  return { title: `Issue: ${issue.title}`.slice(0, 180), body: lines.join("\n") };
}

export function eventBrainNote(event: {
  name: string;
  stage: string;
  eventType: string | null;
  format: string | null;
  marketingStart: string | null;
  eventDate: string | null;
  eventEnd: string | null;
  marketingEnd: string | null;
  startTime: string | null;
  channels: string[];
  hosts: string[];
  offer: string | null;
  notes: string | null;
  recurring: boolean;
  metrics: { peakAttendance: number | null; registrations: number | null; orders: number | null; revenue: number | null };
}): { title: string; body: string } {
  const when = event.eventDate
    ? `${fmtDayFull(event.eventDate)}${event.eventEnd && event.eventEnd !== event.eventDate ? ` to ${fmtDayFull(event.eventEnd)}` : ""}${event.startTime ? ` at ${fmtTime(event.startTime)}` : ""}`
    : "Not scheduled";
  const lines = [
    `Live event on the Calendar${event.recurring ? " (recurring)" : ""}.`,
    "",
    line("When", when),
    line("Marketing window", event.marketingStart || event.marketingEnd ? `${fmtDayFull(event.marketingStart)} to ${fmtDayFull(event.marketingEnd)}` : null),
    line("Stage", event.stage),
    line("Type", [event.eventType, event.format].filter(Boolean).join(" · ") || null),
    line("Channels", event.channels.join(", ") || null),
    line("Hosts", event.hosts.join(", ") || null),
    line("Offer", event.offer),
    line("Peak attendance", event.metrics.peakAttendance),
    line("Registrations", event.metrics.registrations),
    line("Orders", event.metrics.orders),
    event.metrics.revenue != null ? line("Revenue", `$${event.metrics.revenue.toLocaleString("en-US")}`) : null,
    event.notes ? `\n${event.notes.trim().slice(0, 1200)}` : null,
  ].filter((l): l is string => l != null);
  return { title: `Event: ${event.name}`.slice(0, 180), body: lines.join("\n") };
}

/** A finished CUB round: averaged, anonymous scores only. No reviewer names. */
export function cubBrainNote(round: {
  promoName: string;
  dueAt: string;
  count: number;
  averages: { label: string; value: number | null }[];
  overall: number | null;
}): { title: string; body: string } {
  const lines = [
    `CUB peer-review round on a promo draft (Calendar).`,
    "",
    line("Deadline", round.dueAt),
    line("Revisions received", round.count),
    ...round.averages.map((a) => line(`Average ${a.label.toLowerCase()} (0-10)`, a.value == null ? null : a.value.toFixed(1))),
    line("Average of all four (0-10)", round.overall == null ? null : round.overall.toFixed(1)),
  ].filter((l): l is string => l != null);
  return { title: `CUB round: ${round.promoName}`.slice(0, 180), body: lines.join("\n") };
}

/**
 * A promo project: what it is, who writes it and when it launches. Planning facts only: never draft copy, and only
 * for a project whose promo is live (a draft promo never reaches the Brain).
 */
export function projectBrainNote(project: {
  title: string;
  stage: string;
  format: string | null;
  publicationCode: string | null;
  publicationName: string | null;
  /** The Publications registry publication (promos.publication_ref_id). */
  registryPublicationId: string | null;
  gurus: string[];
  copywriters: string[];
  launchDate: string | null;
  launchEstimated: boolean;
  targetedDate: string | null;
  notes: string | null;
}): { title: string; body: string } {
  const lines = [
    `Promo project on the Calendar.`,
    "",
    line("Stage", project.stage),
    line("Format", project.format),
    line("Publication", [project.publicationCode, project.publicationName].filter(Boolean).join(" · ") || null),
    line("Publications registry", project.registryPublicationId ? `publication \`registry:publication:${project.registryPublicationId}\`` : null),
    line("Gurus", project.gurus.join(", ") || null),
    line("Copywriters", project.copywriters.join(", ") || null),
    line("Launch", project.launchDate ? `${fmtDayFull(project.launchDate)}${project.launchEstimated ? " (estimate)" : ""}` : null),
    line("Targeted", project.targetedDate ? fmtDayFull(project.targetedDate) : null),
    project.notes ? `\n${project.notes.trim().slice(0, 1200)}` : null,
  ].filter((l): l is string => l != null);
  return { title: `Promo: ${project.title}`.slice(0, 180), body: lines.join("\n") };
}
