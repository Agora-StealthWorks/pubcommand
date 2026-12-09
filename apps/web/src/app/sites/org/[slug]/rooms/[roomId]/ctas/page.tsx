import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Denied, Flash } from "@/components/ui";
import { copyCtaAction, deleteCtaAction, deleteCtaFolderAction, moveCtaAction, saveCtaAction, saveCtaFolderAction } from "@/features/rooms/actions";
import type { RemoteCta, RemoteCtaFolder } from "@/features/rooms/client";
import { ctaModel } from "@/features/rooms/cta-model";
import { ColorField, CtaLivePreview, CtaView, KindColor, SubmitOnChange } from "@/features/rooms/cta-preview";
import { roomsPage } from "@/features/rooms/guard";
import { apiErrorMessage, brandRoom, isoToLocal, roomCtas, roomsZone } from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import { zoneOffsetMinutes } from "../../../../../../../../../../modules/miniblog/time";
import {
  CTA_BADGE_LABELS,
  CTA_BADGES,
  CTA_BORDER_LABELS,
  CTA_BORDER_STYLES,
  CTA_COUNTDOWN_POSITIONS,
  CTA_EFFECT_LABELS,
  CTA_EFFECTS,
  CTA_IMAGE_POSITION_LABELS,
  CTA_IMAGE_POSITIONS,
  CTA_KIND_COLORS,
  CTA_KIND_FIELDS,
  CTA_KIND_HELP,
  CTA_KIND_LABELS,
  CTA_KIND_WORDS,
  CTA_KINDS,
  CTA_TRIGGER_LABELS,
  CTA_TRIGGERS,
  ctaGroups,
  ctaLookOf,
  ctaOnAir,
  ctaWhen,
  folderFilter,
  type CtaKind,
} from "../../../../../../../../../../modules/rooms/rooms";

/** Kinds that have each part of the editor (matches CTA_KIND_FIELDS). */
const kindsWith = (field: keyof (typeof CTA_KIND_FIELDS)[CtaKind]) => CTA_KINDS.filter((k) => CTA_KIND_FIELDS[k][field]);

/** A part of the editor shown only for some kinds. Hidden parts are disabled so their fields don't send. */
function For({ kinds, kind, children, className = "" }: { kinds: readonly CtaKind[]; kind: CtaKind; children: ReactNode; className?: string }) {
  const on = kinds.includes(kind);
  return (
    <fieldset data-kinds={kinds.join(" ")} hidden={!on} disabled={!on} className={`min-w-0 ${className}`}>
      {children}
    </fieldset>
  );
}

