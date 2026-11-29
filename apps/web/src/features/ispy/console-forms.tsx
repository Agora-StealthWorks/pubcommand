import { EMAIL_TYPE_LABELS, EMAIL_TYPES, type IspyEmailType, FEED_LABELS, FEEDS, PUBLISHER_TYPE_LABELS, PUBLISHER_TYPES } from "../../../../../modules/ispy/index";
import { addListToSetupAction, mergePublicationAction, mergePublisherAction, setCopyType, createInboxAction, deleteList, deletePublication, deletePublisher, savePublisher } from "./console-actions";
import { Back, btnDanger, btnPrimary, btnSm, input, label } from "./console-ui";

/** The iSpy console's registry forms (server components posting to server actions). */

export type OrgOption = { id: string; name: string; brands: { id: string; name: string; niche: string }[] };
export type CalOption = { id: string; name: string; code: string; brandId: string };

export type PublisherRow = {
  id: string;
  name: string;
  type: string;
  feed: string;
  parentId: string | null;
  domains: string[];
  fromAddresses: string[];
  website: string | null;
  notes: string | null;
  excludeBrands: string[];
  linkedOrganizationId: string | null;
  linkedBrandId: string | null;
  hideFromOtherOrgs: boolean;
};

export function PublisherForm({ publisher, groups, orgs, back, defaultFeed, defaultType }: { publisher?: PublisherRow; groups: { id: string; name: string }[]; orgs: OrgOption[]; back: string; defaultFeed: string; defaultType?: string }) {
  const p = publisher;
  return (
    <form action={savePublisher} className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
      <Back to={back} />
      {p ? <input type="hidden" name="id" value={p.id} /> : null}
      <label className={label}>
        Name
        <input name="name" required defaultValue={p?.name} className={input} />
      </label>
      <label className={label}>
        Type
        <select name="type" defaultValue={p?.type ?? defaultType ?? "COMPETITOR"} className={input}>
          {PUBLISHER_TYPES.map((t) => (
            <option key={t} value={t}>
              {PUBLISHER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Feed
        <select name="feed" defaultValue={p?.feed ?? defaultFeed} className={input}>
          {FEEDS.map((f) => (
            <option key={f} value={f}>
              {FEED_LABELS[f]}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Part of group
        <select name="parentId" defaultValue={p?.parentId ?? ""} className={input}>
          <option value="">(none)</option>
          {groups
            .filter((g) => g.id !== p?.id)
            .map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
        </select>
      </label>
      <label className={label}>
        Sending domains (comma or one per line)
        <textarea name="domains" rows={2} defaultValue={p?.domains.join("\n")} className={`${input} py-2`} />
      </label>
      <label className={label}>
        From addresses
        <textarea name="fromAddresses" rows={2} defaultValue={p?.fromAddresses.join("\n")} className={`${input} py-2`} />
      </label>
      <label className={label}>
        Website
        <input name="website" defaultValue={p?.website ?? ""} className={input} />
      </label>
      <label className={label}>
        House-ad brands to ignore (affiliates)
        <input name="excludeBrands" defaultValue={p?.excludeBrands.join(", ")} placeholder="marketbeat" className={input} />
      </label>
      <label className={label}>
        Linked PubCommand organization and brand (teaches its Brain)
        <select name="linkedOrganizationId" defaultValue={p?.linkedOrganizationId ?? ""} className={input}>
          <option value="">(not linked)</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        Brand
        <select name="linkedBrandId" defaultValue={p?.linkedBrandId ?? ""} className={input}>
          <option value="">(none)</option>
          {orgs.flatMap((o) =>
            o.brands.map((b) => (
              <option key={b.id} value={b.id}>
                {o.name} · {b.name} ({b.niche})
              </option>
            )),
          )}
        </select>
      </label>
      <label className={`${label} md:col-span-2`}>
        Notes
        <textarea name="notes" rows={2} defaultValue={p?.notes ?? ""} className={`${input} py-2`} />
      </label>
      <div className="flex flex-wrap items-center gap-4 md:col-span-2">
        <label className="inline-flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="hideFromOtherOrgs" defaultChecked={p?.hideFromOtherOrgs} /> Hide from other orgs
        </label>
        {!p ? (
          <label className="inline-flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="catchAll" /> Create a publisher catch-all inbox
          </label>
        ) : null}
        <button type="submit" className={btnPrimary}>
          {p ? "Save publisher" : "Add publisher"}
        </button>
      </div>
    </form>
  );
}

export function DeletePublisherButton({ id, back }: { id: string; back: string }) {
  return (
    <form action={deletePublisher}>
      <Back to={back} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={btnDanger}>
        Remove publisher
      </button>
    </form>
  );
}



export function DeletePublicationButton({ id, back, labelText = "Remove publication" }: { id: string; back: string; labelText?: string }) {
  return (
    <form action={deletePublication}>
      <Back to={back} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={btnDanger}>
        {labelText}
      </button>
    </form>
  );
}

export type ListRow = { id: string; name: string; category: string; synonyms: string[]; isIgnored: boolean; editorialPubCode: string | null; dedicatedPubCode: string | null; publicationId: string | null; linkedCalendarPublicationId?: string | null };



export function DeleteListButton({ id, back }: { id: string; back: string }) {
  return (
    <form action={deleteList}>
      <Back to={back} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={btnDanger}>
        Remove
      </button>
    </form>
  );
}

export function CreateInboxButton({ level, publisherId, publicationId, listId, name, back, labelText, affiliateSeed }: { level: "PUBLISHER_CATCHALL" | "PUBLICATION" | "LIST"; publisherId: string; publicationId?: string | null; listId?: string | null; name: string; back: string; labelText: string; affiliateSeed?: boolean }) {
  return (
    <form action={createInboxAction}>
      <Back to={back} />
      <input type="hidden" name="level" value={level} />
      <input type="hidden" name="publisherId" value={publisherId} />
      {publicationId ? <input type="hidden" name="publicationId" value={publicationId} /> : null}
      {listId ? <input type="hidden" name="listId" value={listId} /> : null}
      <input type="hidden" name="name" value={name} />
      {affiliateSeed ? <input type="hidden" name="affiliateSeed" value="on" /> : null}
      <button type="submit" className={btnSm}>
        {labelText}
      </button>
    </form>
  );
}

/**
 * Fix an email's type (staff). The fix applies to every send of the copy, and iSpy learns
 * from it: the AI sees it on new emails, and two agreeing fixes for a sender become a habit.
 */
export function FixTypeForm({ copyId, emailId, type, overridden, learned, back }: { copyId: string; emailId?: string; type: string; overridden: boolean; learned: boolean; back: string }) {
  return (
    <form action={setCopyType} className="flex flex-col gap-2">
      <Back to={back} />
      <input type="hidden" name="id" value={copyId} />
      {emailId ? <input type="hidden" name="emailId" value={emailId} /> : null}
      <label className={label} htmlFor={`fix-type-${copyId}`}>
        Type
      </label>
      <select id={`fix-type-${copyId}`} name="emailType" defaultValue={overridden ? type : "AUTO"} className={input}>
        <option value="AUTO">Automatic ({EMAIL_TYPE_LABELS[type as IspyEmailType] ?? type})</option>
        {EMAIL_TYPES.map((t) => (
          <option key={t} value={t}>
            {EMAIL_TYPE_LABELS[t]}
          </option>
        ))}
      </select>
      <label className={label} htmlFor={`fix-why-${copyId}`}>
        Why? (optional, teaches iSpy)
      </label>
      <input id={`fix-why-${copyId}`} name="why" maxLength={500} placeholder="e.g. free daily column; the ad is only a sidebar" className={input} />
      <button className={btnSm} type="submit">
        Save type
      </button>
      <p className="text-xs text-muted">
        {overridden ? "Set by staff. " : learned ? "Set by a habit learned from staff fixes. " : "Set automatically. "}
        Saving changes every send of this copy, and iSpy learns from the fix.
      </p>
    </form>
  );
}

/** "Merge into…": fold this publication or publisher into another one (the survivor keeps its mail). */
export function MergeIntoForm({ kind, fromId, options, back }: { kind: "publication" | "publisher"; fromId: string; options: { id: string; label: string }[]; back: string }) {
  const choices = options.filter((o) => o.id !== fromId);
  if (!choices.length) return null;
  return (
    <form action={kind === "publication" ? mergePublicationAction : mergePublisherAction} className="flex flex-wrap items-end gap-2">
      <Back to={back} />
      <input type="hidden" name="fromId" value={fromId} />
      <label className={label}>
        Merge into…
        <select name="intoId" required defaultValue="" className={input}>
          <option value="" disabled>
            Pick the {kind} to keep
          </option>
          {choices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={btnSm}>
        Merge
      </button>
      <p className="w-full text-xs text-muted">
        This {kind} is folded into the one you pick: its lists, rules, gurus, mail and links move there. Inboxes with mail keep working; inboxes that never received mail are deleted.
      </p>
    </form>
  );
}

/** Add a list to Publication Setup as a free publication of its linked brand. */
export function AddListToSetupButton({ listId, back }: { listId: string; back: string }) {
  return (
    <form action={addListToSetupAction}>
      <Back to={back} />
      <input type="hidden" name="listId" value={listId} />
      <button type="submit" className={btnSm} title="Creates a free publication with this list's name in the brand linked to its publication, and links the list to it.">
        + Add to Publication Setup as a free list
      </button>
    </form>
  );
}
