import { Button, Input, Textarea } from "@pubcommand/ui";
import { CUB_EMAIL_KINDS, effectiveTemplate, TEMPLATES } from "../../../../../modules/editorial/emails";
import { OPTION_FIELDS, type OptionLists } from "../../../../../modules/editorial/options";
import { daysInTrash } from "../../../../../modules/editorial/trash";
import { emailConfigured } from "@/lib/email";
import { loadTemplates } from "./cub-emails";
import { optionAction, purgeAction, resetTemplateAction, restoreAction, saveTemplateAction } from "./settings-actions";
import { listTrash } from "./trash";
import { Field, Section } from "./ui";

const small = "inline-flex h-11 min-w-11 items-center justify-center rounded-md border border-line bg-white px-2 text-sm hover:bg-canvas disabled:opacity-40";

export function OptionsPanel({ options, canWrite, customized }: { options: OptionLists; canWrite: boolean; customized: Set<string> }) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">The choices in each dropdown, for this brand. Removing or renaming an option never changes records that already use it.</p>
      {OPTION_FIELDS.map((f) => (
        <Section key={f.key} title={f.label} action={customized.has(f.key) ? <span className="text-xs text-muted">Customized</span> : <span className="text-xs text-muted">Built-in list</span>}>
          <div id={f.key} />
          <ul className="divide-y divide-line rounded-lg border border-line">
            {options[f.key].map((value, i, list) => (
              <li key={value} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 basis-40 break-words font-medium">{value}</span>
                {canWrite ? (
                  <div className="flex flex-wrap gap-1">
                    {(["up", "down"] as const).map((op) => (
                      <form key={op} action={optionAction}>
                        <input type="hidden" name="field" value={f.key} />
                        <input type="hidden" name="value" value={value} />
                        <input type="hidden" name="op" value={op} />
                        <button type="submit" className={small} disabled={op === "up" ? i === 0 : i === list.length - 1} aria-label={`Move ${value} ${op}`}>
                          {op === "up" ? "↑" : "↓"}
                        </button>
                      </form>
                    ))}
                    <details className="relative">
                      <summary className={`${small} cursor-pointer list-none`}>Rename</summary>
                      <form action={optionAction} className="mt-1 flex gap-1">
                        <input type="hidden" name="field" value={f.key} />
                        <input type="hidden" name="value" value={value} />
                        <input type="hidden" name="op" value="rename" />
                        <Input name="to" defaultValue={value} maxLength={60} aria-label="New name" className="w-40" />
                        <Button type="submit" variant="secondary">
                          Save
                        </Button>
                      </form>
                    </details>
                    <form action={optionAction}>
                      <input type="hidden" name="field" value={f.key} />
                      <input type="hidden" name="value" value={value} />
                      <input type="hidden" name="op" value="remove" />
                      <button type="submit" className={`${small} text-[#b42318]`} aria-label={`Remove ${value}`}>
                        ×
                      </button>
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {canWrite ? (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <form action={optionAction} className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="field" value={f.key} />
                <input type="hidden" name="op" value="add" />
                <Field label="Add an option">
                  <Input name="value" maxLength={60} required />
                </Field>
                <Button type="submit" variant="secondary">
                  Add
                </Button>
              </form>
              {customized.has(f.key) ? (
                <form action={optionAction}>
                  <input type="hidden" name="field" value={f.key} />
                  <input type="hidden" name="op" value="reset" />
                  <Button type="submit" variant="ghost">
                    Back to the built-in list
                  </Button>
                </form>
              ) : null}
            </div>
          ) : null}
        </Section>
      ))}
    </div>
  );
}

export async function EmailsPanel({ organizationId, brandId, canWrite }: { organizationId: string; brandId: string; canWrite: boolean }) {
  const rows = await loadTemplates(organizationId, brandId);
  return (
    <div className="space-y-4">
      {!emailConfigured() ? (
        <p className="rounded-lg border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
          Email is not set up yet. These templates are saved, but nothing is sent until the server has an email key (RESEND_API_KEY).
        </p>
      ) : null}
      <p className="text-sm text-muted">The CUB Collector emails. Use the merge fields in double braces; each is filled in when the email is sent.</p>
      {CUB_EMAIL_KINDS.map((kind) => {
        const spec = TEMPLATES[kind];
        const tpl = effectiveTemplate(kind, rows.get(kind));
        return (
          <Section key={kind} title={spec.label}>
            <div id={kind} />
            <p className="mb-3 text-sm text-muted">{spec.description}</p>
            <form action={saveTemplateAction} className="space-y-3">
              <input type="hidden" name="kind" value={kind} />
              {spec.hasRecipientGroup ? (
                <Field label="Reviewer group" hint="Pre-filled on every new round; the reminder goes to the reviewers of that round.">
                  <Textarea name="recipients" rows={2} defaultValue={tpl.recipients.join(", ")} disabled={!canWrite} placeholder="name@company.com, …" />
                </Field>
              ) : null}
              <Field label="Subject">
                <Input name="subject" maxLength={250} defaultValue={tpl.subject} disabled={!canWrite} />
              </Field>
              <Field label="Body" hint={`Merge fields: ${spec.mergeFields.map((m) => `{{${m.token}}} ${m.label.toLowerCase()}`).join(" · ")}`}>
                <Textarea name="body" rows={9} defaultValue={tpl.body} disabled={!canWrite} />
              </Field>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" name="enabled" value="1" defaultChecked={tpl.enabled} disabled={!canWrite} /> Send this email
              </label>
              {canWrite ? (
                <div className="flex flex-wrap gap-2">
                  <Button type="submit">Save</Button>
                </div>
              ) : null}
            </form>
            {canWrite && rows.has(kind) ? (
              <form action={resetTemplateAction} className="mt-2">
                <input type="hidden" name="kind" value={kind} />
                <Button type="submit" variant="ghost">
                  Back to the default wording
                </Button>
              </form>
            ) : null}
          </Section>
        );
      })}
    </div>
  );
}

export async function TrashPanel({ organizationId, brandId, canWrite }: { organizationId: string; brandId: string; canWrite: boolean }) {
  const rows = await listTrash(organizationId, brandId);
  const now = new Date();
  return (
    <Section title={`Trash · ${rows.length}`}>
      <p className="mb-3 text-sm text-muted">Deleted events, issues and series stay here until you delete them for good. Restoring a series brings back the occurrences deleted with it.</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {rows.map((row) => (
          <li key={`${row.kind}-${row.id}`} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="break-words [overflow-wrap:anywhere] font-medium">{row.title}</p>
              <p className="text-xs text-muted">
                {row.detail} · deleted {daysInTrash(row.deletedAt, now) === 0 ? "today" : `${daysInTrash(row.deletedAt, now)} days ago`}
              </p>
              {row.blocker ? <p className="text-xs text-[#93370d]">{row.blocker}</p> : null}
            </div>
            {canWrite ? (
              <div className="flex flex-wrap items-center gap-2">
                {!row.blocker ? (
                  <form action={restoreAction}>
                    <input type="hidden" name="kind" value={row.kind} />
                    <input type="hidden" name="id" value={row.id} />
                    <Button type="submit" variant="secondary">
                      Restore
                    </Button>
                  </form>
                ) : null}
                <details>
                  <summary className="inline-flex min-h-11 cursor-pointer items-center px-2 text-sm font-semibold text-[#b42318]">Delete for good…</summary>
                  <form action={purgeAction} className="mt-1 flex flex-wrap items-center gap-2">
                    <input type="hidden" name="kind" value={row.kind} />
                    <input type="hidden" name="id" value={row.id} />
                    <label className="flex min-h-11 items-center gap-2 text-sm">
                      <input type="checkbox" name="confirm" value="1" required /> I understand this cannot be undone
                    </label>
                    <Button type="submit" variant="danger">
                      Delete
                    </Button>
                  </form>
                </details>
              </div>
            ) : null}
          </li>
        ))}
        {rows.length === 0 ? <li className="p-4 text-sm text-muted">The trash is empty.</li> : null}
      </ul>
    </Section>
  );
}
