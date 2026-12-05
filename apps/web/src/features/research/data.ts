import { tenantDb } from "@pubcommand/db";
import { normalizeKeyPoints, type CardType, type KeyPoint } from "../../../../../modules/research/extract";
import type { ExportProject } from "../../../../../modules/research/export";
import { sortByPosition } from "../../../../../modules/research/outline";
import type { ResearchViewer } from "./context";
import { LINK_SELECT, NOT_OWNER_ONLY, rowKeptFromBrain, rowOwnerOnly, superAdminLook, visibleResearchWhere } from "./visibility";

/** A run stuck this long (server restarted mid-run) is shown as interrupted. */
export const STALE_RUN_MS = 10 * 60 * 1000;

export function isBusy(status: string): boolean {
  return status === "QUEUED" || status === "RUNNING";
}

export function isStale(status: string, updatedAt: Date): boolean {
  return isBusy(status) && Date.now() - updatedAt.getTime() > STALE_RUN_MS;
}

/** Names for user ids, read through memberships of this organization. */
export async function memberNames(organizationId: string, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const rows = await tenantDb(organizationId).membership.findMany({
    where: { userId: { in: [...new Set(userIds)] } },
    select: { userId: true, user: { select: { name: true, email: true } } },
  });
  return new Map(rows.map((row) => [row.userId, row.user.name || row.user.email]));
}

export async function memberEmails(organizationId: string): Promise<string[]> {
  const rows = await tenantDb(organizationId).membership.findMany({
    where: { status: "ACTIVE" },
    select: { user: { select: { email: true } } },
  });
  return rows.map((row) => row.user.email).sort();
}

/**
 * Projects in the current brand that this viewer may open: their own, shared with them, linked to a promo project they
 * can open, or all for admins; owner-only ones (linked to a Big Idea with no project yet) only for the idea's owner.
 */
export async function listProjects(viewer: ResearchViewer, q = "") {
  const visibility = visibleResearchWhere(viewer);
  const search = q.trim() ? { OR: [{ name: { contains: q.trim(), mode: "insensitive" as const } }, { description: { contains: q.trim(), mode: "insensitive" as const } }] } : {};
  const rows = await tenantDb(viewer.organizationId).researchProject.findMany({
    where: { AND: [{ brandId: viewer.brandId, deletedAt: null }, visibility, search] },
    orderBy: { updatedAt: "desc" },
    take: 200,
    select: {
      id: true,
      name: true,
      description: true,
      ownerId: true,
      updatedAt: true,
      shareWithBrain: true,
      publicEnabled: true,
      kind: true,
      feedId: true,
      ...LINK_SELECT,
      _count: { select: { cards: true, sources: true, shares: true } },
    },
  });
  const names = await memberNames(viewer.organizationId, rows.map((row) => row.ownerId));
  return rows.map(({ idea, promoProject, ...row }) => ({
    ...row,
    ownerOnly: rowOwnerOnly({ ...row, idea, promoProject }),
    /** Not in the Brain right now even if its switch is on (owner-only, or on a draft promo). */
    keptFromBrain: rowKeptFromBrain({ ...row, idea, promoProject }),
    // A super admin listing someone's owner-only research (the page audits it).
    superAdminView: superAdminLook(viewer, { ...row, idea, promoProject }),
    onProject: Boolean(row.promoProjectId && promoProject && !promoProject.deletedAt),
    ownerName: row.ownerId === viewer.userId ? "You" : (names.get(row.ownerId) ?? "Former member"),
  }));
}

export type CardView = {
  id: string;
  sourceId: string | null;
  topic: string;
  summary: string;
  details: string;
  cardType: CardType;
  keyPoints: KeyPoint[];
  sourceLabel: string;
  sourceUrl: string | null;
  groupName: string | null;
  tags: string[];
  origin: string;
};

export type OutlineView = {
  id: string;
  title: string;
  bullets: { id: string; text: string; cardIds: string[] }[];
}[];

/** Everything the project page shows. Source text and file bytes stay in the database. */
export async function loadProjectContents(organizationId: string, projectId: string) {
  const db = tenantDb(organizationId);
  const [sources, cards, sections, bullets, links] = await Promise.all([
    db.researchSource.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, inputType: true, title: true, sourceRef: true, summary: true, status: true, error: true, cardCount: true, readVia: true, createdAt: true, updatedAt: true },
    }),
    db.researchCard.findMany({ where: { projectId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    db.researchSection.findMany({ where: { projectId }, select: { id: true, title: true, position: true } }),
    db.researchBullet.findMany({ where: { projectId }, select: { id: true, sectionId: true, text: true, position: true } }),
    db.researchBulletCard.findMany({ where: { projectId }, select: { id: true, bulletId: true, cardId: true, position: true } }),
  ]);
  const cardViews: CardView[] = cards.map((card) => ({
    id: card.id,
    sourceId: card.sourceId,
    topic: card.topic,
    summary: card.summary,
    details: card.details,
    cardType: card.cardType as CardType,
    keyPoints: normalizeKeyPoints(card.keyPoints),
    sourceLabel: card.sourceLabel,
    sourceUrl: card.sourceUrl,
    groupName: card.groupName,
    tags: card.tags,
    origin: card.origin,
  }));
  const outline: OutlineView = sortByPosition(sections).map((section) => ({
    id: section.id,
    title: section.title,
    bullets: sortByPosition(bullets.filter((bullet) => bullet.sectionId === section.id)).map((bullet) => ({
      id: bullet.id,
      text: bullet.text,
      cardIds: sortByPosition(links.filter((link) => link.bulletId === bullet.id)).map((link) => link.cardId),
    })),
  }));
  return { sources, cards: cardViews, outline };
}

export function exportModel(input: {
  name: string;
  description: string;
  brandName: string;
  cards: CardView[];
  outline: OutlineView;
  includeUnplaced: boolean;
}): ExportProject {
  return {
    name: input.name,
    description: input.description,
    brandName: input.brandName,
    includeUnplaced: input.includeUnplaced,
    sections: input.outline.map((section) => ({ title: section.title, bullets: section.bullets.map((bullet) => ({ text: bullet.text, cardIds: bullet.cardIds })) })),
    cards: input.cards.map((card) => ({ id: card.id, topic: card.topic, summary: card.summary, keyPoints: card.keyPoints, sourceLabel: card.sourceLabel, sourceUrl: card.sourceUrl })),
  };
}

/** Public read-only page: the project behind an enabled token, with its brand name. */
export async function projectByPublicToken(organizationId: string, token: string) {
  const project = await tenantDb(organizationId).researchProject.findFirst({
    // Owner-only research (linked to a Big Idea with no project yet) has no public page until it is on a project.
    where: { publicToken: token, publicEnabled: true, deletedAt: null, ...NOT_OWNER_ONLY },
    select: { id: true, name: true, description: true, brandId: true },
  });
  if (!project) return null;
  const brand = await tenantDb(organizationId).brand.findFirst({ where: { id: project.brandId }, select: { name: true } });
  return { project, brandName: brand?.name ?? "" };
}
