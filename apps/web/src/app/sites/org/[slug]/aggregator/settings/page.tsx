import { buildSiteUrl } from "@pubcommand/core";
import { Badge, Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, PageHeader } from "@/components/ui";
import { addLogin, deleteLogin, saveAggregatorSettings, shareLogin, testLoginAction } from "@/features/aggregator/actions";
import { aggregatorContext } from "@/features/aggregator/context";
import { memberNames, settingsPage } from "@/features/aggregator/data";
import { GROKBOT_INSTRUCTIONS } from "@/features/aggregator/grokbot";
import { cursorInstallLink, cursorMcpJson, cursorWebInstallLink } from "@/features/agents/cursor";
import { MCP_NAME } from "@/features/agents/mcp-brand";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { ENGINE_LABEL, ENGINES } from "../../../../../../../../../modules/aggregator/feed";

const METHOD_LABEL: Record<string, string> = { cookie: "Pasted cookie", form: "Login form", basic: "Basic sign-in" };

export default async function AggregatorSettingsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const { viewer } = context;
  const [{ settings, logins, usedThisMonth, grokInUse }, request] = await Promise.all([settingsPage(viewer), currentRequest()]);
  const owners = await memberNames(viewer.organizationId, logins.map((l) => l.ownerId));
  const mcpUrl = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/api/mcp" });
  const cap = settings?.monthlyArticleCap ?? 3000;
  const instructions = [GROKBOT_INSTRUCTIONS, settings?.grokInstructions?.trim() ? `\nAlso, from this organization:\n${settings.grokInstructions.trim()}` : ""].join("");

  return (
    <div>
      <p className="mb-2 text-sm">
        <Link href="/aggregator" className="text-accent hover:underline">
          ← Content Aggregator
        </Link>
      </p>
      <PageHeader title="Content Aggregator settings" description="Who collects by default, the monthly limit, website logins for private sites, and GrokBot (optional)." />
      <Flash error={query.error} notice={query.notice} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-4">
          <h2 className="font-semibold">Organization defaults</h2>
          <p className="text-sm text-muted">
            This month: {usedThisMonth} of {cap ? cap : "unlimited"} articles collected by the agents (manual and GrokBot articles do not count).
          </p>
          {viewer.isAdmin ? (
            <form action={saveAggregatorSettings} className="space-y-3">
              <div>
                <Label htmlFor="o-engine">Who collects in new feeds</Label>
                <select id="o-engine" name="defaultEngine" defaultValue={settings?.defaultEngine ?? "PUBCOMMAND"} className="pc-control w-full">
                  {ENGINES.map((e) => (
                    <option key={e} value={e}>
                      {ENGINE_LABEL[e]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="o-cap">Monthly article limit (0 = no limit)</Label>
                <Input id="o-cap" name="monthlyArticleCap" type="number" min={0} max={100000} defaultValue={cap} />
                <p className="mt-1 text-xs text-muted">Each article costs one AI reading. When the limit is reached, feeds pause collecting until next month.</p>
              </div>
              <div>
                <Label htmlFor="o-grok">Extra instructions for GrokBot (optional)</Label>
                <Textarea id="o-grok" name="grokInstructions" rows={3} maxLength={4000} defaultValue={settings?.grokInstructions ?? ""} placeholder="Example: never add paywalled articles without the text" />
              </div>
              <Button type="submit">Save</Button>
            </form>
          ) : (
            <p className="text-sm text-muted">Who collects by default: {ENGINE_LABEL[(settings?.defaultEngine ?? "PUBCOMMAND") as keyof typeof ENGINE_LABEL]}. Only admins change these.</p>
          )}
          <p className="text-xs text-muted">The AI models these feeds use are chosen in the console (AI Models → Content Aggregator).</p>
        </section>

        <details className="min-w-0 self-start rounded-xl border border-line bg-white p-4" open={grokInUse}>
          <summary className="cursor-pointer font-semibold">
            Connect GrokBot <span className="text-sm font-normal text-muted">(optional)</span>
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-sm text-muted">Optional. GrokBot can search and add articles to any feed whose Who collects includes GrokBot, with your own access. Most feeds do not need it.</p>
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>
                <a href={cursorWebInstallLink(MCP_NAME, mcpUrl)} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">
                  Add PubCommand to GrokBot
                </a>{" "}
                (or{" "}
                <a href={cursorInstallLink(MCP_NAME, mcpUrl)} className="font-semibold text-accent">
                  open GrokBot directly
                </a>
                ), then log in and approve.
              </li>
              <li>In the feed&apos;s Settings, set Who collects to GrokBot only or PubCommand and GrokBot.</li>
              <li>Paste the instructions below into GrokBot (or a GrokBot rule), and ask it to fill your feeds.</li>
            </ol>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">mcp.json, if the link does not open GrokBot</summary>
              <pre className="mt-2 overflow-x-auto rounded bg-canvas px-3 py-2 font-mono text-xs">{cursorMcpJson(MCP_NAME, mcpUrl)}</pre>
            </details>
            <Label htmlFor="grok-instructions">Instructions for GrokBot</Label>
            <textarea id="grok-instructions" readOnly rows={10} value={instructions} className="pc-control w-full font-mono text-xs" />
          </div>
        </details>

        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-white p-4 lg:col-span-2">
          <h2 className="font-semibold">Website logins</h2>
          <p className="text-sm text-muted">
            For private sites (paid newsletters, research portals). Saved encrypted and never shown again. A login is used only for your own feeds{viewer.isAdmin ? ", unless you share it with the organization" : ""}. Sites with two-step sign-in or sign-in that needs JavaScript: use Pasted cookie.
          </p>
          {logins.length ? (
            <ul className="divide-y divide-line text-sm">
              {logins.map((login) => (
                <li key={login.id} className="flex flex-wrap items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{login.domain}</p>
                    <p className="text-xs text-muted">
                      {METHOD_LABEL[login.method] ?? login.method} · {login.hint} · {login.ownerId === viewer.userId ? "yours" : (owners.get(login.ownerId) ?? "former member")} · {login._count.sources} sources
                    </p>
                    {login.lastError ? <p className="text-xs text-[#b42318]">{login.lastError}</p> : login.lastOkAt ? <p className="text-xs text-[#067647]">Worked {login.lastOkAt.toISOString().slice(0, 10)}</p> : null}
                  </div>
                  {login.sharedWithOrg ? <Badge>Shared</Badge> : null}
                  {login.ownerId === viewer.userId || viewer.isAdmin ? (
                    <>
                      <form action={testLoginAction}>
                        <input type="hidden" name="loginId" value={login.id} />
                        <Button type="submit" variant="secondary">
                          Test
                        </Button>
                      </form>
                      {viewer.isAdmin ? (
                        <form action={shareLogin}>
                          <input type="hidden" name="loginId" value={login.id} />
                          <input type="hidden" name="shared" value={login.sharedWithOrg ? "" : "on"} />
                          <Button type="submit" variant="secondary">
                            {login.sharedWithOrg ? "Unshare" : "Share with organization"}
                          </Button>
                        </form>
                      ) : null}
                      <form action={deleteLogin}>
                        <input type="hidden" name="loginId" value={login.id} />
                        <button type="submit" className="min-h-11 px-2 text-sm text-[#b42318] hover:underline">
                          Delete
                        </button>
                      </form>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {viewer.canWrite ? (
            <details className="rounded-md border border-line p-3" open={!logins.length}>
              <summary className="cursor-pointer text-sm font-semibold">Add a login</summary>
              <form action={addLogin} className="mt-3 grid gap-3 sm:grid-cols-2" autoComplete="off">
                <div>
                  <Label htmlFor="l-domain">Site</Label>
                  <Input id="l-domain" name="domain" placeholder="example.com" required />
                </div>
                <div>
                  <Label htmlFor="l-method">How to sign in</Label>
                  <select id="l-method" name="method" className="pc-control w-full" defaultValue="cookie">
                    <option value="cookie">Pasted cookie (works for most sites)</option>
                    <option value="form">Login form (user name and password)</option>
                    <option value="basic">Basic sign-in (browser pop-up)</option>
                  </select>
                </div>
                <div>
                  <Label htmlFor="l-user">User name or email (not for cookie)</Label>
                  <Input id="l-user" name="username" autoComplete="off" />
                </div>
                <div>
                  <Label htmlFor="l-secret">Password, or the cookie</Label>
                  <Input id="l-secret" name="secret" type="password" autoComplete="new-password" required />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="l-url">Login page address (login form only)</Label>
                  <Input id="l-url" name="loginUrl" placeholder="https://example.com/login" />
                </div>
                <details className="sm:col-span-2">
                  <summary className="cursor-pointer text-xs text-accent">Form field names (if the defaults do not work)</summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <Input name="userField" placeholder="username" aria-label="User field name" />
                    <Input name="passField" placeholder="password" aria-label="Password field name" />
                  </div>
                </details>
                <p className="text-xs text-muted sm:col-span-2">To copy a cookie: sign in to the site in your browser, open Developer tools → Application (or Storage) → Cookies, and copy the session cookie as name=value. It is tested when you save.</p>
                <div className="sm:col-span-2">
                  <Button type="submit">Save and test</Button>
                </div>
              </form>
            </details>
          ) : null}
        </section>
      </div>
    </div>
  );
}
