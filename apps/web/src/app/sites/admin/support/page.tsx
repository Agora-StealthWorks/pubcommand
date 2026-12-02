import { buildSiteUrl, hasFullPlatformAccess } from "@pubcommand/core";
import { platformTx } from "@pubcommand/db";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash, PageHeader } from "@/components/ui";
import {
  addGapsAction,
  archiveAudienceAction,
  archiveProfileAction,
  connectElevenLabsAction,
  profileKeyAction,
  pushProfileAction,
  resyncSupportAction,
  saveAudienceAction,
  saveProfileAction,
  saveWidgetAction,
  setGapStatusAction,
} from "@/features/platform-support/actions";
import { listAudiences, searchArticles, sortArticles } from "@/features/platform-support/data";
import { readElevenSetting } from "@/features/platform-support/platform";
import { appName, lastUpdatedLabel } from "@/features/platform-support/view";
import { readWidgetSetting } from "@/features/platform-support/widget";
import { SecretButton } from "@/features/support/client";
import { when } from "@/features/usage/parts";
import { readSession, readStaff, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const dynamic = "force-dynamic";
export const metadata = { title: "Platform Support" };

const TABS = [
  { key: "", label: "Tutorials" },
  { key: "audiences", label: "Audiences" },
  { key: "gaps", label: "Unanswered questions" },
  { key: "connect", label: "Agents, ElevenLabs & API" },
  { key: "widget", label: "Chat widget" },
] as const;

const input = "mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-base sm:text-sm";

/** Console → Support: the Platform Support knowledge base (tutorials for every user), audiences, gaps, access profiles (ElevenLabs agents and API keys) and the chat widget. */
export default async function PlatformSupportPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; error?: string; notice?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff) return <Denied />;
  const canEdit = hasFullPlatformAccess(staff.role);
  const tab = TABS.some((t) => t.key === query.tab) ? (query.tab as string) : "";
  const request = await currentRequest();
  const readerUrl = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/support" });
  const apiBase = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/api/v1/platform-support" });
  const openGaps = await platformTx((tx) => tx.platformSupportGap.count({ where: { status: "open" } }));

  return (
    <div>
      <PageHeader
        title="Platform Support"
        description="Simple how-to guides for every app and feature. People read the ones for their audience on the Support page (Open the reader). Guides come from the repository and re-sync every night."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={readerUrl} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">Open the reader</a>
            {canEdit ? (
              <>
                <Link href="/support/articles/new" className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold">New tutorial</Link>
                <form action={resyncSupportAction}>
                  <Button type="submit" variant="secondary" size="sm">Re-sync from repo</Button>
                </form>
              </>
            ) : null}
          </div>
        }
      />
      <Flash error={query.error} notice={query.notice} />
      {!canEdit ? <p className="mb-4 rounded-md border border-line bg-canvas px-3 py-2 text-sm text-muted">You can read everything here. Only super admins can change it.</p> : null}
      <nav className="mb-5 flex flex-wrap gap-2" aria-label="Support sections">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key ? `/support?tab=${t.key}` : "/support"}
            className={`inline-flex min-h-9 items-center rounded-md border px-3 text-sm ${tab === t.key ? "border-[#1e3a8a] bg-[#eef2ff] font-semibold text-[#1e3a8a]" : "border-line bg-white hover:bg-canvas"}`}
          >
            {t.label}
            {t.key === "gaps" && openGaps ? <span className="ml-1.5 rounded-full bg-[#fef0c7] px-1.5 text-xs text-[#93370d]">{openGaps}</span> : null}
          </Link>
        ))}
      </nav>
      {tab === "" ? <TutorialsTab q={query.q?.trim() ?? ""} /> : null}
      {tab === "audiences" ? <AudiencesTab canEdit={canEdit} /> : null}
      {tab === "gaps" ? <GapsTab canEdit={canEdit} /> : null}
      {tab === "connect" ? <ConnectTab canEdit={canEdit} apiBase={apiBase} /> : null}
      {tab === "widget" ? <WidgetTab canEdit={canEdit} /> : null}
    </div>
  );
}

