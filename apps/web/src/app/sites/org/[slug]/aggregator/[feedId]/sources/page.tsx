import { Badge, Button, Input } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Flash } from "@/components/ui";
import { addDataType, addFeedSource, mergeDataTypes, renameDataType, setDataTypeEnabled, setLearnVoice, setSourceState } from "@/features/aggregator/actions";
import { aggregatorContext, canEditFeed, feedFor } from "@/features/aggregator/context";
import { sourcesTab } from "@/features/aggregator/data";

const STATE_LABEL: Record<string, string> = { TRACKED: "Tracked", SUGGESTED: "Suggested", MUTED: "Muted" };
const DISCOVERED: Record<string, string> = { agent: "found by the agent", user: "added by a person", grokbot: "found by GrokBot" };

export default async function FeedSources({ params, searchParams }: { params: Promise<{ slug: string; feedId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, feedId } = await params;
  const query = await searchParams;
  const context = await aggregatorContext(slug);
  if (!context.ok) notFound();
  const found = await feedFor(context.viewer, feedId);
  if (!found) notFound();
  const { feed } = found;
  const edit = canEditFeed(found.access);
  const { links, types } = await sourcesTab(context.viewer, feed);
  const groups = (["SUGGESTED", "TRACKED", "MUTED"] as const).map((state) => ({ state, rows: links.filter((l) => l.state === state) }));

  return (
    <>
      <Flash error={query.error} notice={query.notice} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="min-w-0 space-y-4">
          {edit ? (
            <form action={addFeedSource} className="flex flex-wrap gap-2 rounded-xl border border-line bg-white p-3">
              <input type="hidden" name="feedId" value={feed.id} />
              <Input name="source" placeholder="example.com or @handle" aria-label="Website or X account" className="min-w-0 flex-1" required />
              <Button type="submit" variant="secondary">
                Track source
              </Button>
            </form>
          ) : null}
          {groups.map(({ state, rows }) =>
            rows.length ? (
              <div key={state}>
                <h2 className="mb-2 text-sm font-semibold">
                  {STATE_LABEL[state]} · {rows.length}
                </h2>
                {state === "SUGGESTED" ? <p className="mb-2 text-xs text-muted">New sites the agents found articles on. Track the good ones so they are checked on every run; mute the rest.</p> : null}
                <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                  {rows.map((link) => (
                    <li key={link.id} className="flex flex-wrap items-center gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="pc-break text-sm font-semibold">
                          {link.source.homepage ? (
                            <a href={link.source.homepage} target="_blank" rel="noopener noreferrer" className="hover:underline">
                              {link.source.name}
                            </a>
                          ) : (
                            link.source.name
                          )}
                        </p>
                        <p className="text-xs text-muted">
                          {link.articleCount} articles · {DISCOVERED[link.source.discoveredBy] ?? link.source.discoveredBy}
                          {link.source.loginId ? " · signs in with a saved login" : ""}
                        </p>
                      </div>
                      {edit ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {state === "TRACKED" ? (
                            <form action={setLearnVoice} className="flex items-center gap-1">
                              <input type="hidden" name="feedId" value={feed.id} />
                              <input type="hidden" name="linkId" value={link.id} />
                              <input type="hidden" name="learnVoice" value={link.learnVoice ? "" : "on"} />
                              <button type="submit" aria-pressed={link.learnVoice} title="Learn this source's writing style for future content" className={`inline-flex min-h-11 items-center rounded-full border px-3 text-xs ${link.learnVoice ? "border-accent bg-accent/10 font-semibold text-accent" : "border-line"}`}>
                                Learn voice: {link.learnVoice ? "on" : "off"}
                              </button>
                            </form>
                          ) : null}
                          {(state === "SUGGESTED" ? ["TRACKED", "MUTED"] : state === "TRACKED" ? ["MUTED"] : ["TRACKED"]).map((next) => (
                            <form key={next} action={setSourceState}>
                              <input type="hidden" name="feedId" value={feed.id} />
                              <input type="hidden" name="linkId" value={link.id} />
                              <input type="hidden" name="state" value={next} />
                              <Button type="submit" variant="secondary">
                                {next === "TRACKED" ? (state === "MUTED" ? "Unmute" : "Track") : "Mute"}
                              </Button>
                            </form>
                          ))}
                        </div>
                      ) : (
                        <Badge>{STATE_LABEL[state]}</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
          {!links.length ? <p className="rounded-xl border border-line bg-white p-6 text-sm text-muted">No sources yet. They are added as the agents find articles.</p> : null}
          <p className="text-xs text-muted">Learn voice is off by default. Track a source, then turn it on for writers whose style you want future content tools to learn from. Muted sources are never used in this feed.</p>
        </section>

        <section className="min-w-0 space-y-3">
          <h2 className="text-sm font-semibold">Data types</h2>
          <p className="text-xs text-muted">The AI files each article under these. It creates new ones only when nothing fits, and merges near-duplicates every night. Turn one off to hide its articles and stop filing new ones under it.</p>
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {types.map((type) => (
              <li key={type.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`min-w-0 flex-1 text-sm font-semibold ${type.enabled ? "" : "text-muted line-through"}`}>{type.name}</span>
                  <span className="text-xs text-muted">{type._count.articles}</span>
                  {type.origin === "USER" ? <Badge>Yours</Badge> : null}
                  {edit ? (
                    <form action={setDataTypeEnabled}>
                      <input type="hidden" name="feedId" value={feed.id} />
                      <input type="hidden" name="typeId" value={type.id} />
                      <input type="hidden" name="enabled" value={type.enabled ? "" : "on"} />
                      <Button type="submit" variant="secondary">
                        {type.enabled ? "Turn off" : "Turn on"}
                      </Button>
                    </form>
                  ) : null}
                </div>
                {edit ? (
                  <details>
                    <summary className="cursor-pointer text-xs text-accent">Rename or merge</summary>
                    <div className="mt-2 space-y-2">
                      <form action={renameDataType} className="flex gap-2">
                        <input type="hidden" name="feedId" value={feed.id} />
                        <input type="hidden" name="typeId" value={type.id} />
                        <Input name="name" defaultValue={type.name} maxLength={60} aria-label="New name" className="min-w-0 flex-1" />
                        <Button type="submit" variant="secondary">
                          Rename
                        </Button>
                      </form>
                      {types.length > 1 ? (
                        <form action={mergeDataTypes} className="flex gap-2">
                          <input type="hidden" name="feedId" value={feed.id} />
                          <input type="hidden" name="typeId" value={type.id} />
                          <select name="intoId" className="pc-control min-w-0 flex-1" aria-label="Merge into">
                            {types
                              .filter((t) => t.id !== type.id)
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  Merge into {t.name}
                                </option>
                              ))}
                          </select>
                          <Button type="submit" variant="secondary">
                            Merge
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
            {!types.length ? <li className="p-3 text-sm text-muted">None yet.</li> : null}
          </ul>
          {edit ? (
            <form action={addDataType} className="flex gap-2">
              <input type="hidden" name="feedId" value={feed.id} />
              <Input name="name" placeholder="New data type" maxLength={60} aria-label="New data type" className="min-w-0 flex-1" required />
              <Button type="submit" variant="secondary">
                Add
              </Button>
            </form>
          ) : null}
        </section>
      </div>
    </>
  );
}
