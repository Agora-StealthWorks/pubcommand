import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { deleteCtaAction, deleteCtaFolderAction, moveCtaAction, saveCtaAction, saveCtaFolderAction } from "@/features/rooms/actions";
import type { RemoteCta, RemoteCtaFolder } from "@/features/rooms/client";
import { CtaLivePreview, CtaPreview, type CtaPreviewModel } from "@/features/rooms/cta-preview";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, isoToLocal, roomCtas, roomsZone } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import {
  CTA_ALIGNS,
  CTA_BADGE_LABELS,
  CTA_BADGES,
  CTA_BORDER_LABELS,
  CTA_BORDER_STYLES,
  CTA_COLOR_FIELDS,
  CTA_EFFECT_LABELS,
  CTA_EFFECTS,
  CTA_KIND_HELP,
  CTA_KIND_ICONS,
  CTA_KIND_LABELS,
  CTA_KINDS,
  CTA_TRIGGER_LABELS,
  CTA_TRIGGERS,
  ctaGroups,
  ctaOnAir,
  ctaStyleOf,
  ctaWhen,
  folderFilter,
} from "../../../../../../../../../../modules/rooms/rooms";

function previewModel(cta: RemoteCta | null): CtaPreviewModel {
  return {
    kind: cta?.kind ?? "BUTTON",
    headline: cta?.headline ?? "",
    body: cta?.body ?? "",
    buttonText: cta?.buttonText ?? "Claim your seat",
    colorBg: cta?.colorBg ?? null,
    colorText: cta?.colorText ?? null,
    colorButton: cta?.colorButton ?? null,
    colorButtonText: cta?.colorButtonText ?? null,
    style: ctaStyleOf(cta?.style),
  };
}

