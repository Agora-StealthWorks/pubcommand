import Link from "next/link";
import { Flash } from "@/components/ui";
import { FEED_LABELS, FEEDS, LIST_CATEGORIES, LIST_CATEGORY_LABELS, PUBLISHER_TYPE_LABELS, PUBLISHER_TYPES, isOneOf, type Feed, type ListCategory } from "../../../../../../../../modules/ispy/index";
import { loadCalendarPublications, loadOrgOptions, loadRegistry, type Registry } from "@/features/ispy/console-data";
import { AddListToSetupButton, CreateInboxButton, DeleteListButton, DeletePublicationButton, DeletePublisherButton, MergeIntoForm, type CalOption, type OrgOption } from "@/features/ispy/console-forms";
import { Back, ago, btnPrimary, btnSm, card, input, label, Pill, statusTone } from "@/features/ispy/console-ui";
import { syncWithPubCommandAction } from "@/features/ispy/console-actions";
import { makeListOfBrandAction, moveListToBrandAction, saveGroupAction, saveListAction, savePublicationAction, savePublisherAction } from "@/features/ispy/registry-actions";
import { Popup } from "@/features/ispy/popup";

export const metadata = { title: "iSpy · Publications" };

type Query = { feed?: string; q?: string; error?: string; notice?: string };
type Publisher = Registry["publishers"][number];
type Publication = Registry["publications"][number];
type List = Registry["lists"][number];
type Inbox = Registry["inboxes"][number];

/**
 * Admin → iSpy → Publications: Group → Publisher (a PubCommand organization) → Publication
 * (one of its brands) → Lists (its Publication Setup records, editorial or dedicated).
 * Everything is edited in a Settings popup; merging is a button inside it.
 */
