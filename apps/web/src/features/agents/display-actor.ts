import { platformTx, rawPrisma } from "@pubcommand/db";
import { agentLabels, type AgentLabel } from "./data";

/**
 * How an organization screen names the person (or agent) behind a change. Organization people
 * never see platform agents: a platform agent's user shows as "PubCommand team", with no AI badge
 * and no agent or owner name. The organization's own agents keep their label ("AI · Claude ·
 * Stephen's"); everyone else shows their name or email.
 */

export const PLATFORM_TEAM_NAME = "PubCommand team";

export type DisplayActor = {
  userId: string;
  name: string;
  /** Set only for the organization's own agents (shown with the AI badge). Never for platform agents. */
  agent: AgentLabel | null;
  /** True for platform agents: shown as PubCommand team. */
  platformTeam: boolean;
};

/** User ids of platform agents (scope "platform", stored under the console organization). */
export async function platformAgentUserIds(userIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return new Set();
  const rows = await platformTx((tx) => tx.aiAgent.findMany({ where: { userId: { in: ids }, scope: "platform" }, select: { userId: true } }));
  return new Set(rows.map((row) => row.userId));
}

/** Display names for these users as `organizationId`'s people should see them. */
export async function displayActors(organizationId: string, userIds: readonly (string | null | undefined)[], labels?: Map<string, AgentLabel>): Promise<Map<string, DisplayActor>> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  const out = new Map<string, DisplayActor>();
  if (ids.length === 0) return out;
  const [orgAgents, platform] = await Promise.all([labels ?? agentLabels(organizationId), platformAgentUserIds(ids)]);
  const rest = ids.filter((id) => !platform.has(id) && !orgAgents.has(id));
  const people = rest.length ? await rawPrisma().user.findMany({ where: { id: { in: rest } }, select: { id: true, name: true, email: true } }) : [];
  const personName = new Map(people.map((person) => [person.id, person.name || person.email]));
  for (const id of ids) {
    if (platform.has(id)) out.set(id, { userId: id, name: PLATFORM_TEAM_NAME, agent: null, platformTeam: true });
    else if (orgAgents.has(id)) out.set(id, { userId: id, name: orgAgents.get(id)!.name, agent: orgAgents.get(id)!, platformTeam: false });
    else out.set(id, { userId: id, name: personName.get(id) ?? "someone", agent: null, platformTeam: false });
  }
  return out;
}

/** One user's display name (see displayActors). */
export async function displayActor(organizationId: string, userId: string | null | undefined): Promise<DisplayActor | null> {
  if (!userId) return null;
  return (await displayActors(organizationId, [userId])).get(userId) ?? null;
}