function Field({ label, htmlFor, children, wide = false, hint }: { label: string; htmlFor: string; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return (
    <div className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function Section({ title, children, box = false }: { title: string; children: React.ReactNode; box?: boolean }) {
  return (
    <fieldset className="space-y-3 border-t border-line pt-4" {...(box ? { "data-cta-box": "" } : {})}>
      <legend className="text-sm font-semibold">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function CtaEditor({ cta, zone, folders, defaultFolder }: { cta: RemoteCta | null; zone: string; folders: RemoteCtaFolder[]; defaultFolder: string | null }) {
  const style = ctaStyleOf(cta?.style);
  const p = cta ? `c${cta.id}` : "new";
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="space-y-4">
        <Section title="Basics">
          <Field label="Name (staff only)" htmlFor={`${p}-name`}>
            <Input id={`${p}-name`} name="name" required maxLength={120} defaultValue={cta?.name ?? ""} placeholder="Half-off button" />
          </Field>
          <Field label="Folder" htmlFor={`${p}-folder`}>
            <select id={`${p}-folder`} name="folderId" className="pc-control w-full" defaultValue={cta ? (cta.folderId ?? "") : (defaultFolder ?? "")}>
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kind" htmlFor={`${p}-kind`} wide hint={CTA_KINDS.map((k) => `${CTA_KIND_LABELS[k]}: ${CTA_KIND_HELP[k]}`).join(" ")}>
            <select id={`${p}-kind`} name="kind" className="pc-control w-full" defaultValue={cta?.kind ?? "BUTTON"}>
              {CTA_KINDS.map((k) => (
                <option key={k} value={k}>
                  {CTA_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
        </Section>

        <Section title="Words">
          <Field label="Headline (on top)" htmlFor={`${p}-headline`} wide>
            <Input id={`${p}-headline`} name="headline" maxLength={200} defaultValue={cta?.headline ?? ""} placeholder="Doors close tonight" />
          </Field>
          <Field label="Button text" htmlFor={`${p}-btn`}>
            <Input id={`${p}-btn`} name="buttonText" maxLength={60} defaultValue={cta?.buttonText ?? ""} placeholder="Claim your seat" />
          </Field>
          <Field label="Button link" htmlFor={`${p}-url`}>
            <Input id={`${p}-url`} name="buttonUrl" type="url" maxLength={2000} defaultValue={cta?.buttonUrl ?? ""} placeholder="https://…" />
          </Field>
          <Field label="Subtext (below the button)" htmlFor={`${p}-body`} wide>
            <Textarea id={`${p}-body`} name="body" rows={2} maxLength={1000} defaultValue={cta?.body ?? ""} />
          </Field>
        </Section>

        <Section title="When it shows">
          <Field label="Shows" htmlFor={`${p}-trigger`}>
            <select id={`${p}-trigger`} name="trigger" className="pc-control w-full" defaultValue={cta?.trigger ?? "MANUAL"}>
              {CTA_TRIGGERS.map((t) => (
                <option key={t} value={t}>
                  {CTA_TRIGGER_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Minutes (for the minute triggers)" htmlFor={`${p}-min`}>
            <Input id={`${p}-min`} name="triggerMinute" type="number" min={0} max={1440} defaultValue={cta?.triggerMinute ?? ""} />
          </Field>
          <Field label={`Clock time (${zone})`} htmlFor={`${p}-at`}>
            <Input id={`${p}-at`} name="triggerAt" type="datetime-local" defaultValue={isoToLocal(cta?.triggerAt, zone)} />
          </Field>
          <Field label={`Countdown ends (${zone}, optional)`} htmlFor={`${p}-cd`}>
            <Input id={`${p}-cd`} name="countdownEndsAt" type="datetime-local" defaultValue={isoToLocal(cta?.countdownEndsAt, zone)} />
          </Field>
        </Section>

        <Section title="Colors">
          <p className="text-xs text-muted sm:col-span-2">Unticked colors follow the room&apos;s Branding. Background and text are the box&apos;s colors.</p>
          {CTA_COLOR_FIELDS.map((field) => {
            const own = cta?.[field.key] ?? null;
            return (
              <div key={field.key} className="flex min-h-11 items-center gap-2 text-sm">
                <input id={`${p}-${field.key}-own`} type="checkbox" name={`${field.key}Own`} defaultChecked={Boolean(own)} className="h-4 w-4" />
                <input
                  aria-label={`${field.label} color`}
                  name={field.key}
                  type="color"
                  defaultValue={own ?? field.fallback}
                  className="h-9 w-12 shrink-0 cursor-pointer rounded border border-line bg-white"
                />
                <label htmlFor={`${p}-${field.key}-own`}>Own {field.label.toLowerCase()} color</label>
              </div>
            );
          })}
        </Section>

        <Section title="Button look">
          <Field label="Text size (px)" htmlFor={`${p}-fs`}>
            <Input id={`${p}-fs`} name="styleFontSize" type="number" min={12} max={40} defaultValue={style.button.fontSize} />
          </Field>
          <Field label="Corners (px, 0 = square)" htmlFor={`${p}-br`}>
            <Input id={`${p}-br`} name="styleButtonRadius" type="number" min={0} max={40} defaultValue={style.button.radius} />
          </Field>
          <Field label="Effect" htmlFor={`${p}-fx`}>
            <select id={`${p}-fx`} name="styleEffect" className="pc-control w-full" defaultValue={style.button.effect}>
              {CTA_EFFECTS.map((e) => (
                <option key={e} value={e}>
                  {CTA_EFFECT_LABELS[e]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Line up" htmlFor={`${p}-al`}>
            <select id={`${p}-al`} name="styleAlign" className="pc-control w-full" defaultValue={style.align}>
              {CTA_ALIGNS.map((a) => (
                <option key={a} value={a}>
                  {a === "center" ? "Centered" : "Left"}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="styleFullWidth" defaultChecked={style.button.width === "full"} className="h-4 w-4" />
            Full-width button
          </label>
        </Section>

        <Section title="Box around it" box>
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="styleBox" defaultChecked={cta ? style.box.show : true} className="h-4 w-4" />
            Put it in a box
          </label>
          <Field label="Background strength (0 = see-through, 100 = solid)" htmlFor={`${p}-op`} wide>
            <input id={`${p}-op`} name="styleOpacity" type="range" min={0} max={100} step={5} defaultValue={style.box.opacity} className="w-full" />
          </Field>
          <Field label="Border" htmlFor={`${p}-bs`}>
            <select id={`${p}-bs`} name="styleBorder" className="pc-control w-full" defaultValue={style.box.borderStyle}>
              {CTA_BORDER_STYLES.map((b) => (
                <option key={b} value={b}>
                  {CTA_BORDER_LABELS[b]}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex items-end gap-3">
            <Field label="Border color" htmlFor={`${p}-bc`}>
              <input id={`${p}-bc`} name="styleBorderColor" type="color" defaultValue={style.box.borderColor} className="h-11 w-14 cursor-pointer rounded border border-line bg-white" />
            </Field>
            <Field label="Width (px)" htmlFor={`${p}-bw`}>
              <Input id={`${p}-bw`} name="styleBorderWidth" type="number" min={0} max={8} defaultValue={style.box.borderWidth} className="w-20" />
            </Field>
          </div>
          <Field label="Box corners (px)" htmlFor={`${p}-bx`}>
            <Input id={`${p}-bx`} name="styleBoxRadius" type="number" min={0} max={32} defaultValue={style.box.radius} />
          </Field>
        </Section>

        <Section title="Under the button" box>
          <Field label="Small print (right under the button)" htmlFor={`${p}-fp`} wide>
            <Input id={`${p}-fp`} name="styleFinePrint" maxLength={300} defaultValue={style.finePrint} placeholder="60-day money-back guarantee" />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">Card and trust logos</legend>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
              {CTA_BADGES.map((b) => (
                <label key={b} className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" name="styleBadges" value={b} defaultChecked={style.badges.includes(b)} className="h-4 w-4" />
                  {CTA_BADGE_LABELS[b]}
                </label>
              ))}
            </div>
          </fieldset>
        </Section>
      </div>
      <div className="lg:sticky lg:top-4 lg:self-start">
        <CtaLivePreview initial={previewModel(cta)} />
      </div>
    </div>
  );
}

function OnAirPill({ cta }: { cta: RemoteCta }) {
  const on = ctaOnAir(cta);
  const label = on ? (cta.trigger === "MANUAL" ? "On screen" : "Armed") : cta.trigger === "MANUAL" ? "Off" : "Switched off";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${on ? "bg-[#ecfdf3] text-[#067647]" : "bg-canvas text-muted"}`}>{label}</span>;
}

export default async function RoomCtasPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; roomId: string }>;
  searchParams: Promise<{ error?: string; notice?: string; folder?: string; edit?: string }>;
}) {
  const { slug, roomId } = await params;
  const query = await searchParams;
  const access = await roomsPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  if (!access.api) return <NotConnected />;
  const { ctx, api } = access;
  let data;
  try {
    const room = await brandRoom(api, roomId, ctx.brand.id);
    const [list, zone] = await Promise.all([roomCtas(api, room), roomsZone(ctx.resolved.id)]);
    data = { room, zone, ...list };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, zone, ctas, folders } = data;
  const canWrite = access.can.write;
  const view = folderFilter(query.folder, folders);
  const viewQs = view === "all" ? "" : `folder=${view}`;
  const href = (extra: string) => `/rooms/${room.id}/ctas${[viewQs, extra].filter(Boolean).length ? `?${[viewQs, extra].filter(Boolean).join("&")}` : ""}`;
  const groups = ctaGroups(ctas, folders, view);
  const editing = query.edit === "new" ? null : ctas.find((c) => c.id === query.edit);
  const showEditor = canWrite ? query.edit === "new" || Boolean(editing) : Boolean(editing);
  const currentFolder = folders.find((f) => f.id === view) ?? null;
  const count = (id: string | null) => ctas.filter((c) => (id ? c.folderId === id : !c.folderId || !folders.some((f) => f.id === c.folderId))).length;
  const chip = (key: string, label: string, n: number) => (
    <Link
      key={key}
      href={`/rooms/${room.id}/ctas${key === "all" ? "" : `?folder=${key}`}`}
      aria-current={view === key ? "page" : undefined}
      className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${view === key ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:bg-canvas"}`}
    >
      {label} <span className={`ml-1.5 text-xs ${view === key ? "text-white/80" : "text-muted"}`}>{n}</span>
    </Link>
  );

  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Buttons, banners, pinned notes, pop-ups and highlights, filed in folders. &quot;By hand&quot; ones wait for Fire in Live controls; the others show on their own at the minute or time you set.
        </p>
        {canWrite && !showEditor ? (
          <Link href={href("edit=new")} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-white hover:opacity-90">
            New call-to-action
          </Link>
        ) : null}
      </div>

      <nav aria-label="CTA folders" className="flex flex-wrap items-center gap-2">
        {chip("all", "All", ctas.length)}
        {folders.map((f) => chip(f.id, f.name, count(f.id)))}
        {chip("none", "No folder", count(null))}
      </nav>

      {showEditor ? (
        <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold [overflow-wrap:anywhere]">{editing ? (canWrite ? `Edit "${editing.name}"` : editing.name) : "New call-to-action"}</h2>
            <Link href={href("")} className="text-sm text-accent hover:underline">
              Close
            </Link>
          </div>
          <form action={saveCtaAction} className="space-y-4">
            <input type="hidden" name="roomId" value={room.id} />
            <input type="hidden" name="view" value={view} />
            {editing ? <input type="hidden" name="ctaId" value={editing.id} /> : null}
            <fieldset disabled={!canWrite}>
              <CtaEditor cta={editing ?? null} zone={zone} folders={folders} defaultFolder={currentFolder?.id ?? null} />
            </fieldset>
            {canWrite ? <Button type="submit">{editing ? "Save" : "Add call-to-action"}</Button> : null}
          </form>
          {canWrite && editing ? (
            <form action={deleteCtaAction} className="border-t border-line pt-3">
              <input type="hidden" name="roomId" value={room.id} />
              <input type="hidden" name="ctaId" value={editing.id} />
              <input type="hidden" name="view" value={view} />
              <Button type="submit" variant="danger" size="sm">
                Delete this call-to-action
              </Button>
            </form>
          ) : null}
        </section>
      ) : null}

      {ctas.length === 0 && !showEditor ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">No calls-to-action in this room yet.</div> : null}

      {groups.map((group) => (
        <section key={group.folder?.id ?? "none"} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">
              {group.folder ? group.folder.name : "No folder"} <span className="font-normal normal-case">· {group.ctas.length}</span>
            </h3>
          </div>
          {group.ctas.length === 0 ? <p className="text-sm text-muted">Empty. Pick this folder when you add or edit a call-to-action.</p> : null}
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.ctas.map((cta) => (
              <li key={cta.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-white">
                <div className="flex items-start justify-between gap-2 p-3 pb-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted">
                      <span aria-hidden="true">{CTA_KIND_ICONS[cta.kind]}</span> {CTA_KIND_LABELS[cta.kind]}
                    </p>
                    <p className="font-semibold [overflow-wrap:anywhere]">{cta.name}</p>
                  </div>
                  <OnAirPill cta={cta} />
                </div>
                <div className="mx-3 overflow-hidden rounded-lg border border-line bg-[repeating-conic-gradient(#f2f4f7_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]">
                  <CtaPreview model={previewModel(cta)} compact />
                </div>
                <p className="px-3 pt-2 text-xs text-muted">
                  Shows {ctaWhen({ ...cta, triggerAt: cta.triggerAt ? isoToLocal(cta.triggerAt, zone).replace("T", " ") : null })}
                  {typeof cta.clicks === "number" ? ` · ${cta.clicks} ${cta.clicks === 1 ? "click" : "clicks"}` : ""}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-2 p-3">
                  <Link href={href(`edit=${cta.id}`)} className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-canvas">
                    {canWrite ? "Edit" : "View"}
                  </Link>
                  {canWrite && folders.length ? (
                    <form action={moveCtaAction} className="flex items-center gap-1">
                      <input type="hidden" name="roomId" value={room.id} />
                      <input type="hidden" name="ctaId" value={cta.id} />
                      <input type="hidden" name="view" value={view} />
                      <select name="folderId" aria-label={`Folder for ${cta.name}`} className="pc-control max-w-[9rem] text-sm" defaultValue={cta.folderId ?? ""}>
                        <option value="">No folder</option>
                        {folders.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                      </select>
                      <Button type="submit" size="sm" variant="secondary">
                        Move
                      </Button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {canWrite ? (
        <details className="rounded-xl border border-line bg-white p-4 sm:p-5">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-base font-semibold">
            Folders <span className="text-sm font-normal text-accent">Add, rename or delete</span>
          </summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-muted">Folders keep a room&apos;s offers tidy, for example one per webinar or per offer. Deleting a folder keeps its calls-to-action: they move to No folder.</p>
            <ul className="divide-y divide-line">
              {folders.map((f) => (
                <li key={f.id} className="flex flex-wrap items-end gap-2 py-3">
                  <form action={saveCtaFolderAction} className="flex flex-1 flex-wrap items-end gap-2">
                    <input type="hidden" name="roomId" value={room.id} />
                    <input type="hidden" name="folderId" value={f.id} />
                    <input type="hidden" name="view" value={view} />
                    <div className="min-w-[10rem] flex-1 space-y-1.5">
                      <Label htmlFor={`f-${f.id}-name`}>Name</Label>
                      <Input id={`f-${f.id}-name`} name="name" required maxLength={80} defaultValue={f.name} />
                    </div>
                    <div className="w-24 space-y-1.5">
                      <Label htmlFor={`f-${f.id}-order`}>Order</Label>
                      <Input id={`f-${f.id}-order`} name="sortOrder" type="number" min={0} max={9999} defaultValue={f.sortOrder} />
                    </div>
                    <Button type="submit" size="sm" variant="secondary">
                      Save
                    </Button>
                  </form>
                  <form action={deleteCtaFolderAction}>
                    <input type="hidden" name="roomId" value={room.id} />
                    <input type="hidden" name="folderId" value={f.id} />
                    <Button type="submit" size="sm" variant="danger">
                      Delete
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={saveCtaFolderAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="roomId" value={room.id} />
              <div className="min-w-[12rem] flex-1 space-y-1.5">
                <Label htmlFor="f-new-name">New folder</Label>
                <Input id="f-new-name" name="name" required maxLength={80} placeholder="Tuesday webinar offers" />
              </div>
              <Button type="submit">Add folder</Button>
            </form>
          </div>
        </details>
      ) : null}
    </div>
  );
}
