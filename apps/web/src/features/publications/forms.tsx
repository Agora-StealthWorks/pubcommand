import type { ReactNode } from "react";
import { PUBLICATION_STATUSES } from "../../../../../modules/pubsetup/fields";
import { PUBLISHER_TYPES, PUBLISHER_TYPE_LABELS } from "../../../../../modules/ispy/index";
import { confirmGuruPublisherAction, editBrandAction, editGuruAction, editGuruBioAction, editPublicationAction, editPublicationSetupAction, editPublisherAction, foldBrandAction, moveBrandPublicationsAction, setGuruRoleAction } from "./edit-actions";
import { GURU_ROLE_LABELS, normalizeGuruRole } from "./guru-roles";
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

export function PublisherEditForm({ publisher }: { publisher: { id: string; name: string; aliases: string[]; type: string; domains: string[]; notes: string | null } }) {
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
        <Field name="aliases" title="Also called (comma separated; e.g. the name Reporting's sales use)" value={publisher.aliases.join(", ")} wide />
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

/**
 * Move every publication of a brand to another brand, then (ticked by default) fold the emptied brand into it
 * (move-brand.ts). A brand with no publications gets just the fold. A brand of an organization folds with its
 * organization brand (one brand record).
 */
export function BrandMoveForm({ brand, count, linked, targets }: { brand: { id: string; name: string }; count: number; linked: boolean; targets: { id: string; label: string }[] }) {
  const n = `${count} publication${count === 1 ? "" : "s"}`;
  const picker = (
    <label className={`${label} md:col-span-2`}>
      New brand
      <select name="intoId" required defaultValue="" className={input}>
        <option value="" disabled>Pick a brand…</option>
        {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
  );
  if (!count) {
    return (
      <EditBox title="Fold into another brand" note={<>{brand.name} has no publications. Folding removes it{linked ? " and its organization brand (its Brain notes and editors move to the brand you pick)" : ""} and keeps &ldquo;{brand.name}&rdquo; as another name of the brand you pick, so Reporting, promos and the Brain show that brand instead.</>}>
        {targets.length ? (
          <form action={foldBrandAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <input type="hidden" name="id" value={brand.id} />
            {picker}
            <div className="md:col-span-2"><button type="submit" className={save}>Fold {brand.name} in</button></div>
          </form>
        ) : (
          <p className="text-sm text-muted">No other brand to fold it into.</p>
        )}
      </EditBox>
    );
  }
  return (
    <EditBox
      title={`Move publications to another brand (${count})`}
      note={<>Moves every publication of {brand.name} to the brand you pick, even one under another publisher, with its lists, emails and promos. Any that can&apos;t move are listed after you click.</>}
    >
      {targets.length ? (
        <form action={moveBrandPublicationsAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <input type="hidden" name="id" value={brand.id} />
          {picker}
          <label className="flex min-h-11 items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" name="fold" defaultChecked className="h-4 w-4" />
            Then remove {brand.name} and keep its name as another name of the new brand (Reporting, promos and the Brain follow{linked ? "; its organization brand goes too, with its notes and editors moved" : ""})
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" name="confirm" required className="h-4 w-4" />
            Yes, move all {n} and their lists, emails and promos
          </label>
          <div className="md:col-span-2"><button type="submit" className={save}>Move {n}</button></div>
        </form>
      ) : (
        <p className="text-sm text-muted">No other brand to move them to.</p>
      )}
    </EditBox>
  );
}

/** `types`: the publication types a picker offers (pickerTypes: live ones plus the publication's own if archived). */
export function PublicationIdentityForm({ publication, types }: { publication: { id: string; name: string; aliases: string[]; code: string | null; funnel: string | null }; types: { key: string; label: string }[] }) {
  return (
    <EditBox title="Edit name, pub code and publication type" note="The name and pub code are shared with its Publication Setup record: saving here updates both. A new name keeps the old one as an alias.">
      <form action={editPublicationAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={publication.id} />
        <Field name="name" title="Name" value={publication.name} />
        <Field name="code" title="Pub code" value={publication.code} />
        <Field name="aliases" title="Also called (comma separated)" value={publication.aliases.join(", ")} />
        <label className={label}>
          Publication type
          <select name="funnel" defaultValue={publication.funnel ?? ""} className={input}>
            <option value="">Not set</option>
            {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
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
    <EditBox title="Edit Publication Setup details" note={<>Edits here also update {setup.organization?.name ?? "the organization"}&apos;s wiki: this is its Publication Setup record, not a copy.</>}>
      <form action={editPublicationSetupAction} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <input type="hidden" name="id" value={publicationId} />
        <input type="hidden" name="offers.sent" value="1" />
        <Field name="tagline" title="Tagline" value={setup.tagline} wide />
        <div className={label}>
          Frequency
          <p className="text-sm font-normal text-muted">
            {setup.frequency ?? "Not set"}. It follows the publishing schedule, set in the organization&apos;s Publication Setup (the publication → Publishing schedule).
          </p>
        </div>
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
        <Field name="signupUrl" title="Sign-up page" value={setup.signupUrl} />
        <Field name="retailPrice" title="Retail price (annual)" value={setup.retailPrice} />
        <Field name="lifetimePrice" title="Unlimited / lifetime price" value={setup.lifetimePrice} />
        <Field name="otherRetailPrice" title="Other retail price" value={setup.otherRetailPrice} />
        <Field name="orderFormUrl" title="Order form URL" value={setup.orderFormUrl} />
        <Field name="pricingNotes" title="Pricing notes (terms, guarantee)" value={setup.pricingNotes} area wide />
        <label className={label}>
          Retail prices
          <select name="priceStatus" defaultValue={setup.priceStatus} className={input}>
            <option value="draft">Not confirmed yet (support agents do not quote them)</option>
            <option value="confirmed">Confirmed (support agents quote them)</option>
          </select>
        </label>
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
    <EditBox title={`Edit bio (${editor.organization.name})`} note={<>Edits here also update {editor.organization.name}&apos;s wiki: this is its Publication Setup editor record. The photo is changed in Publication Setup.</>}>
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

const switchBtn = "inline-flex min-h-9 items-center rounded-md border border-line bg-white px-2 text-xs font-semibold hover:bg-canvas";

/**
 * One guru ↔ publication link with its role (Editor / Contributor) and a button to switch it. Switching is audited
 * and makes the link the staff's, so the auto-map job never changes it. `back` picks the profile to return to.
 */
export function RoleSwitch({ guruId, publicationId, role, back }: { guruId: string; publicationId: string; role: string; back: "guru" | "publication" }) {
  const current = normalizeGuruRole(role);
  const next = current === "editor" ? "contributor" : "editor";
  return (
    <form action={setGuruRoleAction} className="inline-flex items-center gap-2">
      <input type="hidden" name="guruId" value={guruId} />
      <input type="hidden" name="publicationId" value={publicationId} />
      <input type="hidden" name="role" value={next} />
      <input type="hidden" name="back" value={back} />
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${current === "editor" ? "bg-[#eef4ff] text-[#1e3a8a]" : "bg-canvas text-muted"}`}>{GURU_ROLE_LABELS[current]}</span>
      <button type="submit" className={switchBtn}>Make {GURU_ROLE_LABELS[next].toLowerCase()}</button>
    </form>
  );
}

/** "Publisher set by mapping: check", with a Confirm button (the publisher becomes the staff's). */
export function ConfirmPublisherForm({ guruId, publisher, source }: { guruId: string; publisher: string; source: string }) {
  return (
    <form action={confirmGuruPublisherAction} className="flex flex-wrap items-center gap-2 rounded-lg border border-[#fedf89] bg-[#fffaeb] px-4 py-3 text-sm">
      <input type="hidden" name="id" value={guruId} />
      <span>
        <strong>Publisher set by mapping: check.</strong> {publisher} was set {source === "curated" ? "from the curated list of well-known editors" : "from the publications this guru is linked to"}. Confirm it, or pick another in Manage gurus.
      </span>
      <button type="submit" className={switchBtn}>Confirm {publisher}</button>
    </form>
  );
}
