import { tenantDb } from "@pubcommand/db";
import { Badge, Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { connectElevenAction, createProfileAction, saveTradeRulesAction } from "@/features/support/actions";
import { brandTradeRules } from "@/features/support/trades";
import { TRADE_RULE_LIMITS } from "../../../../../../../../../modules/support/trades";
import { fmtDate } from "@/features/support/data";
import { supportPage } from "@/features/support/guard";
import { ScopeFields } from "@/features/support/scope-fields";
import { Empty, Section, categoryLabel } from "@/features/support/ui";

export default async function SupportAgentsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await supportPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const { ctx } = access;
  const db = tenantDb(ctx.resolved.id);
  const trades = ctx.profile.niche === "finance" ? await brandTradeRules(ctx.resolved.id, ctx.brand.id) : null;
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [profiles, connection] = await Promise.all([
    db.supportAgentProfile.findMany({ where: { brandId: ctx.brand.id, deletedAt: null }, orderBy: { name: "asc" } }),
    db.supportConnection.findFirst({ where: { brandId: ctx.brand.id, platform: "elevenlabs" }, select: { keyHint: true, updatedAt: true } }),
  ]);
  // Last 30 days per agent: lookups, lookups that found something, and gaps it reported.
  const ids = profiles.map((p) => p.id);
  const lookupTools = ["search_knowledge", "get_record", "find_articles", "lookup_trades"];
  const [calls, found, gaps] = ids.length
    ? await Promise.all([
        db.supportApiCall.groupBy({ by: ["profileId"], where: { profileId: { in: ids }, createdAt: { gte: since }, tool: { in: lookupTools }, status: { lt: 500 } }, _count: { _all: true } }),
        db.supportApiCall.groupBy({ by: ["profileId"], where: { profileId: { in: ids }, createdAt: { gte: since }, tool: { in: lookupTools }, status: 200, hits: { gt: 0 } }, _count: { _all: true } }),
        db.supportGap.groupBy({ by: ["profileId"], where: { brandId: ctx.brand.id, profileId: { in: ids }, lastSeenAt: { gte: since } }, _count: { _all: true } }),
      ])
    : [[], [], []];
  const countOf = (rows: { profileId: string | null; _count: { _all: number } }[], id: string) => rows.find((r) => r.profileId === id)?._count._all ?? 0;

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <Section title="Agents" description="One per place a customer can ask: website chat, member chat, phone. Each has its own key, and the key decides what it may read.">
        {profiles.length ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {profiles.map((p) => (
              <li key={p.id} className="min-w-0">
                <Link href={`/support/agents/${p.id}`} className="block h-full min-w-0 rounded-lg border border-line p-4 hover:border-accent">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold [overflow-wrap:anywhere]">{p.name}</span>
                    <Badge tone={p.active && p.keyHash ? "ok" : "warn"}>{!p.keyHash ? "No key" : p.active ? "Live" : "Off"}</Badge>
                    {p.platform === "elevenlabs" ? <Badge tone="accent">ElevenLabs</Badge> : null}
                  </span>
                  <span className="mt-1 block text-sm text-muted">
                    {p.personaName} · {p.surface} · {p.audiences.map((a) => (a === "public" ? "public" : "members")).join(" + ") || "no audience"}
                  </span>
                  <span className="mt-1 block text-xs text-muted [overflow-wrap:anywhere]">{p.categories.map(categoryLabel).join(", ") || "No categories yet"}</span>
                  <span className="mt-1 block text-xs text-muted">{p.lastUsedAt ? `Last call ${fmtDate(p.lastUsedAt)}` : "Not used yet"}</span>
                  {countOf(calls, p.id) ? (
                    <span className="mt-1 block text-xs text-muted">
                      Last 30 days: {countOf(calls, p.id)} lookups · {Math.round((countOf(found, p.id) / countOf(calls, p.id)) * 100)}% answered · {countOf(gaps, p.id)} gap{countOf(gaps, p.id) === 1 ? "" : "s"}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No agents yet.</Empty>
        )}
      </Section>

      {trades ? (
        <Section
          title="Track record lookups"
          description="How member agents with Track record answer trade questions. Changes reach an ElevenLabs agent when it is pushed next."
        >
          {ctx.canPublish ? (
            <form action={saveTradeRulesAction} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label htmlFor="t-recent">Recent trades cover (days)</Label>
                  <Input id="t-recent" name="tradesRecentDays" type="number" min={TRADE_RULE_LIMITS.recentDays.min} max={TRADE_RULE_LIMITS.recentDays.max} defaultValue={trades.recentDays} />
                  <p className="mt-1 text-xs text-muted">What &ldquo;recent trades&rdquo; means when someone gives no ticker, publication or date. 0 makes them always give one.</p>
                </div>
                <div className="min-w-0">
                  <Label htmlFor="t-max">Most trades per answer</Label>
                  <Input id="t-max" name="tradesMaxResults" type="number" min={TRADE_RULE_LIMITS.maxResults.min} max={TRADE_RULE_LIMITS.maxResults.max} defaultValue={trades.maxResults} />
                  <p className="mt-1 text-xs text-muted">From {TRADE_RULE_LIMITS.maxResults.min} to {TRADE_RULE_LIMITS.maxResults.max}.</p>
                </div>
              </div>
              <label className="flex min-h-11 items-start gap-2 text-sm">
                <input type="checkbox" name="tradesAllowRanking" defaultChecked={trades.allowRanking} className="mt-1 h-4 w-4" />
                <span>
                  Allow best and worst trade lists
                  <span className="block text-xs text-muted">Off: answers are newest close first and the agent never ranks trades. On: it can list the biggest gains or losses, said neutrally and never as a prediction. Check with compliance first.</span>
                </span>
              </label>
              <Button type="submit">Save lookup settings</Button>
            </form>
          ) : (
            <p className="text-sm text-muted">
              {trades.recentDays ? `Recent trades cover the last ${trades.recentDays} days` : "A ticker, publication or date is required"} · at most {trades.maxResults} per answer · best/worst lists {trades.allowRanking ? "allowed" : "off"}.
            </p>
          )}
        </Section>
      ) : null}

      {ctx.canPublish ? (
        <Section title="New agent">
          <form action={createProfileAction} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="min-w-0">
                <Label htmlFor="a-name">Name</Label>
                <Input id="a-name" name="name" required maxLength={80} placeholder="Website chat" />
              </div>
              <div className="min-w-0">
                <Label htmlFor="a-persona">Persona name</Label>
                <Input id="a-persona" name="personaName" defaultValue="Merlin" maxLength={60} />
              </div>
              <div className="min-w-0">
                <Label htmlFor="a-surface">Where it runs</Label>
                <select id="a-surface" name="surface" className="pc-control w-full" defaultValue="chat">
                  <option value="chat">Website chat</option>
                  <option value="member-chat">Member chat</option>
                  <option value="phone">Phone</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <ScopeFields niche={ctx.profile.niche} categories={["products", "editors", "howto", "billing", "pricing", "faqs", "issues"]} audiences={["public"]} />
            <Button type="submit">Create agent</Button>
          </form>
        </Section>
      ) : null}

      <Section title="ElevenLabs" description="Optional. With your own ElevenLabs API key, agents can be pushed to ElevenLabs Conversational AI and kept in sync. Without it, download each agent's bundle and upload it by hand.">
        {connection ? (
          <p className="text-sm">
            Connected with key <code>{connection.keyHint}</code> (stored encrypted, updated {fmtDate(connection.updatedAt)}).
          </p>
        ) : (
          <p className="text-sm text-muted">Not connected.</p>
        )}
        {ctx.canPublish ? (
          <form action={connectElevenAction} className="mt-3 flex min-w-0 flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <Label htmlFor="el-key">{connection ? "Replace API key" : "ElevenLabs API key"}</Label>
              <Input id="el-key" name="apiKey" type="password" autoComplete="off" placeholder="Paste the key" />
            </div>
            <Button type="submit" name="intent" value="connect">
              {connection ? "Replace" : "Connect"}
            </Button>
            {connection ? (
              <Button type="submit" name="intent" value="disconnect" variant="danger" formNoValidate>
                Disconnect
              </Button>
            ) : null}
          </form>
        ) : null}
      </Section>
    </div>
  );
}
