import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { HexColorInput } from "@/components/hex-color-input";
import { Denied, Flash } from "@/components/ui";
import { saveEntryAction } from "@/features/rooms/actions";
import { FormSwitches } from "@/features/rooms/form-switches";
import { roomsPage } from "@/features/rooms/guard";
import { UnsavedGuard } from "@/features/rooms/unsaved-guard";
import {
  apiErrorMessage,
  brandRoom,
  roomPublications,
} from "@/features/rooms/server";
import { ApiProblem, NotConnected } from "@/features/rooms/ui";
import {
  AFTER_KINDS,
  AFTER_LABELS,
  ENTRY_FIELD_KEYS,
  ENTRY_FIELD_LABELS,
  ENTRY_FIELD_STATES,
  ENTRY_LAYOUT_LABELS,
  ENTRY_LAYOUTS,
  GATE_HELP,
  GATE_LABELS,
  GATES,
  HERO_KINDS,
  HERO_LABELS,
  entryFieldDefault,
  entryLayoutOf,
  roomModeNow,
} from "../../../../../../../../../../modules/rooms/rooms";

function Card({
  name,
  value,
  checked,
  title,
  help,
}: {
  name: string;
  value: string;
  checked: boolean;
  title: string;
  help: string;
}) {
  return (
    <label className="flex min-h-20 cursor-pointer flex-col justify-center rounded-lg border border-line px-3 py-2 has-[:checked]:border-accent has-[:checked]:bg-[#eef2ff] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40">
      <input
        type="radio"
        name={name}
        value={value}
        defaultChecked={checked}
        className="sr-only"
      />
      <span className="text-sm font-semibold">{title}</span>
      <span className="text-xs text-muted">{help}</span>
    </label>
  );
}

function Check({
  name,
  checked,
  children,
}: {
  name: string;
  checked: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={checked}
        className="h-4 w-4 shrink-0"
      />
      <span>{children}</span>
    </label>
  );
}

function Part({
  title,
  help,
  children,
}: {
  title: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        {help ? <p className="text-xs text-muted">{help}</p> : null}
      </div>
      {children}
    </div>
  );
}

/**
 * Room → Entry: who gets in, the layout, the event page and the sign-up card. Open and Watch first
 * rooms need no sign-up, so everything but the fine print folds away (and is kept as it was).
 */