function Sec({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function Check({ name, label, defaultChecked, value }: { name: string; label: string; defaultChecked: boolean; value?: string }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="h-4 w-4 shrink-0" />
      {label}
    </label>
  );
}


function CtaEditor({ cta, zone, folders, defaultFolder }: { cta: RemoteCta | null; zone: string; folders: RemoteCtaFolder[]; defaultFolder: string | null }) {
  const kind: CtaKind = cta?.kind ?? "BUTTON";
  const look = ctaLookOf(kind, cta?.style, cta?.countdownEndsAt ?? null);
  const colors = { ...CTA_KIND_COLORS[kind], ...Object.fromEntries(Object.entries({ colorBg: cta?.colorBg, colorText: cta?.colorText, colorButton: cta?.colorButton, colorButtonText: cta?.colorButtonText }).filter(([, v]) => v)) };
  const words = CTA_KIND_WORDS[kind];
  const p = cta ? `c${cta.id}` : "new";
  const rich = kindsWith("image");
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Kind</legend>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
            {CTA_KINDS.map((k) => (
              <label key={k} className="flex min-h-16 cursor-pointer flex-col justify-center rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-[#eef2ff] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40">
                <input type="radio" name="kind" value={k} defaultChecked={k === kind} className="sr-only" />
                <span className="text-sm font-semibold">{CTA_KIND_LABELS[k]}</span>
                <span className="text-xs text-muted">{CTA_KIND_HELP[k]}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <Sec title="Basics">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-name`}>Name (staff only)</Label>
              <Input id={`${p}-name`} name="name" required maxLength={120} defaultValue={cta?.name ?? ""} placeholder="Founding member button" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-folder`}>Folder</Label>
              <select id={`${p}-folder`} name="folderId" className="pc-control w-full" defaultValue={cta ? (cta.folderId ?? "") : (defaultFolder ?? "")}>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
                <option value="">No folder</option>
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${p}-trigger`}>Shows</Label>
              <select id={`${p}-trigger`} name="trigger" className="pc-control w-full" defaultValue={cta?.trigger ?? "MANUAL"}>
                {CTA_TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {t === "MANUAL" ? "By hand (Fire in Live controls)" : CTA_TRIGGER_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5" data-triggers="AT_MINUTE WATCHED_MINUTES" hidden={!["AT_MINUTE", "WATCHED_MINUTES"].includes(cta?.trigger ?? "MANUAL")}>
              <Label htmlFor={`${p}-min`}>Minutes</Label>
              <Input id={`${p}-min`} name="triggerMinute" type="number" min={0} max={1440} defaultValue={cta?.triggerMinute ?? ""} />
            </div>
            <div className="space-y-1.5" data-triggers="AT_TIME" hidden={cta?.trigger !== "AT_TIME"}>
              <Label htmlFor={`${p}-at`}>Clock time ({zone})</Label>
              <Input id={`${p}-at`} name="triggerAt" type="datetime-local" defaultValue={isoToLocal(cta?.triggerAt, zone)} />
            </div>
          </div>
          <For kinds={kindsWith("closable")} kind={kind}>
            <Check name="closable" label="Viewers can close it (it comes back if you fire it again)" defaultChecked={look.closable} />
          </For>
        </Sec>

        <Sec title="Words">
          <div className="space-y-1.5">
            <Label htmlFor={`${p}-headline`}>
              <span data-word="headline">{words.headline}</span>
            </Label>
            <Input id={`${p}-headline`} name="headline" maxLength={200} defaultValue={cta?.headline ?? ""} />
          </div>
          <For kinds={kindsWith("body")} kind={kind} className="space-y-1.5">
            <Label htmlFor={`${p}-body`}>
              <span data-word="body">{words.body}</span>
            </Label>
            <Textarea id={`${p}-body`} name="body" rows={2} maxLength={1000} defaultValue={cta?.body ?? ""} />
          </For>
          <For kinds={kindsWith("button")} kind={kind} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-btn`}>
                <span data-word="button">{words.button}</span>
              </Label>
              <Input id={`${p}-btn`} name="buttonText" maxLength={60} defaultValue={cta?.buttonText ?? ""} placeholder="Claim my spot" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-url`}>
                <span data-word="link">{words.link}</span>
              </Label>
              <Input id={`${p}-url`} name="buttonUrl" type="url" maxLength={2000} defaultValue={cta?.buttonUrl ?? ""} placeholder="https://…" />
            </div>
          </For>
          <For kinds={kindsWith("afterText")} kind={kind} className="space-y-1.5">
            <Label htmlFor={`${p}-after`}>Text after the link (optional)</Label>
            <Input id={`${p}-after`} name="styleAfterText" maxLength={300} defaultValue={look.afterText} />
          </For>
          <For kinds={kindsWith("finePrint")} kind={kind} className="space-y-1.5">
            <Label htmlFor={`${p}-fine`}>Fine print under the button (optional)</Label>
            <Input id={`${p}-fine`} name="styleFinePrint" maxLength={300} defaultValue={look.finePrint} placeholder="30-day money-back guarantee" />
          </For>
          <For kinds={kindsWith("center")} kind={kind}>
            <Check name="styleCenter" label="Center the words" defaultChecked={look.align === "center"} />
          </For>
        </Sec>

        <For kinds={kindsWith("countdown")} kind={kind}>
          <Sec title="Countdown">
            <Check name="countdownOn" label="Show a countdown timer" defaultChecked={look.countdown.on} />
            <div data-countdown="" hidden={!look.countdown.on} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`${p}-cdl`}>Words before the timer</Label>
                  <Input id={`${p}-cdl`} name="countdownLabel" maxLength={60} defaultValue={look.countdown.label} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`${p}-cd`}>Ends at ({zone})</Label>
                  <Input id={`${p}-cd`} name="countdownEndsAt" type="datetime-local" defaultValue={isoToLocal(cta?.countdownEndsAt, zone)} />
                </div>
              </div>
              {(["BUTTON POPUP", "BANNER"] as const).map((group) => {
                const kinds = group.split(" ") as CtaKind[];
                const options = CTA_COUNTDOWN_POSITIONS[kinds[0] as "BUTTON" | "BANNER"];
                return (
                  <For key={group} kinds={kinds} kind={kind} className="space-y-1.5">
                    <Label htmlFor={`${p}-cdp-${kinds[0]}`}>Where the timer goes</Label>
                    <select id={`${p}-cdp-${kinds[0]}`} name="countdownPosition" className="pc-control w-full" defaultValue={kinds.includes(kind) ? look.countdown.position : options[0][0]}>
                      {options.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </For>
                );
              })}
              <Check name="countdownHide" label="Take it down when the timer runs out" defaultChecked={look.countdown.hideWhenDone} />
            </div>
          </Sec>
        </For>

        <For kinds={rich} kind={kind}>
          <Sec title="Image">
            {look.image ? (
              <div className="flex flex-wrap items-center gap-3">
                <img src={look.image.url} alt="" className="h-16 w-auto rounded border border-line" />
                <Check name="imageRemove" label="Remove" defaultChecked={false} />
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${p}-img`}>{look.image ? "Replace image" : "Upload image"}</Label>
                <input id={`${p}-img`} type="file" name="imageFile" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" className="block w-full text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${p}-imgpos`}>Where</Label>
                <select id={`${p}-imgpos`} name="imagePosition" className="pc-control w-full" defaultValue={look.image?.position ?? "top"}>
                  {CTA_IMAGE_POSITIONS.map((pos) => (
                    <option key={pos} value={pos}>
                      {CTA_IMAGE_POSITION_LABELS[pos]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Sec>
        </For>

        <Sec title={<span data-word="colors">{words.colors}</span>}>
          <For kinds={kindsWith("boxToggle")} kind={kind}>
            <Check name="styleBox" label="Put it in a box" defaultChecked={look.box.show} />
          </For>
          <div className="grid gap-x-4 sm:grid-cols-2">
            <KindColor name="colorBg" label="Background" value={colors.colorBg} isNew={!cta} />
            <KindColor name="colorText" label="Text color" value={colors.colorText} isNew={!cta} />
          </div>
          <For kinds={kindsWith("opacity")} kind={kind} className="space-y-1.5">
            <Label htmlFor={`${p}-op`}>Background transparency (0 = see-through, 100 = solid)</Label>
            <input id={`${p}-op`} name="styleOpacity" type="range" min={0} max={100} step={5} defaultValue={look.box.opacity} className="w-full" />
          </For>
          <For kinds={kindsWith("border")} kind={kind} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-bs`}>Border style</Label>
              <select id={`${p}-bs`} name="styleBorder" className="pc-control w-full" defaultValue={look.box.borderStyle}>
                {CTA_BORDER_STYLES.map((b) => (
                  <option key={b} value={b}>
                    {CTA_BORDER_LABELS[b]}
                  </option>
                ))}
              </select>
            </div>
            <ColorField name="styleBorderColor" label="Border color" value={look.box.borderColor} />
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-bw`}>Border width</Label>
              <input id={`${p}-bw`} name="styleBorderWidth" type="range" min={0} max={8} defaultValue={look.box.borderWidth} className="w-full" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${p}-bx`}>Corner rounding</Label>
              <input id={`${p}-bx`} name="styleBoxRadius" type="range" min={0} max={32} defaultValue={look.box.radius} className="w-full" />
            </div>
          </For>
        </Sec>

        <For kinds={kindsWith("button")} kind={kind}>
          <Sec title={<span data-word="buttonTitle">{words.buttonTitle}</span>}>
            <div className="grid gap-x-4 sm:grid-cols-2">
              <KindColor name="colorButton" label={words.buttonColor} word="buttonColor" value={colors.colorButton} isNew={!cta} />
              <For kinds={kindsWith("buttonTextColor")} kind={kind}>
                <KindColor name="colorButtonText" label="Button text color" value={colors.colorButtonText} isNew={!cta} />
              </For>
            </div>
            <For kinds={kindsWith("buttonLook")} kind={kind} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={`${p}-fs`}>Font size (12–40 px)</Label>
                <input id={`${p}-fs`} name="styleFontSize" type="range" min={12} max={40} defaultValue={look.button.fontSize} className="w-full" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${p}-br`}>Corner rounding</Label>
                <input id={`${p}-br`} name="styleButtonRadius" type="range" min={0} max={40} defaultValue={look.button.radius} className="w-full" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${p}-fx`}>Effect</Label>
                <select id={`${p}-fx`} name="styleEffect" className="pc-control w-full" defaultValue={look.button.effect}>
                  {CTA_EFFECTS.map((e) => (
                    <option key={e} value={e}>
                      {CTA_EFFECT_LABELS[e]}
                    </option>
                  ))}
                </select>
              </div>
              <For kinds={kindsWith("fullWidth")} kind={kind} className="flex items-end">
                <Check name="styleFullWidth" label="Full width" defaultChecked={look.button.fullWidth} />
              </For>
            </For>
          </Sec>
        </For>

        <For kinds={kindsWith("badges")} kind={kind}>
          <Sec title="Card and trust icons">
            <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
              {CTA_BADGES.map((b) => (
                <Check key={b} name="styleBadges" value={b} label={CTA_BADGE_LABELS[b]} defaultChecked={look.badges.includes(b)} />
              ))}
            </div>
          </Sec>
        </For>
      </div>
      <div className="order-first xl:order-none xl:sticky xl:top-4 xl:self-start">
        <div className="rounded-xl border border-line bg-white p-4">
          <CtaLivePreview
            initial={ctaModel({ kind, headline: cta?.headline ?? "", body: cta?.body ?? "", buttonText: cta?.buttonText ?? "", ...colors, countdownEndsAt: cta?.countdownEndsAt ?? null, style: cta?.style })}
            storedImage={look.image?.url ?? null}
            isNew={!cta}
            zoneOffsetMs={zoneOffsetMinutes(new Date(), zone) * 60_000}
          />
        </div>
      </div>
    </div>
  );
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
  const viewQs = view === "all" ? "" : `?folder=${view}`;
  const currentFolder = folders.find((f) => f.id === view) ?? null;
  const editing = query.edit && query.edit !== "new" ? ctas.find((c) => c.id === query.edit) : undefined;
  const folderName = (id: string | null | undefined) => folders.find((f) => f.id === id)?.name ?? "No folder";

  // The editor: its own view, like the mockup (Cancel goes back to the cards).
  if ((query.edit === "new" && canWrite) || editing) {
    return (
      <div className="space-y-4">
        <Flash error={query.error} notice={query.notice} />
        <Link href={`/rooms/${room.id}/ctas${viewQs}`} className="text-sm text-accent hover:underline">
          ← Calls-to-action
        </Link>
        <form action={saveCtaAction} className="space-y-4">
          <input type="hidden" name="roomId" value={room.id} />
          <input type="hidden" name="view" value={view} />
          {editing ? <input type="hidden" name="ctaId" value={editing.id} /> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{editing ? `Edit: ${editing.name}` : "New call-to-action"}</h2>
            {canWrite ? (
              <div className="flex gap-2">
                <Link href={`/rooms/${room.id}/ctas${viewQs}`} className="inline-flex min-h-11 items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink hover:bg-canvas">
                  Cancel
                </Link>
                <Button type="submit">Save</Button>
              </div>
            ) : null}
          </div>
          <fieldset disabled={!canWrite} className="min-w-0">
            <CtaEditor cta={editing ?? null} zone={zone} folders={folders} defaultFolder={currentFolder?.id ?? null} />
          </fieldset>
          {canWrite ? (
            <div className="flex justify-end">
              <Button type="submit">Save</Button>
            </div>
          ) : null}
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
      </div>
    );
  }

  const shown = ctaGroups(ctas, folders, view).flatMap((g) => g.ctas);
  const count = (id: string) =>
    id === "all" ? ctas.length : ctas.filter((c) => (id === "none" ? !c.folderId || !folders.some((f) => f.id === c.folderId) : c.folderId === id)).length;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">Every call-to-action is a card, filed in folders. &quot;By hand&quot; ones wait for Fire in Live controls; the others show on their own.</p>
        {canWrite ? (
          <div className="flex flex-wrap gap-2">
            <details className="relative">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-line bg-white px-4 text-sm font-semibold text-ink hover:bg-canvas">New folder</summary>
              <form action={saveCtaFolderAction} className="absolute left-0 z-10 mt-2 w-[min(18rem,calc(100vw-2rem))] sm:left-auto sm:right-0 space-y-2 rounded-xl border border-line bg-white p-3 shadow-lg">
                <input type="hidden" name="roomId" value={room.id} />
                <Label htmlFor="f-new-name">Folder name</Label>
                <Input id="f-new-name" name="name" required maxLength={80} placeholder="Main offer" />
                <Button type="submit" size="sm">
                  Add folder
                </Button>
              </form>
            </details>
            <Link href={`/rooms/${room.id}/ctas?${view === "all" ? "" : `folder=${view}&`}edit=new`} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:opacity-90">
              New call-to-action
            </Link>
          </div>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="CTA folders" className="flex gap-1 overflow-x-auto lg:flex-col">
          {[{ id: "all", name: "All" }, ...folders, { id: "none", name: "No folder" }].map((f) => (
            <Link
              key={f.id}
              href={`/rooms/${room.id}/ctas${f.id === "all" ? "" : `?folder=${f.id}`}`}
              aria-current={view === f.id ? "page" : undefined}
              className={`flex min-h-10 shrink-0 items-center justify-between gap-3 rounded-lg px-3 text-sm ${view === f.id ? "bg-canvas font-semibold text-ink" : "text-ink hover:bg-canvas"}`}
            >
              <span className="[overflow-wrap:anywhere]">{f.name}</span>
              <span className="text-xs text-muted">{count(f.id)}</span>
            </Link>
          ))}
        </nav>

        <div className="min-w-0 space-y-3">
          {currentFolder && canWrite ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3">
              <h2 className="mr-auto text-base font-semibold [overflow-wrap:anywhere]">{currentFolder.name}</h2>
              <details className="relative">
                <summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-lg border border-line bg-white px-3 text-sm font-semibold text-ink hover:bg-canvas">Rename</summary>
                <form action={saveCtaFolderAction} className="absolute right-0 z-10 mt-2 w-[min(18rem,calc(100vw-2rem))] space-y-2 rounded-xl border border-line bg-white p-3 shadow-lg">
                  <input type="hidden" name="roomId" value={room.id} />
                  <input type="hidden" name="folderId" value={currentFolder.id} />
                  <input type="hidden" name="view" value={view} />
                  <Label htmlFor="f-rename">Folder name</Label>
                  <Input id="f-rename" name="name" required maxLength={80} defaultValue={currentFolder.name} />
                  <Button type="submit" size="sm">
                    Save name
                  </Button>
                </form>
              </details>
              <form action={deleteCtaFolderAction}>
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="folderId" value={currentFolder.id} />
                <Button type="submit" size="sm" variant="danger">
                  Delete folder
                </Button>
              </form>
              <p className="w-full text-xs text-muted">Deleting keeps the CTAs; they move to &quot;No folder&quot;.</p>
            </div>
          ) : null}

          {shown.length === 0 ? <div className="rounded-xl border border-line bg-white p-5 text-sm text-muted">No calls-to-action in this folder yet.</div> : null}
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
            {shown.map((cta) => (
              <li key={cta.id} className="flex flex-col overflow-hidden rounded-xl border border-line bg-white">
                <div className="flex h-36 items-center justify-center overflow-hidden bg-[#10213a] p-3">
                  <div className="w-full [zoom:0.62]">
                    <CtaView model={ctaModel(cta)} />
                  </div>
                </div>
                <div className="space-y-0.5 p-3">
                  <p className="text-xs font-semibold text-accent">{CTA_KIND_LABELS[cta.kind]}</p>
                  <p className="font-semibold [overflow-wrap:anywhere]">{cta.name}</p>
                  <p className="text-xs text-muted">
                    {ctaWhen({ ...cta, triggerAt: cta.triggerAt ? isoToLocal(cta.triggerAt, zone).replace("T", " ") : null }).replace(/^by hand$/, "By hand")}
                    {typeof cta.clicks === "number" ? ` · ${cta.clicks} ${cta.clicks === 1 ? "click" : "clicks"}` : ""} · {folderName(cta.folderId)}
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line p-3">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${ctaOnAir(cta) ? "bg-[#ecfdf3] text-[#067647]" : "bg-canvas text-muted"}`}>
                    {ctaOnAir(cta) ? (cta.trigger === "MANUAL" ? "Showing" : "Armed") : "Off"}
                  </span>
                  <span className="flex-1" />
                  {canWrite && folders.length ? (
                    <form action={moveCtaAction} className="flex items-center gap-1">
                      <input type="hidden" name="roomId" value={room.id} />
                      <input type="hidden" name="ctaId" value={cta.id} />
                      <input type="hidden" name="view" value={view} />
                      <SubmitOnChange name="folderId" label={`Move ${cta.name} to folder`} className="pc-control max-w-[8.5rem] text-sm">
                        <option value="__">Move to…</option>
                        {folders
                          .filter((f) => f.id !== cta.folderId)
                          .map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        {cta.folderId ? <option value="">No folder</option> : null}
                      </SubmitOnChange>
                    </form>
                  ) : null}
                  {canWrite ? (
                    <form action={copyCtaAction}>
                      <input type="hidden" name="roomId" value={room.id} />
                      <input type="hidden" name="ctaId" value={cta.id} />
                      <input type="hidden" name="view" value={view} />
                      <Button type="submit" size="sm" variant="secondary">
                        Copy
                      </Button>
                    </form>
                  ) : null}
                  <Link
                    href={`/rooms/${room.id}/ctas?${view === "all" ? "" : `folder=${view}&`}edit=${cta.id}`}
                    className="inline-flex min-h-9 items-center rounded-lg border border-line px-3 text-sm font-semibold text-ink hover:bg-canvas"
                  >
                    {canWrite ? "Edit" : "View"}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
