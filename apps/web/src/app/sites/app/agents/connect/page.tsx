import { AGENT_PLATFORMS, agentPlatformLabel, buildSiteUrl, defaultAgentName, isAgentEmail, platformFromClientName } from "@pubcommand/core";
import { platformTx, rawPrisma } from "@pubcommand/db";
import { Button, Input, Label } from "@pubcommand/ui";
import { redirect } from "next/navigation";
import { approveAppConnection, denyAppConnection } from "@/features/agents/app-actions";
import { ConsentHeader } from "@/features/agents/consent-header";
import { LevelFields } from "@/features/agents/level-fields";
import { STARTING_ORG_LEVELS, canManageAgentsIn, levelOptions } from "@/features/agents/levels";
import { checkAuthorizeRequest } from "@/features/agents/oauth";
import { orgsSwitchedOff, readPlatformSwitch } from "@/features/agents/kill-switch";
import { ConnectionsOff } from "@/features/agents/kill-switch-card";
import { canConnectPlatformAgent } from "@/features/agents/platform-access";
import { readSession, rootDomain } from "@/lib/auth";
import { CONSOLE_ORG_SLUG } from "@/lib/console-workspace";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";

/**
 * Log in to PubCommand from GrokBot (or any MCP app) at the one address for every organization,
 * app.<root>/api/mcp. The person logs in, picks the organization, and approves.
 */