async function TutorialsTab({ q }: { q: string }) {
  const [rows, audiences] = await Promise.all([
    platformTx((tx) =>
      tx.platformSupportArticle.findMany({
        select: { id: true, slug: true, title: true, summary: true, moduleId: true, category: true, audience: true, order: true, generated: true, editedAt: true, repoChangedAt: true, archivedAt: true, updatedAt: true },
      }),
    ).then(sortArticles),
    listAudiences({ includeArchived: true }),
  ]);
  const names = Object.fromEntries(audiences.map((a) => [a.slug, a.name]));
  const hits = q ? new Set((await searchArticles(q, { audiences: audiences.map((a) => a.slug) }, { limit: 50 })).map((hit) => hit.slug)) : null;
  const shown = rows.filter((row) => (hits ? hits.has(row.slug) : true));
  const review = rows.filter((row) => row.repoChangedAt && !row.archivedAt).length;
  return (
    <div className="space-y-4">
      <form method="get" className="flex flex-wrap gap-2" role="search">
        <label htmlFor="kb-q" className="sr-only">Search tutorials</label>
        <input id="kb-q" name="q" defaultValue={q} placeholder="Search tutorials" className="block min-h-11 min-w-0 flex-1 rounded-md border border-line bg-white px-3 text-sm" />
        <Button type="submit" variant="secondary" size="sm">Search</Button>
      </form>
      <p className="text-sm text-muted">
        {rows.filter((r) => !r.archivedAt).length} tutorials{review ? `, ${review} with a newer repository version to review` : ""}. An article edited here is kept when the repository syncs; if its file changes later, it is marked “Repo updated, review”.
      </p>
      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Tutorial</th>
              <th className="px-3 py-2">App / feature</th>
              <th className="px-3 py-2">Audience</th>
              <th className="px-3 py-2">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((row) => (
              <tr key={row.id} className={row.archivedAt ? "opacity-60" : ""}>
                <td className="px-3 py-2">
                  <Link href={`/support/articles/${row.id}`} className="font-semibold text-accent">{row.title}</Link>
                  <span className="block text-xs text-muted">{row.summary}</span>
                  <span className="block text-xs text-muted">{lastUpdatedLabel(row.updatedAt)}</span>
                </td>
                <td className="px-3 py-2">{appName(row.moduleId) ?? "—"}<span className="block text-xs text-muted">{row.category}</span></td>
                <td className="px-3 py-2">{names[row.audience] ?? row.audience}</td>
                <td className="px-3 py-2 text-xs">
                  {row.generated ? (
                    <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 font-medium text-[#1e3a8a]">Generated</span>
                  ) : row.archivedAt ? (
                    <span className="text-muted">Archived (file removed)</span>
                  ) : row.repoChangedAt ? (
                    <span className="rounded-full bg-[#fef0c7] px-2 py-0.5 font-medium text-[#93370d]">Repo updated, review</span>
                  ) : row.editedAt ? (
                    <span>Edited here {when(row.editedAt)}</span>
                  ) : (
                    <span className="text-muted">From repo</span>
                  )}
                </td>
              </tr>
            ))}
            {shown.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-muted">{q ? "No tutorial matches." : "No tutorials yet. They appear after the next start or a re-sync."}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function AudiencesTab({ canEdit }: { canEdit: boolean }) {
  const [audiences, counts] = await Promise.all([
    listAudiences({ includeArchived: true }),
    platformTx((tx) => tx.platformSupportArticle.groupBy({ by: ["audience"], where: { archivedAt: null }, _count: { _all: true } })),
  ]);
  const used = Object.fromEntries(counts.map((row) => [row.audience, row._count._all]));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Each tutorial has one audience. People see the audiences they qualify for: everyone gets <b>Platform Wide</b>, organization admins (Settings rights in any organization) also get <b>Org Admin</b>, and PubCommand staff get every audience. Agents and API keys read only the audiences ticked on their access profile.
      </p>
      <ul className="space-y-3">
        {audiences.map((audience) => (
          <li key={audience.id} className={`rounded-lg border border-line bg-white p-4 ${audience.archivedAt ? "opacity-60" : ""}`}>
            <p className="text-xs text-muted">
              <code>{audience.slug}</code> · {used[audience.slug] ?? 0} tutorials{audience.archivedAt ? " · archived" : ""}
            </p>
            {canEdit ? (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <form action={saveAudienceAction} className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_2fr_6rem_auto] sm:items-end">
                  <input type="hidden" name="id" value={audience.id} />
                  <label className="block text-sm font-medium" htmlFor={`aud-name-${audience.id}`}>
                    Name
                    <input id={`aud-name-${audience.id}`} name="name" defaultValue={audience.name} required className={input} />
                  </label>
                  <label className="block text-sm font-medium" htmlFor={`aud-desc-${audience.id}`}>
                    Who it is for
                    <input id={`aud-desc-${audience.id}`} name="description" defaultValue={audience.description} className={input} />
                  </label>
                  <label className="block text-sm font-medium" htmlFor={`aud-order-${audience.id}`}>
                    Order
                    <input id={`aud-order-${audience.id}`} name="order" type="number" defaultValue={audience.order} className={input} />
                  </label>
                  <Button type="submit" variant="secondary" size="sm">Save</Button>
                </form>
                <form action={archiveAudienceAction}>
                  <input type="hidden" name="id" value={audience.id} />
                  {audience.archivedAt ? <input type="hidden" name="restore" value="1" /> : null}
                  <Button type="submit" variant="ghost" size="sm">{audience.archivedAt ? "Restore" : "Archive"}</Button>
                </form>
              </div>
            ) : (
              <p className="mt-1 text-sm">
                <b>{audience.name}</b> — {audience.description}
              </p>
            )}
          </li>
        ))}
      </ul>
      {canEdit ? (
        <form action={saveAudienceAction} className="grid gap-2 rounded-lg border border-dashed border-line bg-white p-4 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
          <label className="block text-sm font-medium" htmlFor="aud-new-name">
            New audience
            <input id="aud-new-name" name="name" required className={input} />
          </label>
          <label className="block text-sm font-medium" htmlFor="aud-new-slug">
            Short name (optional)
            <input id="aud-new-slug" name="slug" placeholder="e.g. editors" className={input} />
          </label>
          <label className="block text-sm font-medium" htmlFor="aud-new-desc">
            Who it is for
            <input id="aud-new-desc" name="description" className={input} />
          </label>
          <Button type="submit" size="sm">Add</Button>
        </form>
      ) : null}
    </div>
  );
}

