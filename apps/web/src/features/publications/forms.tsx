import type { ReactNode } from "react";
import { FREQUENCIES, PUBLICATION_STATUSES } from "../../../../../modules/pubsetup/fields";
import { PUBLISHER_TYPES, PUBLISHER_TYPE_LABELS } from "../../../../../modules/ispy/index";
import { editBrandAction, editGuruAction, editGuruBioAction, editPublicationAction, editPublicationSetupAction, editPublisherAction } from "./edit-actions";
import type { GuruEditor, Ref, SetupRecord } from "./records";

/** The Edit boxes on record profiles. Each saves to the one owner record (edit.ts) and is audited. */

const input = "pc-control w-full min-h-11";
const label = "flex min-w-0 flex-col gap-1 text-xs font-semibold text-muted";
const save = "inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-4 text-sm font-semibold text-white hover:opacity-90";

function EditBox({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <details className="rounded-lg border border-line bg-white">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">{title}</summary>
      <div className="border-t border-line p-4">
        {note ? <p className="mb-3 rounded-md bg-[#eef4ff] px-3 py-2 text-sm text-[#1e3a8a]">{note}</p> : null}
        {children}
      </div>
    </details>
  );
}

function Field({ name, title, value, area, wide }: { name: string; title: string; value: string | null | undefined; area?: boolean; wide?: boolean }) {
  return (
    <label className={`${label} ${wide ? "md:col-span-2" : ""}`}>
      {title}
      {area ? <textarea name={name} defaultValue={value ?? ""} rows={4} className={`${input} py-2`} /> : <input name={name} defaultValue={value ?? ""} className={input} />}
    </label>
  );
}

