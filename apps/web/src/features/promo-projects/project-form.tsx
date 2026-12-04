import { Button, Input, Textarea } from "@pubcommand/ui";
import { Field } from "../calendar/ui";
import { PROMO_FORMATS } from "../../../../../modules/editorial/promos";
import { RELEAD_FORMAT } from "../../../../../modules/editorial/projects";
import type { Member } from "./data";

type Values = {
  projectId?: string;
  title: string;
  publicationId: string | null;
  guruIds: string[];
  format: string | null;
  targetedDate: string | null;
  launchDate: string | null;
  launchEstimated: boolean;
  notes: string | null;
  hotlistPageUrl: string | null;
  promoFileUrl: string | null;
};

/**
 * The promo project form (new and edit). Title, publication and gurus are the promo's (one record); the rest is the
 * project's. A new project also picks its stage and copywriters.
 */
export function ProjectForm({
  action,
  values,
  publications,
  gurus,
  stages,
  members,
  submitLabel,
}: {
  action: (formData: FormData) => Promise<void>;
  values: Values | null;
  publications: { id: string; name: string; code: string | null }[];
  gurus: { id: string; name: string }[];
  /** New projects only. */
  stages?: { id: string; name: string }[];
  members?: Member[];
  submitLabel: string;
}) {
  const formats = [...PROMO_FORMATS.filter((f) => f !== "Other"), RELEAD_FORMAT, "Other"];
  const shownFormats = values?.format && !formats.includes(values.format) ? [...formats, values.format] : formats;
  return (
    <form action={action} className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
      {values?.projectId ? <input type="hidden" name="projectId" value={values.projectId} /> : null}
      <Field label="Promo title">
        <Input name="title" defaultValue={values?.title ?? ""} maxLength={200} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Publication" hint={publications.length ? undefined : "This brand has no publications in the registry yet (Settings → Publications)."}>
          <select name="publicationId" defaultValue={values?.publicationId ?? ""} className="pc-control w-full">
            <option value="">No publication yet</option>
            {publications.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code ? `${p.code} · ` : ""}
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Format">
          <select name="format" defaultValue={values?.format ?? ""} className="pc-control w-full">
            <option value="">—</option>
            {shownFormats.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">Gurus</legend>
        {gurus.length ? (
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {gurus.map((g) => (
              <label key={g.id} className="inline-flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="guruIds" value={g.id} defaultChecked={values?.guruIds.includes(g.id)} /> {g.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-xs text-muted">No gurus are linked to this brand&apos;s publications yet.</p>
        )}
      </fieldset>
      {stages ? (
        <Field label="Stage">
          <select name="stageId" defaultValue={stages[0]?.id} className="pc-control w-full sm:w-64">
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {members ? (
        <fieldset>
          <legend className="text-sm font-medium">Copywriters</legend>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {members.map((m) => (
              <label key={m.userId} className="inline-flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="copywriterIds" value={m.userId} /> {m.name}
                {m.copywriter ? <span className="text-xs text-muted">Copywriter</span> : null}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Targeted date">
          <input type="date" name="targetedDate" defaultValue={values?.targetedDate ?? ""} className="pc-control w-full" />
        </Field>
        <Field label="Launch date">
          <input type="date" name="launchDate" defaultValue={values?.launchDate ?? ""} className="pc-control w-full" />
        </Field>
        <label className="inline-flex min-h-11 items-center gap-2 self-end text-sm">
          <input type="checkbox" name="launchEstimated" value="1" defaultChecked={values?.launchEstimated} /> The launch date is an estimate
        </label>
      </div>
      {/* Rarely filled in at the start: folded away, open when the project already has any of them. */}
      <details open={Boolean(values?.hotlistPageUrl || values?.promoFileUrl || values?.notes)} className="rounded-lg border border-line">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-semibold">More details: hotlist page, promo file, notes</summary>
        <div className="space-y-4 border-t border-line p-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Hotlist page">
              <Input name="hotlistPageUrl" defaultValue={values?.hotlistPageUrl ?? ""} placeholder="https://" />
            </Field>
            <Field label="Promo file">
              <Input name="promoFileUrl" defaultValue={values?.promoFileUrl ?? ""} placeholder="https://" />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea name="notes" rows={4} defaultValue={values?.notes ?? ""} maxLength={10000} />
          </Field>
        </div>
      </details>
      <div className="flex justify-end">
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
