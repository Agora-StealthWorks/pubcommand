"use client";

import {
  bodyParagraphs,
  cleanRichBody,
  isRichBody,
  plainBodyToRich,
  renderSystemEmail,
  SYSTEM_EMAIL_FROM_NAME,
  SYSTEM_EMAIL_LIMITS,
  SYSTEM_EMAIL_LOGO_WIDTH,
  type SystemEmailAlign,
  type SystemEmailLayout,
  systemEmailCopyProblem,
  type SystemEmailCopy,
  type SystemEmailDefinition,
  type SystemEmailKey,
} from "@pubcommand/core";
import { Button } from "@pubcommand/ui";
import { useMemo, useState } from "react";
import { RichTextEditor } from "@/components/rich-text-editor";

type FormAction = (formData: FormData) => void | Promise<void>;

/** The body as editor HTML: older plain-text bodies (and the defaults) become one paragraph per blank-line block. */
function editorBody(body: string): string {
  return isRichBody(body) ? cleanRichBody(body) : plainBodyToRich(bodyParagraphs(body));
}

const fromNameProblem = (value: string) =>
  value.trim().length > SYSTEM_EMAIL_FROM_NAME.max || /["\\<>@]/.test(value) ? `From name must be ${SYSTEM_EMAIL_FROM_NAME.max} characters or fewer, without quotes, @, < or >.` : null;

/**
 * Admin → Emails: one system email's copy on the left, a live preview on the right.
 * The preview renders with the same function as real sends (renderSystemEmail), with sample
 * values for the placeholders, so what you see is what goes out.
 */
export function SystemEmailEditor({
  emailKey,
  definition,
  saved,
  edited,
  origin,
  canEdit,
  savedLogoWidth = SYSTEM_EMAIL_LOGO_WIDTH.default,
  savedFromName = SYSTEM_EMAIL_FROM_NAME.default,
  savedAlign = "left",
  actions,
}: {
  emailKey: SystemEmailKey;
  definition: SystemEmailDefinition;
  /** The copy that goes out today (defaults merged with saved edits). */
  saved: SystemEmailCopy;
  /** True when staff have saved edits for this email. */
  edited: boolean;
  origin: string;
  canEdit: boolean;
  /** Masthead logo width shared by every system email (Layout). */
  savedLogoWidth?: number;
  /** From name shared by every system email (Layout). */
  savedFromName?: string;
  /** Content alignment shared by every system email (Layout). */
  savedAlign?: SystemEmailAlign;
  actions: { save: FormAction; reset: FormAction; test: FormAction; saveLayout?: FormAction };
}) {
  const start = useMemo(() => ({ ...saved, body: editorBody(saved.body) }), [saved]);
  const [copy, setCopy] = useState<SystemEmailCopy>(start);
  const [logoWidth, setLogoWidth] = useState(savedLogoWidth);
  const [fromName, setFromName] = useState(savedFromName);
  const [align, setAlign] = useState<SystemEmailAlign>(savedAlign);
  const layoutDirty = logoWidth !== savedLogoWidth || fromName.trim() !== savedFromName || align !== savedAlign;
  const layoutProblem =
    logoWidth < SYSTEM_EMAIL_LOGO_WIDTH.min || logoWidth > SYSTEM_EMAIL_LOGO_WIDTH.max
      ? `Logo width must be ${SYSTEM_EMAIL_LOGO_WIDTH.min} to ${SYSTEM_EMAIL_LOGO_WIDTH.max} pixels.`
      : fromNameProblem(fromName);
  const [width, setWidth] = useState<"desktop" | "phone">("desktop");
  // The editor rewrites HTML its own way (spacing in styles, attributes), so compare the cleaned form.
  const dirty = (Object.keys(copy) as (keyof SystemEmailCopy)[]).some((field) =>
    field === "body" ? cleanRichBody(copy.body) !== cleanRichBody(start.body) : copy[field] !== start[field],
  );
  const problem = systemEmailCopyProblem(emailKey, copy);
  const layout = useMemo<SystemEmailLayout>(() => ({ logoWidth, fromName: fromName.trim() || SYSTEM_EMAIL_FROM_NAME.default, align }), [logoWidth, fromName, align]);
  const preview = useMemo(
    () => renderSystemEmail(emailKey, { link: `${origin}/login`, origin, values: definition.sample, overrides: { [emailKey]: copy, layout } }),
    [emailKey, origin, definition.sample, copy, layout],
  );
  const set = (field: keyof SystemEmailCopy) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setCopy((current) => ({ ...current, [field]: event.target.value }));
  const placeholders = Object.entries(definition.placeholders);
  const inputClass = "mt-1 block w-full min-h-11 rounded-md border border-line bg-white px-3 text-base text-ink sm:text-sm";

  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <section className="min-w-0 rounded-lg border border-line bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{definition.name}</h2>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${edited ? "bg-[#f4f3ff] text-[#5925dc]" : "bg-canvas text-muted"}`}>
            {edited ? "Edited copy" : "Default copy"}
          </span>
          {dirty ? <span className="rounded-full bg-[#fffaeb] px-2 py-0.5 text-xs font-medium text-[#b54708]">Unsaved changes</span> : null}
        </div>
        <p className="mt-1 text-sm text-muted">Sent when: {definition.when}</p>

        <form action={actions.save} className="mt-4 space-y-4">
          <input type="hidden" name="key" value={emailKey} />
          <fieldset disabled={!canEdit} className="space-y-4">
            <label className="block text-sm font-medium">
              Subject
              <input name="subject" value={copy.subject} onChange={set("subject")} maxLength={SYSTEM_EMAIL_LIMITS.subject} className={inputClass} />
            </label>
            <label className="block text-sm font-medium">
              Heading
              <input name="heading" value={copy.heading} onChange={set("heading")} maxLength={SYSTEM_EMAIL_LIMITS.heading} className={inputClass} />
            </label>
            <div className="text-sm font-medium">
              <label htmlFor="system-email-body">Body</label>
              <span className="block text-xs font-normal text-muted">Use Insert tag to add a placeholder (placeholders work in text, not in link addresses).</span>
              <div className="mt-1">
                <RichTextEditor
                  id="system-email-body"
                  name="body"
                  value={copy.body}
                  onChange={(html) => setCopy((current) => ({ ...current, body: html }))}
                  features={{ images: false, embeds: false, colors: false, headings: false, quotes: false, dividers: false, source: false }}
                  mergeTags={placeholders.map(([tag, description]) => ({ tag, description }))}
                  minHeight={200}
                  disabled={!canEdit}
                  ariaLabel="Email body"
                />
              </div>
            </div>
            <label className="block text-sm font-medium">
              Button label
              <input name="buttonLabel" value={copy.buttonLabel} onChange={set("buttonLabel")} maxLength={SYSTEM_EMAIL_LIMITS.buttonLabel} className={inputClass} />
            </label>
            <label className="block text-sm font-medium">
              Footnote <span className="font-normal text-muted">(optional, small grey text)</span>
              <input name="footnote" value={copy.footnote} onChange={set("footnote")} maxLength={SYSTEM_EMAIL_LIMITS.footnote} className={inputClass} />
            </label>
          </fieldset>

          <div className="rounded-md bg-canvas px-3 py-2 text-xs text-muted">
            {placeholders.length ? (
              <>
                Placeholders (also work in the subject and heading):{" "}
                {placeholders.map(([name, description], index) => (
                  <span key={name}>
                    {index ? ", " : ""}
                    <code className="font-semibold text-ink">{`{${name}}`}</code> {description.toLowerCase()} (preview: {definition.sample[name]})
                  </span>
                ))}
                .
              </>
            ) : (
              "This email has no placeholders."
            )}{" "}
            The button always carries the person&apos;s own secure link, which you can&apos;t edit.
          </div>

          {problem ? <p className="rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{problem}</p> : null}

          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={Boolean(problem) || !dirty} className="w-full sm:w-auto">
                Save
              </Button>
              <Button type="submit" formAction={actions.test} variant="secondary" disabled={Boolean(problem)} className="w-full sm:w-auto">
                Send a test to me
              </Button>
              {dirty ? (
                <button type="button" onClick={() => setCopy(start)} className="min-h-11 w-full rounded-md px-3 text-sm font-medium text-muted hover:text-ink sm:w-auto">
                  Discard changes
                </button>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted">Only super admins can edit these emails.</p>
          )}
        </form>

        {canEdit && edited ? (
          <form action={actions.reset} className="mt-3 border-t border-line pt-3">
            <input type="hidden" name="key" value={emailKey} />
            <button type="submit" className="min-h-11 text-sm font-medium text-[#b42318] hover:underline">
              Reset to the default copy
            </button>
          </form>
        ) : null}

        <form action={actions.saveLayout} className="mt-4 border-t border-line pt-4">
          <input type="hidden" name="key" value={emailKey} />
          <details open={layoutDirty || Boolean(layoutProblem) || undefined}>
          <summary className="min-h-11 cursor-pointer text-sm font-semibold leading-[44px]">Layout (every system email)</summary>
          <fieldset disabled={!canEdit || !actions.saveLayout} className="mt-2 space-y-4">
            <label className="block text-sm font-medium">
              From name
              <span className="block text-xs font-normal text-muted">The name people see in their inbox. The address stays the same. Blank means {SYSTEM_EMAIL_FROM_NAME.default}.</span>
              <input
                name="fromName"
                value={fromName}
                onChange={(event) => setFromName(event.target.value)}
                maxLength={SYSTEM_EMAIL_FROM_NAME.max}
                placeholder={SYSTEM_EMAIL_FROM_NAME.default}
                className={inputClass}
              />
            </label>
            <div className="text-sm font-medium">
              <span id="email-align-label">Content alignment</span>
              <span className="block text-xs font-normal text-muted">Where the heading, text, button and footnote sit.</span>
              <div className="mt-1 inline-flex rounded-md border border-line p-0.5" role="radiogroup" aria-labelledby="email-align-label">
                {(["left", "center"] as const).map((option) => (
                  <label key={option} className={`flex min-h-11 cursor-pointer items-center rounded px-3 text-sm font-medium ${align === option ? "bg-ink text-white" : "text-muted hover:text-ink"}`}>
                    <input type="radio" name="align" value={option} checked={align === option} onChange={() => setAlign(option)} className="sr-only" />
                    {option === "left" ? "Left" : "Centred"}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="logo-width" className="block text-sm font-medium">
                Logo width in the masthead
              </label>
              <div className="mt-1 flex items-center gap-3">
                <input
                  id="logo-width"
                  type="range"
                  min={SYSTEM_EMAIL_LOGO_WIDTH.min}
                  max={SYSTEM_EMAIL_LOGO_WIDTH.max}
                  step={10}
                  value={logoWidth}
                  onChange={(event) => setLogoWidth(Number(event.target.value))}
                  className="h-11 min-w-0 flex-1"
                />
                <input
                  type="number"
                  name="logoWidth"
                  aria-label="Logo width in pixels"
                  min={SYSTEM_EMAIL_LOGO_WIDTH.min}
                  max={SYSTEM_EMAIL_LOGO_WIDTH.max}
                  value={logoWidth}
                  onChange={(event) => setLogoWidth(Number(event.target.value))}
                  className="min-h-11 w-20 rounded-md border border-line bg-white px-2 text-base sm:text-sm"
                />
                <span className="text-sm text-muted">px</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {SYSTEM_EMAIL_LOGO_WIDTH.min}–{SYSTEM_EMAIL_LOGO_WIDTH.max} px (default {SYSTEM_EMAIL_LOGO_WIDTH.default}).
              </p>
            </div>
          </fieldset>
          <p className="mt-2 text-xs text-muted">The preview shows layout changes straight away; saving applies them to every system email.</p>
          {layoutProblem ? <p className="mt-2 rounded-md border border-[#fecdca] bg-[#fef3f2] px-3 py-2 text-sm text-[#912018]">{layoutProblem}</p> : null}
          {canEdit && actions.saveLayout ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" disabled={!layoutDirty || Boolean(layoutProblem)} className="w-full sm:w-auto">
                Save layout
              </Button>
              {layoutDirty ? (
                <button
                  type="button"
                  onClick={() => {
                    setLogoWidth(savedLogoWidth);
                    setFromName(savedFromName);
                    setAlign(savedAlign);
                  }}
                  className="min-h-11 w-full rounded-md px-3 text-sm font-medium text-muted hover:text-ink sm:w-auto"
                >
                  Discard changes
                </button>
              ) : null}
            </div>
          ) : null}
          </details>
        </form>
      </section>

      <section className="min-w-0 rounded-lg border border-line bg-white" aria-label="Preview">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted">Preview{dirty || layoutDirty ? " (unsaved)" : ""}</p>
            <p className="pc-break text-sm">
              <span className="text-muted">From </span>
              {layout.fromName} <span className="text-muted">· Subject </span>
              <b>{preview.subject}</b>
            </p>
          </div>
          <div className="inline-flex rounded-md border border-line p-0.5" role="group" aria-label="Preview width">
            {(["desktop", "phone"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={width === option}
                onClick={() => setWidth(option)}
                className={`min-h-9 rounded px-3 text-sm font-medium capitalize ${width === option ? "bg-ink text-white" : "text-muted hover:text-ink"}`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto bg-canvas p-3">
          <iframe
            title={`${definition.name} preview`}
            srcDoc={preview.html}
            sandbox=""
            className="mx-auto block h-[640px] rounded-md border border-line bg-white"
            style={{ width: width === "phone" ? 375 : "100%", maxWidth: "100%" }}
          />
        </div>
        <details className="border-t border-line px-4 py-3 text-sm">
          <summary className="min-h-9 cursor-pointer font-medium">Plain-text version</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-canvas p-3 font-mono text-xs leading-5 text-ink">{preview.text}</pre>
        </details>
      </section>
    </div>
  );
}