export function PublisherEditForm({ publisher }: { publisher: { id: string; name: string; type: string; domains: string[]; notes: string | null } }) {
  return (
    <EditBox title="Edit publisher">
      <form action={editPublisherAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={publisher.id} />
        <Field name="name" title="Name" value={publisher.name} />
        <label className={label}>
          Type
          <select name="type" defaultValue={publisher.type} className={input}>
            {PUBLISHER_TYPES.map((t) => <option key={t} value={t}>{PUBLISHER_TYPE_LABELS[t]}</option>)}
          </select>
        </label>
        <Field name="domains" title="Sending domains (comma or one per line)" value={publisher.domains.join(", ")} wide />
        <Field name="notes" title="Notes (staff only)" value={publisher.notes} area wide />
        <div className="md:col-span-2"><button type="submit" className={save}>Save publisher</button></div>
      </form>
    </EditBox>
  );
}

export function BrandEditForm({ brand, linkedBrandId, orgBrands }: { brand: { id: string; name: string; aliases: string[] }; linkedBrandId: string | null; orgBrands: Ref[] | null }) {
  return (
    <EditBox title="Edit brand">
      <form action={editBrandAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={brand.id} />
        <Field name="name" title="Name" value={brand.name} />
        <Field name="aliases" title="Also called (comma separated)" value={brand.aliases.join(", ")} />
        {orgBrands ? (
          <label className={`${label} md:col-span-2`}>
            PubCommand brand
            <select name="linkedBrandId" defaultValue={linkedBrandId ?? ""} className={input}>
              <option value="">(not linked)</option>
              {orgBrands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        ) : null}
        <div className="md:col-span-2"><button type="submit" className={save}>Save brand</button></div>
      </form>
    </EditBox>
  );
}

export function PublicationIdentityForm({ publication }: { publication: { id: string; name: string; aliases: string[]; code: string | null; funnel: string | null } }) {
  return (
    <EditBox title="Edit name, pub code and funnel" note="The name and pub code are shared with its Publication Setup record: saving here updates both. A new name keeps the old one as an alias.">
      <form action={editPublicationAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={publication.id} />
        <Field name="name" title="Name" value={publication.name} />
        <Field name="code" title="Pub code" value={publication.code} />
        <Field name="aliases" title="Also called (comma separated)" value={publication.aliases.join(", ")} />
        <label className={label}>
          Funnel
          <select name="funnel" defaultValue={publication.funnel ?? ""} className={input}>
            <option value="">(not set)</option>
            <option value="front_end">Front-end</option>
            <option value="back_end">Back-end</option>
          </select>
        </label>
        <div className="md:col-span-2"><button type="submit" className={save}>Save publication</button></div>
      </form>
    </EditBox>
  );
}

export function SetupEditForm({ publicationId, setup }: { publicationId: string; setup: SetupRecord }) {
  const rows = [...setup.offers, ...Array.from({ length: Math.max(0, 3 - setup.offers.length) }, () => ({ label: "", price: "", term: "" }))].slice(0, 12);
  return (
    <EditBox title="Edit Publication Setup details" note={<>Edited here updates {setup.organization?.name ?? "the organization"}&apos;s wiki too: this is its Publication Setup record, not a copy.</>}>
      <form action={editPublicationSetupAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={publicationId} />
        <input type="hidden" name="offers.sent" value="1" />
        <Field name="tagline" title="Tagline" value={setup.tagline} wide />
        <label className={label}>
          Frequency
          <select name="frequency" defaultValue={setup.frequency ?? ""} className={input}>
            <option value="">(not set)</option>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className={label}>
          Status
          <select name="status" defaultValue={setup.status} className={input}>
            {PUBLICATION_STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        <Field name="description" title="Short description" value={setup.description} area wide />
        <Field name="longDescription" title="Long description" value={setup.longDescription} area wide />
        <Field name="positioning" title="Positioning" value={setup.positioning} area />
        <Field name="audience" title="Audience" value={setup.audience} area />
        <Field name="websiteUrl" title="Website" value={setup.websiteUrl} />
        <Field name="signupUrl" title="Sign-up / order page" value={setup.signupUrl} />
        <fieldset className="md:col-span-2">
          <legend className="text-xs font-semibold text-muted">Offers (offer, price, term)</legend>
          <div className="mt-1 flex flex-col gap-2">
            {rows.map((o, i) => (
              <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input name={`offers.${i}.label`} defaultValue={o.label} placeholder="Annual" aria-label={`Offer ${i + 1}`} className={input} />
                <input name={`offers.${i}.price`} defaultValue={o.price} placeholder="$49" aria-label={`Offer ${i + 1} price`} className={input} />
                <input name={`offers.${i}.term`} defaultValue={o.term} placeholder="per year" aria-label={`Offer ${i + 1} term`} className={input} />
              </div>
            ))}
          </div>
        </fieldset>
        <div className="md:col-span-2"><button type="submit" className={save}>Save Setup details</button></div>
      </form>
    </EditBox>
  );
}

export function GuruEditForm({ guru }: { guru: { id: string; name: string; aliases: string[] } }) {
  return (
    <EditBox title="Edit guru" note="A new name keeps the old one as an alias, so emails and promos that name it still match.">
      <form action={editGuruAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={guru.id} />
        <Field name="name" title="Name" value={guru.name} />
        <Field name="aliases" title="Also called (comma separated)" value={guru.aliases.join(", ")} />
        <div className="md:col-span-2"><button type="submit" className={save}>Save guru</button></div>
      </form>
    </EditBox>
  );
}

export function GuruBioForm({ guruId, editor }: { guruId: string; editor: GuruEditor }) {
  return (
    <EditBox title={`Edit bio (${editor.organization.name})`} note={<>Edited here updates {editor.organization.name}&apos;s wiki too: this is its Publication Setup editor record. The photo is changed in Publication Setup.</>}>
      <form action={editGuruBioAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={guruId} />
        <input type="hidden" name="editorId" value={editor.id} />
        <Field name="title" title="Title" value={editor.title} />
        <Field name="specialties" title="Specialties (one per line or comma separated)" value={editor.specialties.join(", ")} />
        <Field name="shortBio" title="Short bio" value={editor.shortBio} area wide />
        <Field name="longBio" title="Long bio" value={editor.longBio} area wide />
        <div className="md:col-span-2"><button type="submit" className={save}>Save bio</button></div>
      </form>
    </EditBox>
  );
}
