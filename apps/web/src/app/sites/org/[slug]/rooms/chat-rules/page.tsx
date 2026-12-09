import { Button } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { saveBrandChatRulesAction } from "@/features/rooms/actions";
import { ChatRulesFields } from "@/features/rooms/chat-rules-form";
import { brandRoomsOrigin } from "@/features/rooms/brand-host";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandShared, brandThemes, roomsSiteDomain } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { chatRulesOf } from "../../../../../../../../../modules/rooms/rooms";

/** The brand's chat rules: moderation and viewer profiles for every room of the brand (a room can override them on its Chat tab). */
export default async function ChatRulesPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  const roomsOrigin = await brandRoomsOrigin(api, ctx.brand.id);
  let themes;
  try {
    themes = await brandThemes(api, ctx.brand.id);
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const rules = chatRulesOf(brandShared(themes).chatRules, roomsSiteDomain(roomsOrigin));
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-3xl text-sm text-muted">
        How chat works in every {ctx.brand.name} room: blocked words, links, pace, reports and viewer profiles. Staff (admins, moderators and hosts) skip these rules. A room can change any of them for
        itself on its Chat tab, under &quot;Chat rules for this room only&quot;.
      </p>
      {themes.length === 0 ? <p className="max-w-3xl rounded-xl border border-line bg-white p-4 text-sm text-muted">Add a room first: the rules are saved with {ctx.brand.name}&apos;s rooms.</p> : null}
      <form action={saveBrandChatRulesAction} className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <h2 className="text-base font-semibold">Chat rules for {ctx.brand.name}</h2>
        <fieldset disabled={disabled} className="min-w-0">
          <ChatRulesFields value={rules} idPrefix="brand-cr" />
        </fieldset>
        {disabled ? <p className="text-sm text-muted">You can look but not change these rules.</p> : <Button type="submit">Save chat rules</Button>}
      </form>
    </div>
  );
}