async function GapsTab({ canEdit }: { canEdit: boolean }) {
  const gaps = await platformTx((tx) => tx.platformSupportGap.findMany({ orderBy: [{ status: "asc" }, { count: "desc" }, { lastSeenAt: "desc" }], take: 200 }));
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Questions the tutorials could not answer: searches on the Support page, the read API and AI agents that found nothing, plus questions pasted here. Write or improve a tutorial in <code>docs/tutorials/</code>, then mark the question answered.
      </p>
      {canEdit ? (
        <form action={addGapsAction} className="rounded-lg border border-line bg-white p-4">
          <label htmlFor="gap-questions" className="block text-sm font-medium">
            Add questions (one per line, or paste a chat with “User:” lines)
            <textarea id="gap-questions" name="questions" rows={3} className="mt-1 block w-full rounded-md border border-line px-3 py-2 text-sm" />
          </label>
          <Button type="submit" variant="secondary" size="sm" className="mt-2">Add</Button>
        </form>
      ) : null}
      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {gaps.map((gap) => (
          <li key={gap.id} className={`flex flex-wrap items-start justify-between gap-3 px-4 py-3 ${gap.status === "open" ? "" : "opacity-60"}`}>
            <div className="min-w-0">
              <p className="break-words font-medium">{gap.question}</p>
              <p className="text-xs text-muted">
                Asked {gap.count}× · {gap.source} · last {when(gap.lastSeenAt)} · {gap.status}
              </p>
            </div>
            {canEdit ? (
              <div className="flex flex-wrap gap-2">
                {gap.status === "open" ? (
                  <>
                    <form action={setGapStatusAction} className="flex gap-1">
                      <input type="hidden" name="id" value={gap.id} />
                      <input type="hidden" name="status" value="resolved" />
                      <label className="sr-only" htmlFor={`gap-article-${gap.id}`}>Answered by tutorial (slug)</label>
                      <input id={`gap-article-${gap.id}`} name="article" placeholder="tutorial slug (optional)" className="min-h-9 w-44 rounded-md border border-line px-2 text-xs" />
                      <Button type="submit" variant="secondary" size="sm">Answered</Button>
                    </form>
                    <form action={setGapStatusAction}>
                      <input type="hidden" name="id" value={gap.id} />
                      <input type="hidden" name="status" value="dismissed" />
                      <Button type="submit" variant="ghost" size="sm">Dismiss</Button>
                    </form>
                  </>
                ) : (
                  <form action={setGapStatusAction}>
                    <input type="hidden" name="id" value={gap.id} />
                    <input type="hidden" name="status" value="open" />
                    <Button type="submit" variant="ghost" size="sm">Reopen</Button>
                  </form>
                )}
              </div>
            ) : null}
          </li>
        ))}
        {gaps.length === 0 ? <li className="px-4 py-6 text-center text-sm text-muted">No unanswered questions yet.</li> : null}
      </ul>
    </div>
  );
}

