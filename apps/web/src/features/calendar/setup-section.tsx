import { HexColorInput } from "@/components/hex-color-input";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { tenantDb } from "@pubcommand/db";
import { deleteChannelAction, saveChannelAction } from "./actions";
import type { calendarPage } from "./context";
import { listChannels, listPublications } from "./data";
import { canManagePublications } from "@/features/pubsetup/module";
import { Field, PubChip, Section } from "./ui";
import { loadOptions } from "./options";
import { EmailsPanel, OptionsPanel, TrashPanel } from "./setup-panels";
import { needsLinking } from "./needs-linking";
import { NeedsLinkingPanel } from "./needs-linking-panel";
import { loadCalendarRegistry } from "./registry-links";
import type { CalendarSetupSection } from "./setup-sections";

type Ctx = NonNullable<Awaited<ReturnType<typeof calendarPage>>>;

/**
 * One setup section of Settings → Calendar (moved from the Calendar's old Setup tab): the brand's publications and
 * channels, needs linking, field options, CUB emails or the trash. It works on the brand the person is in, like the
 * Calendar itself; changes need Calendar write access (the actions check it).
 */
export async function CalendarSetupSectionView({ ctx, section }: { ctx: Ctx; section: CalendarSetupSection }) {
  if (section === "links") {
    const registry = await loadCalendarRegistry(ctx.resolved.id, ctx.brand.id);
    const [items, publications] = await Promise.all([needsLinking(ctx.resolved.id, ctx.brand.id, registry), listPublications(ctx.resolved.id, ctx.brand.id, true)]);
    return <NeedsLinkingPanel items={items} registry={registry} publications={publications.filter((p) => p.active)} canWrite={ctx.canWrite} />;
  }
  if (section === "options") {
    const [options, saved] = await Promise.all([
      loadOptions(ctx.resolved.id, ctx.brand.id),
      tenantDb(ctx.resolved.id).calendarFieldOption.findMany({ where: { brandId: ctx.brand.id }, select: { field: true }, distinct: ["field"] }),
    ]);
    return <OptionsPanel options={options} canWrite={ctx.canWrite} customized={new Set(saved.map((r) => r.field))} />;
  }
  if (section === "emails") return <EmailsPanel organizationId={ctx.resolved.id} brandId={ctx.brand.id} canWrite={ctx.canWrite} />;
  if (section === "trash") return <TrashPanel organizationId={ctx.resolved.id} brandId={ctx.brand.id} canWrite={ctx.canWrite} />;

  const [publications, channels] = await Promise.all([listPublications(ctx.resolved.id, ctx.brand.id, true), listChannels(ctx.resolved.id, ctx.brand.id)]);
  const canManage = canManagePublications(ctx.subject, ctx.scope);
  return (
    <div className="space-y-5">
      <Section title={`Publications · ${publications.length}`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
            Each newsletter or list {ctx.brand.name} mails. Publications, their editors and branding are managed in Publication Setup.
          </p>
          {canManage ? (
            <Link href="/settings/publication-setup" className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white">
              Manage in Publication Setup →
            </Link>
          ) : (
            <span className="text-xs text-muted">Ask an admin to add or change publications.</span>
          )}
        </div>
        <ul className="divide-y divide-line rounded-lg border border-line">
          {publications.map((pub) => (
            <li key={pub.id} className="flex flex-wrap items-center gap-3 p-3">
              {pub.hasLogo ? <img src={`/editorial/setup/logo/${pub.id}`} alt="" className="h-8 w-8 rounded object-contain" /> : null}
              <PubChip code={pub.code} color={pub.color} />
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-medium">{pub.name}</span>
              {!pub.active ? <span className="text-xs text-muted">Retired</span> : null}
              {canManage ? (
                <Link href={`/settings/publication-setup/publications/${pub.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent">
                  Edit
                </Link>
              ) : null}
            </li>
          ))}
          {publications.length === 0 ? <li className="p-4 text-sm text-muted">No publications yet.</li> : null}
        </ul>
      </Section>

      <Section title={`Channels and rooms · ${channels.length}`}>
        <p className="mb-3 text-sm text-muted">Optional. Where events happen: a webinar room, a livestream, a podcast feed, a venue. Used to filter the calendar.</p>
        <ul className="flex flex-wrap gap-2">
          {channels.map((c) => (
            <li key={c.id} className="inline-flex items-center gap-2 rounded-md border border-line py-1 pl-2 pr-1 text-sm">
              <span className="h-3 w-3 rounded-full" style={{ background: c.color }} aria-hidden />
              {c.name}
              {ctx.canWrite ? (
                <form action={deleteChannelAction}>
                  <input type="hidden" name="channelId" value={c.id} />
                  <button type="submit" className="inline-flex h-9 w-9 items-center justify-center rounded text-muted hover:bg-canvas" aria-label={`Remove ${c.name}`}>
                    ×
                  </button>
                </form>
              ) : null}
            </li>
          ))}
          {channels.length === 0 ? <li className="text-sm text-muted">None yet.</li> : null}
        </ul>
        {ctx.canWrite ? (
          <form action={saveChannelAction} className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="New channel">
              <Input name="name" required maxLength={80} />
            </Field>
            <HexColorInput name="color" defaultValue="#27455c" label="Color" />
            <Button type="submit" variant="secondary">
              Add
            </Button>
          </form>
        ) : null}
      </Section>
    </div>
  );
}
