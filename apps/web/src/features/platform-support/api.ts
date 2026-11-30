import { currentRequest } from "@/lib/request";
import { apiJson, authenticatePlatformKey } from "./api-keys";
import { getArticle, listArticles, searchArticles, type ReadFilter } from "./data";
import { contextFromToken, organizationsText, type UserContext } from "./user-context";
import { organizationAddress } from "./org-apps";
import { agentReadAudiences } from "../../../../../modules/support/platform-kb";

/**
 * The read API for AI chat tools and the pushed ElevenLabs tools (/api/v1/platform-support/...).
 *
 * Every call needs an access-profile key (pcs_…): the profile's audiences are the most it can read.
 * With a user context token (`token` query parameter or `x-user-context` header, from the chat
 * widget), results are narrowed further on the server to that person: the audiences they qualify
 * for and the apps their organizations have. A bad or expired token is refused, never ignored.
 * Answers on PubCommand's own hosts (use app.<root>), never on an organization's custom domain.
 */

type Access = { filter: ReadFilter; context: UserContext | null };

async function access(request: Request): Promise<Access | Response> {
  const where = await currentRequest();
  if (where.customDomain) return apiJson(404, { error: "Not found." });
  const auth = await authenticatePlatformKey(request.headers);
  if (!auth.ok) return apiJson(auth.status, { error: auth.error });
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? request.headers.get("x-user-context");
  if (!token) return { filter: { audiences: auth.profile.audiences }, context: null };
  const user = await contextFromToken(token);
  if (!user.ok) return apiJson(401, { error: user.error });
  const audiences = agentReadAudiences(auth.profile.audiences, user.context.audiences);
  return { filter: { audiences, orgApps: user.context.orgApps }, context: user.context };
}

export async function userContextResponse(request: Request): Promise<Response> {
  const result = await access(request);
  if (result instanceof Response) return result;
  if (!result.context) return apiJson(400, { error: "Send token: the person's context token." });
  const { context } = result;
  return apiJson(200, {
    name: context.name,
    staff: context.staff,
    organizations: context.organizations.map((org) => ({ name: org.name, address: organizationAddress(org.slug), role: org.role, organization_admin: org.admin, apps: org.apps.map((app) => app.name), apps_enabled_for_organization: org.enabledApps })),
    summary: organizationsText(context),
    audiences: result.filter.audiences,
  });
}

export async function articlesResponse(request: Request): Promise<Response> {
  const result = await access(request);
  if (result instanceof Response) return result;
  const articles = await listArticles(result.filter);
  return apiJson(200, { articles: articles.map((a) => ({ slug: a.slug, title: a.title, summary: a.summary, app: a.moduleId, section: a.category, audience: a.audience })) });
}

export async function articleResponse(request: Request, slugParam?: string): Promise<Response> {
  const result = await access(request);
  if (result instanceof Response) return result;
  const slug = (slugParam ?? new URL(request.url).searchParams.get("slug") ?? "").trim().toLowerCase();
  const article = await getArticle(slug, result.filter);
  if (!article) return apiJson(404, { found: false, error: "No tutorial with that slug for this person." });
  return apiJson(200, { found: true, slug: article.slug, title: article.title, summary: article.summary, app: article.moduleId, section: article.category, audience: article.audience, text: article.body, updated: article.updatedAt.toISOString().slice(0, 10) });
}

export async function searchResponse(request: Request): Promise<Response> {
  const result = await access(request);
  if (result instanceof Response) return result;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? url.searchParams.get("query") ?? "").trim().slice(0, 300);
  if (!q) return apiJson(400, { error: "Send q: the person's question." });
  const limit = Math.max(1, Math.min(20, Number(url.searchParams.get("limit")) || 5));
  const hits = await searchArticles(q, result.filter, { limit, gapSource: "api" });
  if (!hits.length) return apiJson(200, { found: false, results: [], message: "No tutorial covers that for this person. Say so plainly. If it is about an app their organization does not have, say that app isn't enabled for their organization." });
  return apiJson(200, { found: true, results: hits.map((hit) => ({ slug: hit.slug, title: hit.title, summary: hit.summary, app: hit.moduleId, section: hit.category, snippet: hit.snippet })) });
}