async function ConnectTab({ canEdit, apiBase }: { canEdit: boolean; apiBase: string }) {
  const [setting, profiles, audiences, synced] = await Promise.all([
    readElevenSetting(),
    platformTx((tx) => tx.platformSupportProfile.findMany({ where: { archivedAt: null }, orderBy: { createdAt: "asc" } })),
    listAudiences(),
    platformTx((tx) => tx.platformSupportSyncDoc.groupBy({ by: ["profileId", "status"], where: { kind: "doc" }, _count: { _all: true } })),
  ]);
  const syncedFor = (profileId: string, status: string) => synced.find((row) => row.profileId === profileId && row.status === status)?._count._all ?? 0;
  const audienceName = Object.fromEntries(audiences.map((a) => [a.slug, a.name]));
  const AudienceBoxes = ({ id, checked }: { id: string; checked: readonly string[] }) => (
    <fieldset className="sm:col-span-3">
      <legend className="text-sm font-medium">Audiences it may read</legend>
      <div className="mt-1 flex flex-wrap gap-3">
        {audiences.map((audience) => (
          <label key={audience.slug} className="inline-flex min-h-11 items-center gap-2 text-sm" htmlFor={`${id}-${audience.slug}`}>
            <input id={`${id}-${audience.slug}`} type="checkbox" name="audiences" value={audience.slug} defaultChecked={checked.includes(audience.slug)} className="h-4 w-4" />
            {audience.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="text-base font-semibold">ElevenLabs connection</h2>
        <p className="mt-1 text-sm text-muted">The platform&apos;s own ElevenLabs API key, stored encrypted. Each access profile below with an agent id is pushed to it.</p>
        <p className="mt-2 text-sm">{setting ? <>Connected with key <code>{setting.keyHint}</code>.</> : "Not connected."}</p>
        {canEdit ? (
          <form action={connectElevenLabsAction} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="block min-w-0 flex-1 text-sm font-medium" htmlFor="el-key">
              {setting ? "Replace the API key" : "API key"}
              <input id="el-key" name="apiKey" type="password" autoComplete="off" className={input} />
            </label>
            <Button type="submit" size="sm">{setting ? "Replace" : "Connect"}</Button>
            {setting ? (
              <Button type="submit" name="intent" value="disconnect" variant="ghost" size="sm">Disconnect</Button>
            ) : null}
          </form>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Access profiles</h2>
        <p className="text-sm text-muted">
          As in Merlin: one profile per support agent or AI chat tool. Its key is its scope, the audiences it may read. Pushing a profile with an ElevenLabs agent id sends the tutorials in its audiences (changed ones only), the tools <code>get_user_context</code>, <code>search_tutorials</code> and <code>get_tutorial</code>, and the support guide. The tools pass the person&apos;s context token from the chat widget, so each answer is limited to what that person may read and the apps their organizations have.
        </p>
        {profiles.map((profile) => (
          <article key={profile.id} className="rounded-lg border border-line bg-white p-4">
            <p className="font-semibold">{profile.name}</p>
            <p className="text-xs text-muted">
              Reads: {profile.audiences.map((slug) => audienceName[slug] ?? slug).join(", ") || "nothing"} · key {profile.keyPrefix ? <code>{profile.keyPrefix}…</code> : "none yet"}
              {profile.lastUsedAt ? ` · last used ${when(profile.lastUsedAt)}` : ""}
              {profile.remoteAgentId ? <> · ElevenLabs agent <code>{profile.remoteAgentId}</code></> : ""}
              {profile.lastPushedAt ? ` · pushed ${when(profile.lastPushedAt)} (${syncedFor(profile.id, "synced")} documents${syncedFor(profile.id, "error") ? `, ${syncedFor(profile.id, "error")} failed` : ""})` : ""}
            </p>
            {canEdit ? (
              <>
                <form action={saveProfileAction} className="mt-3 grid gap-3 sm:grid-cols-3">
                  <input type="hidden" name="id" value={profile.id} />
                  <label className="block text-sm font-medium" htmlFor={`p-name-${profile.id}`}>
                    Name
                    <input id={`p-name-${profile.id}`} name="name" defaultValue={profile.name} required className={input} />
                  </label>
                  <label className="block text-sm font-medium" htmlFor={`p-agent-${profile.id}`}>
                    ElevenLabs agent id (optional)
                    <input id={`p-agent-${profile.id}`} name="remoteAgentId" defaultValue={profile.remoteAgentId ?? ""} className={input} />
                  </label>
                  <label className="block text-sm font-medium" htmlFor={`p-persona-${profile.id}`}>
                    Assistant name (optional)
                    <input id={`p-persona-${profile.id}`} name="personaName" defaultValue={profile.personaName} placeholder="Platform Support" className={input} />
                  </label>
                  <AudienceBoxes id={`p-aud-${profile.id}`} checked={profile.audiences} />
                  <label className="block text-sm font-medium sm:col-span-3" htmlFor={`p-context-${profile.id}`}>
                    Agent context (optional)
                    <span className="block text-xs font-normal text-muted">Tone, who this agent serves, facts it should know, when to hand over to a person. Added to its instructions on every push. It never overrides the safety rules.</span>
                    <textarea id={`p-context-${profile.id}`} name="agentContext" defaultValue={profile.agentContext} rows={5} maxLength={8000} className={`${input} min-h-28`} placeholder="e.g. Keep answers under five sentences. If someone needs help with their subscription, tell them to email their organization admin." />
                  </label>
                  <div className="sm:col-span-3">
                    <Button type="submit" variant="secondary" size="sm">Save</Button>
                  </div>
                </form>
                <div className="mt-3 flex flex-wrap items-start gap-3">
                  {setting ? (
                    <form action={pushProfileAction} className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="profileId" value={profile.id} />
                      <Button type="submit" size="sm">Push to ElevenLabs</Button>
                      <label className="inline-flex items-center gap-2 text-sm" htmlFor={`p-force-${profile.id}`}>
                        <input id={`p-force-${profile.id}`} type="checkbox" name="force" className="h-4 w-4" /> Re-send everything
                      </label>
                    </form>
                  ) : null}
                  <SecretButton action={profileKeyAction} label={profile.keyPrefix ? "Replace the key" : "Make a key"} hidden={{ profileId: profile.id }} confirm={profile.keyPrefix ? "The current key stops working at once. Continue?" : undefined} />
                  <form action={archiveProfileAction}>
                    <input type="hidden" name="id" value={profile.id} />
                    <Button type="submit" variant="ghost" size="sm">Archive</Button>
                  </form>
                </div>
              </>
            ) : null}
            <p className="mt-3 text-sm">
              <a href={`/support/bundle?profile=${profile.id}`} className="font-semibold text-accent">Download this profile&apos;s bundle (.zip)</a>
            </p>
          </article>
        ))}
        {profiles.length === 0 ? <p className="rounded-lg border border-line bg-white px-4 py-3 text-sm text-muted">No profiles yet.</p> : null}
        {canEdit ? (
          <form action={saveProfileAction} className="grid gap-3 rounded-lg border border-dashed border-line bg-white p-4 sm:grid-cols-3">
            <label className="block text-sm font-medium" htmlFor="p-new-name">
              New profile
              <input id="p-new-name" name="name" required placeholder="e.g. Support chat widget" className={input} />
            </label>
            <label className="block text-sm font-medium" htmlFor="p-new-agent">
              ElevenLabs agent id (optional)
              <input id="p-new-agent" name="remoteAgentId" className={input} />
            </label>
            <label className="block text-sm font-medium" htmlFor="p-new-persona">
              Assistant name (optional)
              <input id="p-new-persona" name="personaName" className={input} />
            </label>
            <AudienceBoxes id="p-new-aud" checked={["platform-wide", "org-admin", "agents-only"]} />
            <label className="block text-sm font-medium sm:col-span-3" htmlFor="p-new-context">
              Agent context (optional)
              <span className="block text-xs font-normal text-muted">Tone, who this agent serves, facts it should know, when to hand over to a person. Added to its instructions on every push. It never overrides the safety rules.</span>
              <textarea id="p-new-context" name="agentContext" rows={4} maxLength={8000} className={`${input} min-h-24`} />
            </label>
            <div className="sm:col-span-3">
              <Button type="submit" size="sm">Add profile</Button>
            </div>
          </form>
        ) : null}
      </section>

      <section className="rounded-lg border border-line bg-white p-4">
        <h2 className="text-base font-semibold">Read API</h2>
        <p className="mt-1 text-sm text-muted">
          Read-only, with a profile key (<code>Authorization: Bearer pcs_…</code>): <code>GET {apiBase}/articles</code>, <code>/articles/&lt;slug&gt;</code>, <code>/search?q=…</code>, and for one person <code>/user-context?token=…</code> (add <code>token=</code> to the others to limit them to that person). Searches that find nothing show up under Unanswered questions. <a href="/support/bundle" className="font-semibold text-accent">Download the Platform Wide bundle</a>.
        </p>
        <p className="mt-2 text-sm text-muted">AI agents connected to PubCommand (MCP) can also use <code>support_tutorials_search</code>, <code>support_tutorial_get</code> and <code>changelog_list</code>.</p>
      </section>
    </div>
  );
}

async function WidgetTab({ canEdit }: { canEdit: boolean }) {
  const widget = await readWidgetSetting();
  return (
    <section className="rounded-lg border border-line bg-white p-4">
      <h2 className="text-base font-semibold">Chat widget</h2>
      <p className="mt-1 text-sm text-muted">
        Paste a chat widget&apos;s embed code (for example ElevenLabs: <code>&lt;elevenlabs-convai agent-id=&quot;…&quot;&gt;&lt;/elevenlabs-convai&gt;&lt;script src=&quot;https://unpkg.com/@elevenlabs/convai-widget-embed&quot; async&gt;&lt;/script&gt;</code>). It shows bottom-right on every signed-in page: organization workspaces, the app pages and this console. Scripts must load over https.
      </p>
      <p className="mt-2 text-sm">Now: {widget.enabled && widget.html ? <b>on</b> : "off"}.</p>
      {canEdit ? (
        <form action={saveWidgetAction} className="mt-3 space-y-3">
          <label className="block text-sm font-medium" htmlFor="widget-html">
            Embed code
            <textarea id="widget-html" name="html" rows={6} defaultValue={widget.html} spellCheck={false} className="mt-1 block w-full rounded-md border border-line px-3 py-2 font-mono text-xs" />
          </label>
          <label className="inline-flex items-center gap-2 text-sm" htmlFor="widget-on">
            <input id="widget-on" type="checkbox" name="enabled" defaultChecked={widget.enabled} className="h-4 w-4" /> Show the widget
          </label>
          <div>
            <Button type="submit" size="sm">Save</Button>
          </div>
        </form>
      ) : widget.html ? (
        <pre className="mt-3 overflow-x-auto rounded-md bg-canvas p-3 text-xs">{widget.html}</pre>
      ) : null}
    </section>
  );
}