export default async function PublicationsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const feed: Feed = isOneOf(FEEDS, query.feed) ? query.feed : "FINPUB";
  const [registry, orgs] = await Promise.all([loadRegistry(feed), loadOrgOptions()]);
  const cals = await loadCalendarPublications(registry.publications.map((p) => p.linkedBrandId).filter((x): x is string => !!x));
  const back = `/ispy/publications?feed=${feed}${query.q ? `&q=${encodeURIComponent(query.q)}` : ""}`;
  const q = (query.q ?? "").trim().toLowerCase();

  const ctx: Ctx = {
    registry,
    orgs,
    cals,
    back,
    feed,
    orgName: new Map(orgs.map((o) => [o.id, o.name])),
    brandName: new Map(orgs.flatMap((o) => o.brands.map((b) => [b.id, `${o.name} › ${b.name}`] as const))),
    groups: registry.publishers.filter((p) => p.type === "GROUP"),
  };
  const real = registry.publishers.filter((p) => p.type !== "GROUP" && p.type !== "AFFILIATE");
  const matches = (p: Publisher) => {
    if (!q) return true;
    const hay = [p.name, ...p.domains, ctx.orgName.get(p.linkedOrganizationId ?? "") ?? "", ...registry.publications.filter((x) => x.publisherId === p.id).map((x) => x.name), ...registry.lists.filter((x) => x.publisherId === p.id).map((x) => x.name), ...registry.inboxes.filter((x) => x.publisherId === p.id).map((x) => x.address)].join(" ").toLowerCase();
    return hay.includes(q);
  };
  const shown = real.filter(matches);
  const ungrouped = shown.filter((p) => !p.parentId || !ctx.groups.some((g) => g.id === p.parentId));

  return (
    <div className="flex flex-col gap-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">Publications</h2>
          <p className="text-sm text-muted">Group → Publisher (a PubCommand organization) → Publication (one of its brands) → Lists (its Publication Setup records, editorial or dedicated). Affiliates are under <Link className="underline" href="/ispy/affiliates">Affiliate Lists</Link>.</p>
        </div>
        <nav aria-label="Feed" className="inline-flex gap-1 rounded-lg border border-line bg-white p-1">
          {FEEDS.map((f) => (
            <Link key={f} href={`/ispy/publications?feed=${f}`} aria-current={f === feed ? "page" : undefined} className={`inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold ${f === feed ? "bg-accent text-white" : "hover:bg-canvas"}`}>
              {FEED_LABELS[f]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Popup label="Org chart" title={`Org chart · ${FEED_LABELS[feed]}`} wide>
          <OrgChart ctx={ctx} />
        </Popup>
        <Popup label="+ Group" title="Add a group">
          <GroupForm ctx={ctx} />
        </Popup>
        <Popup label="+ Publisher" title="Add a publisher">
          <PublisherSettings ctx={ctx} />
        </Popup>
        <form action={syncWithPubCommandAction} title="Lines iSpy up with PubCommand: each organization's publisher, each brand's publication, and a list for every Publication Setup record. Makes no inboxes.">
          <Back to={back} />
          <button type="submit" className={btnSm}>Sync with PubCommand</button>
        </form>
        <form className="ml-auto flex min-w-0 flex-1 gap-2 sm:max-w-sm" action="/ispy/publications">
          <input type="hidden" name="feed" value={feed} />
          <label className="sr-only" htmlFor="pub-q">Search</label>
          <input id="pub-q" name="q" defaultValue={query.q} placeholder="Search publishers, brands, lists, inboxes…" className="pc-control min-w-0 flex-1" />
          <button className={btnSm} type="submit">Search</button>
        </form>
      </div>

      {ctx.groups.map((g) => {
        const members = shown.filter((p) => p.parentId === g.id);
        if (q && !members.length) return null;
        return (
          <section key={g.id} className={`${card} p-3`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold">{g.name}</h3>
              <Pill>group</Pill>
              <span className="text-xs text-muted">{members.length} publisher{members.length === 1 ? "" : "s"}</span>
              <span className="ml-auto">
                <Popup label="Settings" title={`${g.name} (group)`}>
                  <GroupForm ctx={ctx} group={g} />
                  <div className="mt-4 border-t border-line pt-3">
                    <DeletePublisherButton id={g.id} back={back} />
                  </div>
                </Popup>
              </span>
            </div>
            <div className="mt-2 flex flex-col gap-2">
              {members.length ? members.map((p) => <PublisherBlock key={p.id} ctx={ctx} publisher={p} open={!!q} />) : <p className="text-sm text-muted">No publishers in this group yet. Pick it in a publisher&apos;s settings.</p>}
            </div>
          </section>
        );
      })}

      {ungrouped.length ? (
        <section className={`${card} p-3`}>
          <h3 className="text-base font-semibold">Not in a group</h3>
          <div className="mt-2 flex flex-col gap-2">
            {ungrouped.map((p) => (
              <PublisherBlock key={p.id} ctx={ctx} publisher={p} open={!!q} />
            ))}
          </div>
        </section>
      ) : null}
      {!shown.length ? <p className="text-sm text-muted">No publishers in {FEED_LABELS[feed]}{q ? " match that search" : " yet. Add one, or Sync with PubCommand"}.</p> : null}
    </div>
  );
}

type Ctx = { registry: Registry; orgs: OrgOption[]; cals: CalOption[]; back: string; feed: Feed; orgName: Map<string, string>; brandName: Map<string, string>; groups: Publisher[] };

function BrandSelect({ ctx, name = "brandId", value, required, none = "(not linked)" }: { ctx: Ctx; name?: string; value?: string | null; required?: boolean; none?: string }) {
  return (
    <select name={name} defaultValue={value ?? ""} required={required} className={input}>
      <option value="">{none}</option>
      {ctx.orgs
        .filter((o) => o.brands.length)
        .map((o) => (
          <optgroup key={o.id} label={o.name}>
            {o.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </optgroup>
        ))}
    </select>
  );
}

function InboxChip({ inbox }: { inbox: Inbox }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <code className="pc-break text-xs">{inbox.address}</code>
      <Pill tone={statusTone(inbox.status)}>{inbox.status === "PENDING_SIGNUP" ? "subscribe me" : inbox.status.toLowerCase()}</Pill>
    </span>
  );
}

function GroupForm({ ctx, group }: { ctx: Ctx; group?: Publisher }) {
  return (
    <form action={saveGroupAction} className="flex flex-col gap-3">
      <Back to={ctx.back} />
      {group ? <input type="hidden" name="id" value={group.id} /> : null}
      <label className={label}>
        Group name
        <input name="name" required defaultValue={group?.name} placeholder="e.g. Agora" className={input} />
      </label>
      <label className={label}>
        Feed
        <select name="feed" defaultValue={group?.feed ?? ctx.feed} className={input}>
          {FEEDS.map((f) => (
            <option key={f} value={f}>
              {FEED_LABELS[f]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={btnPrimary}>{group ? "Save group" : "Add group"}</button>
    </form>
  );
}

function PublisherSettings({ ctx, publisher }: { ctx: Ctx; publisher?: Publisher }) {
  const p = publisher;
  return (
    <form action={savePublisherAction} className="flex flex-col gap-3">
      <Back to={ctx.back} />
      {p ? <input type="hidden" name="id" value={p.id} /> : null}
      <label className={label}>
        Publisher name
        <input name="name" required defaultValue={p?.name} placeholder="e.g. Banyan Hill" className={input} />
      </label>
      <label className={label}>
        PubCommand organization
        <select name="organizationId" defaultValue={p?.linkedOrganizationId ?? ""} className={input}>
          <option value="">(not a PubCommand organization: a competitor)</option>
          {ctx.orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Group
          <select name="parentId" defaultValue={p?.parentId ?? ""} className={input}>
            <option value="">(none)</option>
            {ctx.groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Feed
          <select name="feed" defaultValue={p?.feed ?? ctx.feed} className={input}>
            {FEEDS.map((f) => (
              <option key={f} value={f}>
                {FEED_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Type
          <select name="type" defaultValue={p?.type ?? "COMPETITOR"} className={input}>
            {PUBLISHER_TYPES.filter((t) => t !== "GROUP" && t !== "AFFILIATE").map((t) => (
              <option key={t} value={t}>
                {PUBLISHER_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Sender matching</summary>
        <div className="mt-2 flex flex-col gap-3">
          <label className={label}>
            Sending domains (one per line)
            <textarea name="domains" rows={2} defaultValue={p?.domains.join("\n")} className={`${input} py-2`} />
          </label>
          <label className={label}>
            From addresses
            <textarea name="fromAddresses" rows={2} defaultValue={p?.fromAddresses.join("\n")} className={`${input} py-2`} />
          </label>
          <label className={label}>
            Website
            <input name="website" defaultValue={p?.website ?? ""} className={input} />
          </label>
        </div>
      </details>
      <button type="submit" className={btnPrimary}>{p ? "Save publisher" : "Add publisher"}</button>
    </form>
  );
}

function PublisherBlock({ ctx, publisher: p, open }: { ctx: Ctx; publisher: Publisher; open: boolean }) {
  const pubs = ctx.registry.publications.filter((x) => x.publisherId === p.id);
  const loose = ctx.registry.lists.filter((l) => l.publisherId === p.id && !l.publicationId);
  const catchAlls = ctx.registry.inboxes.filter((i) => i.publisherId === p.id && i.level === "PUBLISHER_CATCHALL" && i.status !== "RETIRED");
  const others = ctx.registry.publishers.filter((x) => x.type !== "AFFILIATE" && x.type !== "GROUP" && x.id !== p.id).map((x) => ({ id: x.id, label: x.name }));
  return (
    <details open={open} className="rounded-md border border-line bg-[#fcfcfd]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2">
        <strong>{p.name}</strong>
        {p.linkedOrganizationId ? <Pill tone="ok">{ctx.orgName.get(p.linkedOrganizationId) ?? "organization"}</Pill> : <Pill>{p.type === "UNKNOWN" ? "unknown" : "competitor"}</Pill>}
        <span className="text-xs text-muted">
          {pubs.length} publication{pubs.length === 1 ? "" : "s"} · {ctx.registry.lists.filter((l) => l.publisherId === p.id).length} lists
        </span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-line px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Popup label="Settings" title={`${p.name} (publisher)`}>
            <PublisherSettings ctx={ctx} publisher={p} />
            <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Catch-all inbox:</span>
                {catchAlls.map((i) => (
                  <InboxChip key={i.id} inbox={i} />
                ))}
                <CreateInboxButton level="PUBLISHER_CATCHALL" publisherId={p.id} name={p.name} back={ctx.back} labelText={catchAlls.length ? "+ New catch-all" : "+ Create catch-all"} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Popup label="Merge…" title={`Merge ${p.name} into another publisher`}>
                  <MergeIntoForm kind="publisher" fromId={p.id} options={others} back={ctx.back} />
                </Popup>
                <DeletePublisherButton id={p.id} back={ctx.back} />
              </div>
            </div>
          </Popup>
          <Popup label="+ Publication" title={`Add a publication to ${p.name}`}>
            <PublicationSettings ctx={ctx} publisherId={p.id} />
          </Popup>
          <Link href={`/ispy/mail?publisher=${p.id}`} className="text-sm underline">View mail</Link>
        </div>
        {pubs.map((pub) => (
          <PublicationBlock key={pub.id} ctx={ctx} publication={pub} />
        ))}
        {loose.length ? (
          <div className="rounded-md border border-dashed border-line p-2">
            <p className="text-xs font-semibold text-muted">Lists not under a publication yet: open a list&apos;s settings and move it to a brand.</p>
            <ListTable ctx={ctx} lists={loose} brandId={null} />
          </div>
        ) : null}
        {!pubs.length && !loose.length ? <p className="text-sm text-muted">No publications yet.</p> : null}
      </div>
    </details>
  );
}

function PublicationSettings({ ctx, publication, publisherId }: { ctx: Ctx; publication?: Publication; publisherId: string }) {
  const pub = publication;
  return (
    <form action={savePublicationAction} className="flex flex-col gap-3">
      <Back to={ctx.back} />
      {pub ? <input type="hidden" name="id" value={pub.id} /> : null}
      <input type="hidden" name="publisherId" value={publisherId} />
      <label className={label}>
        Publication name
        <input name="name" required defaultValue={pub?.name} placeholder="e.g. Grey Swan Fraternity" className={input} />
      </label>
      <label className={label}>
        PubCommand brand (it moves under that brand&apos;s organization)
        <BrandSelect ctx={ctx} value={pub?.linkedBrandId} none="(not a PubCommand brand)" />
      </label>
      <label className={label}>
        Other names it goes by
        <input name="aliases" defaultValue={pub?.aliases.join(", ")} className={input} />
      </label>
      <button type="submit" className={btnPrimary}>{pub ? "Save publication" : "Add publication"}</button>
    </form>
  );
}

function PublicationBlock({ ctx, publication: pub }: { ctx: Ctx; publication: Publication }) {
  const lists = ctx.registry.lists.filter((l) => l.publicationId === pub.id);
  const inboxes = ctx.registry.inboxes.filter((i) => i.publicationId === pub.id && i.level === "PUBLICATION" && i.status !== "RETIRED");
  const others = ctx.registry.publications.filter((x) => x.id !== pub.id).map((x) => ({ id: x.id, label: `${x.name} — ${ctx.registry.publishers.find((y) => y.id === x.publisherId)?.name ?? ""}` }));
  return (
    <div className="rounded-md border border-line bg-white p-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm">{pub.name}</strong>
        {pub.linkedBrandId ? <Pill tone="ok">brand: {ctx.brandName.get(pub.linkedBrandId)?.split(" › ").pop() ?? "linked"}</Pill> : <Pill>no brand</Pill>}
        <span className="text-xs text-muted">{lists.length} list{lists.length === 1 ? "" : "s"}</span>
        <span className="ml-auto flex flex-wrap gap-2">
          <Popup label="Settings" title={`${pub.name} (publication)`}>
            <PublicationSettings ctx={ctx} publication={pub} publisherId={pub.publisherId} />
            <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Publication inbox:</span>
                {inboxes.map((i) => (
                  <InboxChip key={i.id} inbox={i} />
                ))}
                <CreateInboxButton level="PUBLICATION" publisherId={pub.publisherId} publicationId={pub.id} name={pub.name} back={ctx.back} labelText={inboxes.length ? "+ New inbox" : "+ Create inbox"} />
              </div>
              <form action={makeListOfBrandAction} className="flex flex-wrap items-end gap-2">
                <Back to={ctx.back} />
                <input type="hidden" name="publicationId" value={pub.id} />
                {pub.linkedBrandId ? (
                  <>
                    <input type="hidden" name="brandId" value={pub.linkedBrandId} />
                    <p className="w-full text-xs text-muted">Is {pub.name} really one list of {ctx.brandName.get(pub.linkedBrandId)?.split(" › ").pop() ?? "its brand"} (not the brand itself)?</p>
                    <button type="submit" className={btnSm}>
                      Make it a list of {ctx.brandName.get(pub.linkedBrandId)?.split(" › ").pop() ?? "its brand"}
                    </button>
                  </>
                ) : (
                  <>
                    <label className={`${label} min-w-0 flex-1`}>
                      Really one list of a brand? Make it a list of…
                      <BrandSelect ctx={ctx} required none="Pick the brand" />
                    </label>
                    <button type="submit" className={btnSm}>Make it a list</button>
                  </>
                )}
              </form>
              <div className="flex flex-wrap gap-2">
                <Popup label="Merge…" title={`Merge ${pub.name} into another publication`}>
                  <MergeIntoForm kind="publication" fromId={pub.id} options={others} back={ctx.back} />
                </Popup>
                <DeletePublicationButton id={pub.id} back={ctx.back} />
              </div>
            </div>
          </Popup>
          <Popup label="+ List" title={`Add a list to ${pub.name}`}>
            <ListSettings ctx={ctx} publicationId={pub.id} brandId={pub.linkedBrandId} />
          </Popup>
        </span>
      </div>
      {lists.length ? <ListTable ctx={ctx} lists={lists} brandId={pub.linkedBrandId} /> : <p className="mt-1 text-sm text-muted">No lists yet.</p>}
    </div>
  );
}

function ListSettings({ ctx, list: l, publicationId, brandId }: { ctx: Ctx; list?: List; publicationId: string; brandId: string | null }) {
  const records = brandId ? ctx.cals.filter((c) => c.brandId === brandId) : [];
  return (
    <form action={saveListAction} className="flex flex-col gap-3">
      <Back to={ctx.back} />
      {l ? <input type="hidden" name="id" value={l.id} /> : null}
      <input type="hidden" name="publicationId" value={publicationId} />
      <label className={label}>
        List name
        <input name="name" required defaultValue={l?.name} className={input} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Editorial or dedicated
          <select name="kind" defaultValue={l?.kind ?? "EDITORIAL"} className={input}>
            <option value="EDITORIAL">Editorial (its own issues)</option>
            <option value="DEDICATED">Dedicated (sponsored sends)</option>
          </select>
        </label>
        <label className={label}>
          Type
          <select name="category" defaultValue={l?.category ?? "FREE_EDITORIAL"} className={input}>
            {LIST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {LIST_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={label}>
        Publication Setup record {brandId ? "" : "(give the publication a brand first)"}
        <select name="recordId" defaultValue={l?.linkedCalendarPublicationId && records.some((r) => r.id === l.linkedCalendarPublicationId) ? l.linkedCalendarPublicationId : ""} className={input}>
          <option value="">(none)</option>
          {records.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({r.code})
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Other names (synonyms)
        <input name="synonyms" defaultValue={l?.synonyms.join(", ")} className={input} />
      </label>
      <button type="submit" className={btnPrimary}>{l ? "Save list" : "Add list"}</button>
    </form>
  );
}

function ListTable({ ctx, lists, brandId }: { ctx: Ctx; lists: List[]; brandId: string | null }) {
  return (
    <div className="pc-scroll mt-2">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead className="bg-[#fafbfc]">
          <tr>
            <th scope="col" className="px-2 py-1.5 text-left text-xs font-semibold text-muted">List</th>
            <th scope="col" className="px-2 py-1.5 text-left text-xs font-semibold text-muted">Kind · type</th>
            <th scope="col" className="px-2 py-1.5 text-left text-xs font-semibold text-muted">Publication Setup</th>
            <th scope="col" className="px-2 py-1.5 text-left text-xs font-semibold text-muted">Inbox</th>
            <th scope="col" className="px-2 py-1.5 text-right text-xs font-semibold text-muted">7 days</th>
            <th scope="col" className="px-2 py-1.5"><span className="sr-only">Settings</span></th>
          </tr>
        </thead>
        <tbody>
          {lists.map((l) => {
            const inboxes = ctx.registry.inboxes.filter((i) => i.listId === l.id && i.status !== "RETIRED");
            const record = ctx.cals.find((c) => c.id === l.linkedCalendarPublicationId);
            const inBrand = !!record && record.brandId === brandId;
            return (
              <tr key={l.id} className="border-t border-line align-top">
                <td className="px-2 py-1.5 font-semibold">
                  {l.name} <Link href={`/ispy/mail?list=${l.id}`} className="text-xs font-normal underline">mail</Link>
                </td>
                <td className="px-2 py-1.5 text-xs">{l.kind === "DEDICATED" ? "Dedicated" : "Editorial"} · {LIST_CATEGORY_LABELS[l.category as ListCategory] ?? l.category}</td>
                <td className="px-2 py-1.5">{inBrand ? <Pill tone="ok">{record.code}</Pill> : <span className="text-xs text-muted">not linked</span>}</td>
                <td className="px-2 py-1.5">
                  {inboxes.map((i) => (
                    <div key={i.id} className="flex flex-wrap items-center gap-1">
                      <InboxChip inbox={i} />
                      <span className="text-xs text-muted">last {ago(i.lastMessageAt)}</span>
                    </div>
                  ))}
                  {inboxes.length ? null : <span className="text-xs text-muted">none</span>}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{l.perWeek}</td>
                <td className="px-2 py-1.5 text-right">
                  <Popup label="Settings" title={`${l.name} (list)`} className={btnSm}>
                    {l.publicationId ? <ListSettings ctx={ctx} list={l} publicationId={l.publicationId} brandId={brandId} /> : <p className="text-sm text-muted">Move it to a brand first (below), then set its details.</p>}
                    <div className="mt-4 flex flex-col gap-3 border-t border-line pt-3">
                      {brandId && !inBrand ? <AddListToSetupButton listId={l.id} back={ctx.back} /> : null}
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="text-muted">Inbox:</span>
                        {inboxes.map((i) => (
                          <InboxChip key={i.id} inbox={i} />
                        ))}
                        {inboxes.length ? null : <CreateInboxButton level="LIST" publisherId={l.publisherId} publicationId={l.publicationId} listId={l.id} name={l.name} back={ctx.back} labelText="+ Create inbox" />}
                      </div>
                      <form action={moveListToBrandAction} className="flex flex-wrap items-end gap-2">
                        <Back to={ctx.back} />
                        <input type="hidden" name="listId" value={l.id} />
                        <label className={`${label} min-w-0 flex-1`}>
                          Move to another brand
                          <BrandSelect ctx={ctx} required none="Pick the brand" />
                        </label>
                        <button type="submit" className={btnSm}>Move</button>
                      </form>
                      <DeleteListButton id={l.id} back={ctx.back} />
                    </div>
                  </Popup>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Group → Publisher → Publication → Lists, at a glance. Agora is highlighted. */
function OrgChart({ ctx }: { ctx: Ctx }) {
  const real = ctx.registry.publishers.filter((p) => p.type !== "GROUP" && p.type !== "AFFILIATE");
  const tiers: { group: Publisher | null; publishers: Publisher[] }[] = [
    ...ctx.groups.map((g) => ({ group: g, publishers: real.filter((p) => p.parentId === g.id) })),
    { group: null, publishers: real.filter((p) => !p.parentId || !ctx.groups.some((g) => g.id === p.parentId)) },
  ].filter((t) => t.publishers.length || t.group);
  return (
    <div className="flex flex-col gap-3 text-sm">
      {tiers.map((t) => {
        const agora = !!t.group && /agora/i.test(t.group.name);
        return (
          <section key={t.group?.id ?? "none"} className={`rounded-lg border p-3 ${agora ? "border-accent bg-[#eef4ff]" : "border-line"}`}>
            <h4 className={`font-semibold ${agora ? "text-accent" : ""}`}>
              {t.group ? t.group.name : "Not in a group"}
              {agora ? <span className="ml-2 rounded-full bg-accent px-2 py-0.5 text-xs text-white">Agora</span> : null}
            </h4>
            <ul className="mt-2 flex flex-col gap-2 border-l-2 border-line pl-3">
              {t.publishers.map((p) => (
                <li key={p.id}>
                  <span className="font-semibold">{p.name}</span>
                  {p.linkedOrganizationId ? <span className="text-xs text-muted"> · {ctx.orgName.get(p.linkedOrganizationId)}</span> : null}
                  <ul className="mt-1 flex flex-col gap-1 border-l border-line pl-3">
                    {ctx.registry.publications
                      .filter((x) => x.publisherId === p.id)
                      .map((pub) => {
                        const lists = ctx.registry.lists.filter((l) => l.publicationId === pub.id);
                        return (
                          <li key={pub.id}>
                            {pub.name}
                            {lists.length ? <span className="text-xs text-muted"> — {lists.map((l) => `${l.name}${l.kind === "DEDICATED" ? " (ded)" : ""}`).join(", ")}</span> : null}
                          </li>
                        );
                      })}
                  </ul>
                </li>
              ))}
              {!t.publishers.length ? <li className="text-muted">No publishers yet.</li> : null}
            </ul>
          </section>
        );
      })}
      <p className="text-xs text-muted">Edit any level from its Settings button on the page.</p>
    </div>
  );
}