export default async function RoomEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; roomId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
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
    const pubs = await roomPublications(ctx.resolved.id, ctx.brand.id);
    data = { room, pubs };
  } catch (error) {
    return <ApiProblem message={apiErrorMessage(error)} />;
  }
  const { room, pubs } = data;
  const { mode, switchingTo } = roomModeNow(room);
  const target = switchingTo ?? mode;
  const e = room.entry ?? {};
  const layout = entryLayoutOf(room.gateStyle, e);
  const signupGates = "gate=SIGNUP|MEMBERS";
  const needsSignup = room.gate === "SIGNUP" || room.gate === "MEMBERS";
  const heroKind = e.hero?.kind ?? "offair";
  const after = e.after ?? { kind: "thanks" as const };
  const disabled = !access.can.write;
  return (
    <div className="space-y-4">
      <Flash error={query.error} notice={query.notice} />
      <UnsavedGuard />
      <form
        action={saveEntryAction}
        noValidate
        className="max-w-3xl space-y-5 rounded-xl border border-line bg-white p-4 sm:p-5"
      >
        <FormSwitches />
        <input type="hidden" name="roomId" value={room.id} />
        <fieldset disabled={disabled} className="min-w-0 space-y-5">
          <div className="space-y-3">
            <h3 className="text-base font-semibold">Who gets in</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
              {GATES.map((g) => (
                <Card
                  key={g}
                  name="gate"
                  value={g}
                  checked={room.gate === g}
                  title={GATE_LABELS[g]}
                  help={GATE_HELP[g]}
                />
              ))}
            </div>
            <p className="text-xs text-muted">
              Open and Watch first rooms skip the sign-up page. Your sign-up
              settings are kept if you switch back.
            </p>
          </div>

          <div
            data-when="gate=SIGNUP"
            hidden={room.gate !== "SIGNUP"}
            className="space-y-1.5"
          >
            <p className="text-sm font-medium">
              Free sign-up subscribes them to
            </p>
            {pubs.free.length ? (
              pubs.free.map((p) => (
                <label
                  key={p.id}
                  className="flex min-h-11 items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="signupPublicationIds"
                    value={p.id}
                    defaultChecked={room.signupPublicationIds.includes(p.id)}
                    className="h-4 w-4"
                  />
                  {p.name}
                </label>
              ))
            ) : (
              <p className="text-xs text-muted">
                No free publications in Publication Setup.
              </p>
            )}
          </div>
          <div
            data-when="gate=MEMBERS"
            hidden={room.gate !== "MEMBERS"}
            className="space-y-1.5"
          >
            <p className="text-sm font-medium">Members of</p>
            <p className="text-xs text-muted">
              None ticked = any paying member. Members sign in with their
              website account.
            </p>
            {pubs.paid.length ? (
              pubs.paid.map((p) => (
                <label
                  key={p.id}
                  className="flex min-h-11 items-center gap-2 text-sm"
                >
                  <input
                    type="checkbox"
                    name="accessPublicationIds"
                    value={p.id}
                    defaultChecked={room.accessPublicationIds.includes(p.id)}
                    className="h-4 w-4"
                  />
                  {p.name}
                </label>
              ))
            ) : (
              <p className="text-xs text-muted">
                No paid publications in Publication Setup.
              </p>
            )}
          </div>

          <div
            data-when={signupGates}
            hidden={!needsSignup}
            className="space-y-5"
          >
            <Part title="Layout">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
                {ENTRY_LAYOUTS.map((l) => (
                  <Card
                    key={l}
                    name="layout"
                    value={l}
                    checked={layout === l}
                    title={ENTRY_LAYOUT_LABELS[l][0]}
                    help={ENTRY_LAYOUT_LABELS[l][1]}
                  />
                ))}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="en-landing">
                  Landing page elsewhere (optional)
                </Label>
                <Input
                  id="en-landing"
                  name="landingUrl"
                  type="url"
                  maxLength={2000}
                  placeholder="https://… (for example a Funnels page)"
                  defaultValue={e.landingUrl ?? ""}
                />
                <p className="text-xs text-muted">
                  When set, people without access are sent there, and the page
                  settings below don&apos;t apply.
                </p>
              </div>
            </Part>

            <div data-when="layout=page" hidden={layout !== "page"}>
              <Part
                title="Event page"
                help={`The title, subtitle and host's name come from the Settings tab. Host: ${room.hostName || "not set yet"}.`}
              >
                <div className="space-y-1.5">
                  <Label htmlFor="en-eyebrow">Small line above the title</Label>
                  <Input
                    id="en-eyebrow"
                    name="eyebrow"
                    maxLength={80}
                    placeholder="Free live briefing"
                    defaultValue={e.eyebrow ?? ""}
                  />
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium">At the top of the page</p>
                  <div className="flex flex-wrap gap-x-4">
                    {HERO_KINDS.map((k) => (
                      <label
                        key={k}
                        className="flex min-h-11 items-center gap-2 text-sm"
                      >
                        <input
                          type="radio"
                          name="heroKind"
                          value={k}
                          defaultChecked={heroKind === k}
                          className="h-4 w-4"
                        />
                        {HERO_LABELS[k]}
                      </label>
                    ))}
                  </div>
                  <div
                    data-when="heroKind=image|video"
                    hidden={heroKind !== "image" && heroKind !== "video"}
                    className="space-y-1.5 rounded-lg bg-canvas p-3"
                  >
                    {e.hero?.url &&
                    (heroKind === "image" || heroKind === "video") ? (
                      <a
                        href={e.hero.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block break-all text-sm text-accent hover:underline"
                      >
                        Current {heroKind === "image" ? "picture" : "video"}
                      </a>
                    ) : null}
                    <Label htmlFor="en-hero">
                      Upload (a picture, or an MP4 video)
                    </Label>
                    <input
                      id="en-hero"
                      type="file"
                      name="heroFile"
                      accept="image/png,image/jpeg,image/webp,image/gif,video/mp4"
                      className="block w-full text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="en-learn">
                    What you&apos;ll learn (up to 5 lines)
                  </Label>
                  <Textarea
                    id="en-learn"
                    name="learn"
                    rows={4}
                    maxLength={2000}
                    defaultValue={(e.learn ?? []).join("\n")}
                  />
                </div>
                <Check name="showWhen" checked={e.showWhen ?? true}>
                  Show the date and time
                </Check>
                <Check name="showHost" checked={e.showHost ?? true}>
                  Show the host
                </Check>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="en-htitle">Host&apos;s title</Label>
                    <Input
                      id="en-htitle"
                      name="hostTitle"
                      maxLength={120}
                      placeholder="Chief strategist"
                      defaultValue={e.hostTitle ?? ""}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="en-hphoto">
                      {e.hostPhotoUrl
                        ? "Replace the host's photo"
                        : "Host's photo"}
                    </Label>
                    <input
                      id="en-hphoto"
                      type="file"
                      name="hostPhotoFile"
                      accept="image/png,image/jpeg,image/webp"
                      className="block w-full text-sm"
                    />
                    {e.hostPhotoUrl ? (
                      <div className="flex items-center gap-3">
                        <img
                          src={e.hostPhotoUrl}
                          alt=""
                          className="h-10 w-10 rounded-full object-cover"
                        />
                        <Check name="hostPhotoRemove" checked={false}>
                          Remove
                        </Check>
                      </div>
                    ) : null}
                  </div>
                </div>
                <Check name="showCount" checked={e.showCount ?? true}>
                  Show how many have signed up (once 100 have)
                </Check>
              </Part>
            </div>

            <Part title="Sign-up card">
              <div className="space-y-1.5">
                <Check name="cardColorOwn" checked={Boolean(e.cardColor)}>
                  Use its own card color (otherwise the room&apos;s Branding)
                </Check>
                <div data-when="cardColorOwn=on" hidden={!e.cardColor}>
                  <HexColorInput
                    name="cardColor"
                    defaultValue={e.cardColor ?? "#ffffff"}
                    label="Card color"
                    className="max-w-xs"
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="en-gh">Card headline</Label>
                  <Input
                    id="en-gh"
                    name="gateHeadline"
                    maxLength={120}
                    placeholder="Save your seat"
                    defaultValue={room.gateHeadline ?? ""}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="en-gb">Button</Label>
                  <Input
                    id="en-gb"
                    name="gateButton"
                    maxLength={40}
                    placeholder="Save my seat"
                    defaultValue={room.gateButton ?? ""}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="en-gt">Line under the headline</Label>
                  <Input
                    id="en-gt"
                    name="gateText"
                    maxLength={600}
                    defaultValue={room.gateText ?? ""}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  Ask for (email is always required)
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {ENTRY_FIELD_KEYS.map((key) => (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2"
                    >
                      <label htmlFor={`en-f-${key}`} className="text-sm">
                        {ENTRY_FIELD_LABELS[key]}
                      </label>
                      <select
                        id={`en-f-${key}`}
                        name={`field_${key}`}
                        className="pc-control w-36"
                        defaultValue={
                          e.fields?.[key] ?? entryFieldDefault(key, target)
                        }
                      >
                        {ENTRY_FIELD_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st === "required"
                              ? "Required"
                              : st === "optional"
                                ? "Optional"
                                : "Off"}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
              <div
                data-when="field_question=required|optional"
                hidden={
                  (e.fields?.question ??
                    entryFieldDefault("question", target)) === "off"
                }
                className="space-y-1.5"
              >
                <Label htmlFor="en-ql">Your question</Label>
                <Input
                  id="en-ql"
                  name="questionLabel"
                  maxLength={160}
                  placeholder="What do you most want to learn?"
                  defaultValue={e.questionLabel ?? ""}
                />
              </div>
              <div
                data-when="field_phone=required|optional"
                hidden={
                  (e.fields?.phone ?? entryFieldDefault("phone", target)) ===
                  "off"
                }
                className="space-y-1.5"
              >
                <Label htmlFor="en-sms">Text-message consent wording</Label>
                <Textarea
                  id="en-sms"
                  name="smsConsent"
                  rows={2}
                  maxLength={400}
                  defaultValue={e.smsConsent ?? ""}
                />
              </div>
              <Check name="memberTab" checked={e.memberTab ?? true}>
                Show an &quot;Already a member? Sign in&quot; tab
              </Check>
            </Part>

            <Part title="After they sign up">
              <div className="flex flex-wrap gap-x-4">
                {AFTER_KINDS.map((k) => (
                  <label
                    key={k}
                    className="flex min-h-11 items-center gap-2 text-sm"
                  >
                    <input
                      type="radio"
                      name="afterKind"
                      value={k}
                      defaultChecked={after.kind === k}
                      className="h-4 w-4"
                    />
                    {AFTER_LABELS[k]}
                  </label>
                ))}
              </div>
              <div
                data-when="afterKind=url"
                hidden={after.kind !== "url"}
                className="space-y-1.5"
              >
                <Label htmlFor="en-aurl">Page link</Label>
                <Input
                  id="en-aurl"
                  name="afterUrl"
                  type="url"
                  maxLength={2000}
                  placeholder="https://…"
                  defaultValue={after.url ?? ""}
                />
              </div>
              <div
                data-when="afterKind=thanks"
                hidden={after.kind !== "thanks"}
                className="space-y-1.5"
              >
                <Label htmlFor="en-ah">Thank-you headline</Label>
                <Input
                  id="en-ah"
                  name="afterHeadline"
                  maxLength={120}
                  placeholder="You're in!"
                  defaultValue={after.headline ?? ""}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <label htmlFor="en-straight">
                  Send them straight into the room when it starts within
                </label>
                <Input
                  id="en-straight"
                  name="straightInMinutes"
                  type="number"
                  min={0}
                  max={240}
                  defaultValue={after.straightInMinutes ?? 15}
                  className="w-20"
                />
                <span>minutes</span>
              </div>
              <Check
                name="calendarButtons"
                checked={after.calendarButtons ?? true}
              >
                Show &quot;Add to calendar&quot; buttons
              </Check>
            </Part>
          </div>

          <Part
            title="Fine print"
            help="Small print under the sign-up card. In a Watch first room it shows in the chat's join box."
          >
            <Textarea
              id="en-fine"
              name="finePrint"
              rows={2}
              maxLength={300}
              aria-label="Fine print"
              defaultValue={e.finePrint ?? ""}
            />
          </Part>
        </fieldset>
        {disabled ? (
          <p className="text-sm text-muted">
            You can look but not change this room.
          </p>
        ) : (
          <Button type="submit">Save entry</Button>
        )}
      </form>
    </div>
  );
}
