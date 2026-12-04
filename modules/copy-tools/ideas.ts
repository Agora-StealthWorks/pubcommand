/**
 * Big Idea Tracker: one person's private ideas (copy_ideas). Pure helpers, unit tested.
 *
 * Privacy: an idea is read only by its owner. Every query filters on owner_id = the signed-in person; organization
 * admins do not see other people's ideas. (A platform super admin can, from the console, later.)
 */

export const IDEA_TITLE_MAX = 160;
/** The database allows 2,000 characters (CHECK copy_ideas_body_length); the form suggests about a paragraph. */
export const IDEA_BODY_MAX = 2000;
export const IDEA_STATUSES = ["new", "exploring", "parked"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];

export const IDEA_STATUS_LABELS: Record<IdeaStatus | "platform", string> = {
  new: "New",
  exploring: "Exploring",
  parked: "Parked",
  platform: "Platform created",
};

export function isIdeaStatus(value: unknown): value is IdeaStatus {
  return typeof value === "string" && (IDEA_STATUSES as readonly string[]).includes(value);
}

export type IdeaInput = { title: string; body: string; publicationId: string | null; status: IdeaStatus };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A submitted idea form → clean input, or what is wrong with it. */
export function readIdeaForm(get: (key: string) => unknown): { value: IdeaInput; error: string | null } {
  const raw = (key: string) => (typeof get(key) === "string" ? (get(key) as string) : "");
  const title = raw("title").trim().slice(0, IDEA_TITLE_MAX);
  const body = raw("body").replace(/\r\n/g, "\n").trim();
  const publication = raw("publicationId").trim();
  const status = raw("status").trim();
  const value: IdeaInput = {
    title,
    body: body.slice(0, IDEA_BODY_MAX),
    publicationId: UUID.test(publication) ? publication.toLowerCase() : null,
    status: isIdeaStatus(status) ? status : "new",
  };
  if (!title) return { value, error: "Give the idea a title." };
  if (body.length > IDEA_BODY_MAX) return { value, error: `Keep the idea under ${IDEA_BODY_MAX.toLocaleString("en-US")} characters; add detail in the copy platform.` };
  return { value, error: null };
}

/** The status an idea shows: "Platform created" once one of its platforms was sent, else its own status. */
export function shownStatus(status: string, hasSentPlatform: boolean): IdeaStatus | "platform" {
  if (hasSentPlatform) return "platform";
  return isIdeaStatus(status) ? status : "new";
}
