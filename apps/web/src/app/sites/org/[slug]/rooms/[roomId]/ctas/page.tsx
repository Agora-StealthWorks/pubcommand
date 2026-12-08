import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteCtaAction, saveCtaAction } from "@/features/rooms/actions";
import type { RemoteCta } from "@/features/rooms/client";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, isoToLocal, roomsZone } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { CTA_COLOR_FIELDS, CTA_KIND_LABELS, CTA_KINDS, CTA_TRIGGER_LABELS, CTA_TRIGGERS, ctaWhen } from "../../../../../../../../../../modules/rooms/rooms";

function CtaFields({ cta, zone, prefix }: { cta: RemoteCta | null; zone: string; prefix: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-name`}>Name (staff only)</Label>
        <Input id={`${prefix}-name`} name="name" required maxLength={120} defaultValue={cta?.name ?? ""} placeholder="Half-off banner" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-kind`}>Kind</Label>
        <select id={`${prefix}-kind`} name="kind" className="pc-control w-full" defaultValue={cta?.kind ?? "BANNER"}>
          {CTA_KINDS.map((k) => (
            <option key={k} value={k}>
              {CTA_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${prefix}-headline`}>Headline</Label>
        <Input id={`${prefix}-headline`} name="headline" maxLength={200} defaultValue={cta?.headline ?? ""} />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${prefix}-body`}>Text</Label>
        <Textarea id={`${prefix}-body`} name="body" rows={2} maxLength={1000} defaultValue={cta?.body ?? ""} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-btn`}>Button text</Label>
        <Input id={`${prefix}-btn`} name="buttonText" maxLength={60} defaultValue={cta?.buttonText ?? ""} placeholder="Claim your seat" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-url`}>Button link</Label>
        <Input id={`${prefix}-url`} name="buttonUrl" type="url" maxLength={2000} defaultValue={cta?.buttonUrl ?? ""} placeholder="https://…" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-trigger`}>Shows</Label>
        <select id={`${prefix}-trigger`} name="trigger" className="pc-control w-full" defaultValue={cta?.trigger ?? "MANUAL"}>
          {CTA_TRIGGERS.map((t) => (
            <option key={t} value={t}>
              {CTA_TRIGGER_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-min`}>Minutes (for the minute triggers)</Label>
        <Input id={`${prefix}-min`} name="triggerMinute" type="number" min={0} max={1440} defaultValue={cta?.triggerMinute ?? ""} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-at`}>Clock time ({zone})</Label>
        <Input id={`${prefix}-at`} name="triggerAt" type="datetime-local" defaultValue={isoToLocal(cta?.triggerAt, zone)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${prefix}-cd`}>Countdown ends ({zone}, optional)</Label>
        <Input id={`${prefix}-cd`} name="countdownEndsAt" type="datetime-local" defaultValue={isoToLocal(cta?.countdownEndsAt, zone)} />
      </div>
      <fieldset className="space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">Colors</legend>
        <p className="text-xs text-muted">Unticked colors follow the room&apos;s Branding.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {CTA_COLOR_FIELDS.map((field) => {
            const own = cta?.[field.key] ?? null;
            return (
              <div key={field.key} className="flex min-h-11 items-center gap-2 text-sm">
                <input id={`${prefix}-${field.key}-own`} type="checkbox" name={`${field.key}Own`} defaultChecked={Boolean(own)} className="h-4 w-4" />
                <input
                  aria-label={`${field.label} color`}
                  name={field.key}
                  type="color"
                  defaultValue={own ?? field.fallback}
                  className="h-9 w-12 shrink-0 cursor-pointer rounded border border-line bg-white"
                />
                <label htmlFor={`${prefix}-${field.key}-own`}>Own {field.label.toLowerCase()} color</label>
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

export default async function RoomCtasPage({ params, searchParams }: { params: Promise<{ slug: string; roomId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    const [room, zone] = await Promise.all([brandRoom(api, roomId, ctx.brand.id), roomsZone(ctx.resolved.id)]);
    data = { room, zone };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, zone } = data;
  const ctas = room.ctas ?? [];
  const canWrite = access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <p className="max-w-2xl text-sm text-muted">
        Banners, pinned notes, pop-ups and highlights. &quot;By hand&quot; ones wait for someone to press Fire in Live controls; the others show on their own at the minute or time you set.
      </p>
      {ctas.length === 0 ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">No calls-to-action in this room yet.</div> : null}
      <ul className="space-y-3">
        {ctas.map((cta) => (
          <li key={cta.id} className="rounded-xl border border-line bg-white p-4">
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2">
                <span className="font-semibold [overflow-wrap:anywhere]">
                  {cta.name} <span className="text-xs font-normal text-muted">· {CTA_KIND_LABELS[cta.kind]} · shows {ctaWhen({ ...cta, triggerAt: cta.triggerAt ? isoToLocal(cta.triggerAt, zone).replace("T", " ") : null })}</span>
                </span>
                <span className="text-sm text-accent">{canWrite ? "Edit" : "View"}</span>
              </summary>
              <form action={saveCtaAction} className="mt-4 space-y-4">
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="ctaId" value={cta.id} />
                <fieldset disabled={!canWrite}>
                  <CtaFields cta={cta} zone={zone} prefix={`c${cta.id}`} />
                </fieldset>
                {canWrite ? <Button type="submit">Save</Button> : null}
              </form>
              {canWrite ? (
                <form action={deleteCtaAction} className="mt-3">
                  <input type="hidden" name="roomId" value={room.id} />
                  <input type="hidden" name="ctaId" value={cta.id} />
                  <Button type="submit" variant="danger" size="sm">
                    Delete
                  </Button>
                </form>
              ) : null}
            </details>
          </li>
        ))}
      </ul>
      {canWrite ? (
        <form action={saveCtaAction} className="max-w-3xl space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
          <h2 className="text-base font-semibold">New call-to-action</h2>
          <input type="hidden" name="roomId" value={room.id} />
          <CtaFields cta={null} zone={zone} prefix="new" />
          <Button type="submit">Add call-to-action</Button>
        </form>
      ) : null}
    </div>
  );
}