export default async function ConnectFromAppPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const request = await currentRequest();
  const auth = await readSession();
  if (!auth.user || isAgentEmail(auth.user.email)) {
    const here = `${request.origin}${request.pathname}${request.search}`;
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login", search: `?next=${encodeURIComponent(here)}` }));
  }
  const checked = await checkAuthorizeRequest(query);
  if (!checked.ok) {
    if ("redirect" in checked) redirect(checked.redirect);
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-xl font-semibold">Cannot connect</h1>
        <p className="mt-2 text-sm text-muted">{checked.show}</p>
      </main>
    );
  }
  const oauth = checked.request;
  const guessed = platformFromClientName(oauth.clientName);
  const appName = guessed === "other" ? oauth.clientName : agentPlatformLabel(guessed);
  const user = await rawPrisma().user.findUnique({ where: { id: auth.user.id }, select: { name: true, email: true } });
  // The emergency off switch: everything is off while PubCommand's is; an organization's own switch takes it off the list.
  const platformOff = (await readPlatformSwitch()).off;
  const listed = await rawPrisma().membership.findMany({
    where: { userId: auth.user.id, status: "ACTIVE", organization: { deletedAt: null, suspendedAt: null, NOT: { slug: CONSOLE_ORG_SLUG } } },
    include: { organization: { select: { id: true, name: true } }, role: { select: { name: true } } },
    orderBy: { organization: { name: "asc" } },
  });
  // One read for the platform switch (above) and one query for every listed organization's own switch.
  const offIds = platformOff ? new Set<string>() : await orgsSwitchedOff(listed.map((m) => m.organizationId));
  const memberships = platformOff ? [] : listed.filter((m) => !offIds.has(m.organizationId));
  const switchedOffOrgs = platformOff ? [] : listed.filter((m) => offIds.has(m.organizationId)).map((m) => m.organization.name);
  const mine = memberships.length
    ? await platformTx((tx) => tx.aiAgent.findMany({ where: { ownerUserId: auth.user!.id, scope: "organization", removedAt: null, organizationId: { in: memberships.map((m) => m.organizationId) } }, orderBy: { createdAt: "asc" } }))
    : [];
  const orgName = new Map(memberships.map((m) => [m.organizationId, m.organization.name]));
  // Super admins may connect a platform agent through the same address: the console's sign-in page (staff session
  // and 2FA checked there) issues the code, and this host's token endpoint and MCP server accept it.
  const platformUrl = !platformOff && (await canConnectPlatformAgent(auth.user.id))
    ? buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "admin" }, pathname: "/agents/connect", search: `${request.search || "?"}${request.search ? "&" : ""}via=app` })
    : null;
  const platformChoice = platformUrl ? (
    <div className="mt-5 rounded-lg border border-line bg-canvas p-4">
      <p className="text-sm font-semibold">PubCommand staff</p>
      <p className="mt-1 text-sm text-muted">Connect it as your platform agent instead: every organization, the Master Brain and the console tools, at the level you pick.</p>
      <a href={platformUrl} className="mt-3 inline-flex min-h-10 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas">
        Connect as a platform agent (all organizations)
      </a>
    </div>
  ) : null;
  // Admins of at least one of their organizations may pick a level; the server keeps Org Viewer unless they manage agents in the chosen one.
  const adminOrgs = (await Promise.all(memberships.map(async (m) => ((await canManageAgentsIn(m.organizationId, auth.user!.id)) ? m.organization.name : null)))).filter((name): name is string => Boolean(name));
  const hidden = (
    <>
      <input type="hidden" name="client_id" value={oauth.clientId} />
      <input type="hidden" name="redirect_uri" value={oauth.redirectUri} />
      <input type="hidden" name="state" value={oauth.state ?? ""} />
      <input type="hidden" name="code_challenge" value={oauth.codeChallenge} />
      <input type="hidden" name="code_challenge_method" value="S256" />
      <input type="hidden" name="response_type" value="code" />
    </>
  );

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-12">
      <div className="rounded-xl border border-line bg-white p-6">
        <ConsentHeader appName={appName} logoUri={oauth.clientLogoUri} eyebrow={`Connect ${appName}`} />
        {query.error ? <p className="mt-3 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{query.error}</p> : null}
        {platformChoice}
        {switchedOffOrgs.length ? <p className="mt-3 text-sm text-muted">AI agents are switched off right now in {switchedOffOrgs.join(", ")}, so it cannot be connected there.</p> : null}
        {platformOff || (memberships.length === 0 && switchedOffOrgs.length > 0 && !platformChoice) ? (
          <ConnectionsOff />
        ) : memberships.length === 0 ? (
          platformChoice ? null : <p className="mt-3 text-sm text-muted">You are not a member of any organization yet. Ask your admin for an invite, then connect again.</p>
        ) : (
          <form action={approveAppConnection} className="mt-5 space-y-4">
            {hidden}
            <div>
              <Label htmlFor="connect-org">Organization</Label>
              <select id="connect-org" name="organizationId" defaultValue={memberships[0]!.organizationId} className="pc-control mt-1 w-full">
                {memberships.map((m) => (
                  <option key={m.organizationId} value={m.organizationId}>
                    {m.organization.name} ({m.role.name})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted">It works in this organization only. A new agent starts as an Org Viewer: it reads, it changes nothing. You can ask an admin for more later.</p>
            </div>
            {mine.length ? (
              <div>
                <Label htmlFor="connect-agent">Agent</Label>
                <select id="connect-agent" name="agentId" defaultValue="new" className="pc-control mt-1 w-full">
                  <option value="new">A new agent</option>
                  {mine.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name} ({agentPlatformLabel(agent.platform)}, {orgName.get(agent.organizationId)})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-muted">Reconnecting an existing agent keeps its history; it stays in its own organization.</p>
              </div>
            ) : (
              <input type="hidden" name="agentId" value="new" />
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="connect-name">Name</Label>
                <Input id="connect-name" name="name" maxLength={80} defaultValue={defaultAgentName(user?.name, user?.email ?? "", guessed)} className="mt-1" />
              </div>
              <div>
                <Label htmlFor="connect-platform">AI platform</Label>
                <select id="connect-platform" name="platform" defaultValue={guessed} className="pc-control mt-1 w-full">
                  {AGENT_PLATFORMS.map((platform) => (
                    <option key={platform.id} value={platform.id}>
                      {platform.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {adminOrgs.length ? (
              <div>
                <LevelFields id="connect-level" label="Level (for a new agent)" levels={levelOptions(STARTING_ORG_LEVELS)} defaultLevel="org_viewer" />
                <p className="mt-1 text-xs text-muted">Only applies where you manage AI agents ({adminOrgs.join(", ")}); elsewhere it starts as an Org Viewer.</p>
              </div>
            ) : null}
            <Button type="submit">Approve</Button>
          </form>
        )}
        <form action={denyAppConnection} className="mt-2">
          {hidden}
          <Button type="submit" variant="ghost">
            Cancel
          </Button>
        </form>
      </div>
      <p className="mt-3 text-center text-xs text-muted">Logged in as {user?.email}. Its AI usage stays on your own account.</p>
    </main>
  );
}
