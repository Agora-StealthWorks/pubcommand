import { Button, Input, Label } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteBadgeAction, saveBadgeAction } from "@/features/rooms/badge-actions";
import { BadgeChip } from "@/features/rooms/badge-chip";
import { BadgeLookFields } from "@/features/rooms/badge-form";
import { brandMembersById, searchBrandMembers, type BadgeMember } from "@/features/rooms/badge-members";
import type { RemoteBadge } from "@/features/rooms/client";
import { FormSwitches } from "@/features/rooms/form-switches";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, roomPublications, unlessOlder } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { BADGE_DEFAULT_COLOR, BADGE_RULES, BADGE_RULE_LABELS, badgeRuleSummary, type BadgeRule } from "../../../../../../../../../modules/rooms/badges";

/**
 * Live Rooms → User badges: the brand's badges next to names in room chat. Everyone with Rooms
 * can look; editing needs rooms.write. Badges live in Webinar Rooms (brandRef = the brand id).
 */
export default async function BadgesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string; notice?: string; edit?: string; q?: string; rule?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let badges: RemoteBadge[] | null;
  try {
    badges = await unlessOlder(api.listBadges(ctx.brand.id));
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  if (!badges) return <ApiProblem message="User badges need the latest Webinar Rooms. Once it is updated, badges can be added here." />;
  const editing = badges.find((b) => b.id === query.edit) ?? null;
  const search = (query.q ?? "").trim().slice(0, 120);
  const [pubs, assigned, found] = await Promise.all([
    roomPublications(ctx.resolved.id, ctx.brand.id),
    editing?.rule === "MANUAL" ? brandMembersById(ctx.resolved.id, ctx.brand.id, editing.memberIds) : Promise.resolve([] as BadgeMember[]),
    search ? searchBrandMembers(ctx.resolved.id, ctx.brand.id, search) : Promise.resolve([] as BadgeMember[]),
  ]);
  const pubName = new Map(pubs.all.map((p) => [p.id, p.code ? `${p.name} (${p.code})` : p.name]));
  const disabled = !access.can.write;
  const ruleNow: BadgeRule = editing?.rule ?? (BADGE_RULES.includes(query.rule as BadgeRule) ? (query.rule as BadgeRule) : "PRODUCT");
  const assignedIds = new Set(assigned.map((m) => m.id));
  const results = found.filter((m) => !assignedIds.has(m.id));
  const editParam = editing ? editing.id : "new";
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        Badges show next to people&apos;s names in room chat, for example &quot;Alpha member&quot; for everyone who owns a product. People earn them by owning a publication, by being a paying member,
        or by being given one by hand.
      </p>

      <section className="max-w-3xl space-y-3 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">{ctx.brand.name}&apos;s badges</h2>
        {badges.length === 0 ? <p className="text-sm text-muted">No badges yet. Add one below.</p> : null}
        <ul className="divide-y divide-line">
          {badges.map((badge) => (
            <li key={badge.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <BadgeChip badge={badge} size="md" />
                  {badge.showInChat ? null : <span className="rounded bg-canvas px-1.5 py-0.5 text-xs text-muted">Not shown in chat</span>}
                </span>
                <span className="block text-xs text-muted [overflow-wrap:anywhere]">{badgeRuleSummary(badge, (id) => pubName.get(id) ?? null)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/rooms/badges?edit=${badge.id}#badge-editor`} className="inline-flex min-h-11 items-center px-2 text-sm text-accent hover:underline">
                  {disabled ? "View" : "Edit"}
                </Link>
                {disabled ? null : (
                  <form action={deleteBadgeAction} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="badgeId" value={badge.id} />
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" required className="h-4 w-4" />
                      Sure
                    </label>
                    <Button type="submit" size="sm" variant="danger">
                      Delete badge
                    </Button>
                  </form>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section id="badge-editor" className="max-w-3xl scroll-mt-4 space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{editing ? `Edit "${editing.name}"` : "Add a badge"}</h2>
          {editing && !disabled ? (
            <Link href="/rooms/badges#badge-editor" className="text-sm text-accent hover:underline">
              Add a new badge instead
            </Link>
          ) : null}
        </div>
        <form action={saveBadgeAction} className="space-y-4" key={editing?.id ?? "new"}>
          <FormSwitches />
          {editing ? <input type="hidden" name="badgeId" value={editing.id} /> : null}
          <fieldset disabled={disabled} className="min-w-0 space-y-4">
            <BadgeLookFields idPrefix="badge" name={editing?.name ?? ""} color={editing?.color ?? BADGE_DEFAULT_COLOR} icon={editing?.icon ?? ""} />

            <div className="space-y-2">
              <p className="text-sm font-medium">Who gets it</p>
              <div className="grid gap-2 sm:grid-cols-3">
                {BADGE_RULES.map((rule) => (
                  <label
                    key={rule}
                    className="flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-[#eef2ff] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40"
                  >
                    <input type="radio" name="rule" value={rule} defaultChecked={ruleNow === rule} className="sr-only" />
                    <span className="text-sm font-semibold">{BADGE_RULE_LABELS[rule][0]}</span>
                    <span className="text-xs text-muted">{BADGE_RULE_LABELS[rule][1]}</span>
                  </label>
                ))}
              </div>
            </div>

            <fieldset data-when="rule=PRODUCT" className="min-w-0 space-y-2 rounded-lg bg-canvas p-3">
              <legend className="sr-only">Publications</legend>
              <p className="text-sm font-medium">Publications that earn it</p>
              {pubs.all.length === 0 ? (
                <p className="text-xs text-muted">This brand has no publications in Publication Setup yet.</p>
              ) : (
                <div className="grid max-h-72 gap-1 overflow-y-auto sm:grid-cols-2">
                  {pubs.all.map((p) => (
                    <label key={p.id} className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" name="publicationIds" value={p.id} defaultChecked={editing?.publicationIds.includes(p.id) ?? false} className="h-4 w-4" />
                      <span className="[overflow-wrap:anywhere]">{pubName.get(p.id)}</span>
                    </label>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted">Owning any one of them is enough. These are the same publications a website member&apos;s access is made of.</p>
            </fieldset>

            <fieldset data-when="rule=MANUAL" className="min-w-0 space-y-3 rounded-lg bg-canvas p-3">
              <legend className="sr-only">Members</legend>
              <p className="text-sm font-medium">Website members who have it</p>
              {assigned.length === 0 ? <p className="text-xs text-muted">Nobody yet. Find members below and tick them.</p> : null}
              <MemberTicks members={assigned} checked />
              <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                <div className="space-y-1.5">
                  <Label htmlFor="badge-q">Find a member</Label>
                  <Input id="badge-q" name="q" form="badge-member-search" defaultValue={search} minLength={2} maxLength={120} placeholder="Name or email" className="w-64" />
                </div>
                <Button type="submit" form="badge-member-search" size="sm" variant="secondary">
                  Search members
                </Button>
              </div>
              <p className="text-xs text-muted">Searching reloads the page: save your other changes first.</p>
              {search && results.length === 0 ? <p className="text-sm text-muted">No other members match &quot;{search}&quot;.</p> : null}
              {results.length ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted">Tick to give them the badge, then save</p>
                  <MemberTicks members={results} checked={false} />
                </div>
              ) : null}
            </fieldset>

            <div className="flex flex-wrap items-end gap-4">
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="showInChat" defaultChecked={editing?.showInChat ?? true} className="h-4 w-4" />
                Show it next to names in chat
              </label>
              <div className="space-y-1.5">
                <Label htmlFor="badge-order">Order</Label>
                <Input id="badge-order" name="sortOrder" type="number" inputMode="numeric" min={0} max={1000} defaultValue={editing?.sortOrder ?? badges.length} className="w-24" />
              </div>
            </div>
          </fieldset>
          {disabled ? null : <Button type="submit">{editing ? "Save badge" : "Add badge"}</Button>}
        </form>
        {/* The member search is its own GET form; its fields sit inside the badge form above (form="badge-member-search"). */}
        <form id="badge-member-search" method="get" action="/rooms/badges#badge-editor" className="hidden">
          <input type="hidden" name="edit" value={editParam} />
          <input type="hidden" name="rule" value="MANUAL" />
        </form>
      </section>
    </div>
  );
}

function MemberTicks({ members, checked }: { members: BadgeMember[]; checked: boolean }) {
  if (!members.length) return null;
  return (
    <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-md border border-line bg-white">
      {members.map((m) => (
        <li key={m.id}>
          <label className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm">
            <input type="checkbox" name="memberIds" value={m.id} defaultChecked={checked} className="h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="block font-medium [overflow-wrap:anywhere]">{m.name}</span>
              <span className="block text-xs text-muted [overflow-wrap:anywhere]">
                {m.email}
                {m.site ? ` · ${m.site}` : ""}
              </span>
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}
