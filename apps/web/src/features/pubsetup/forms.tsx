import { Button, Label } from "@pubcommand/ui";
import Link from "next/link";
import { EDITOR_FIELDS, PUBLICATION_FIELDS } from "../../../../../modules/pubsetup/fields";
import { saveEditor, savePublication } from "./actions";
import type { Editor, Publication } from "./read";
import { LogoSlotsField } from "./logo-field";
import { FieldSections, ImageField, imageUrl, type CategoryOption } from "./ui";

/**
 * Pub type: its Publications record's type (Console → Admin Settings → Publication types), never a copy. `pubType`:
 * the types offered, the current key, and whether this organization may change it (its own publisher's record). Null:
 * the publication is not in Publications. A new publication's type is set once its Publications record is made.
 */
export type PubTypeField = { options: readonly { key: string; label: string }[]; current: string | null; editable: boolean } | null;

function PubTypeInput({ field }: { field: PubTypeField }) {
  const current = field?.current ? field.options.find((o) => o.key === field.current)?.label ?? field.current : null;
  return (
    <>
      <Label htmlFor="f-publicationType">Pub type</Label>
      <div className="mt-1">
        {field?.editable ? (
          <select id="f-publicationType" name="publicationType" defaultValue={field.current ?? ""} className="pc-control w-full">
            <option value="">Not set</option>
            {field.options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        ) : (
          <p id="f-publicationType" className="flex min-h-11 items-center text-sm">
            {field ? current ?? "Not set" : "Not in Publications yet"}
          </p>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">
        {field?.editable
          ? "Saved to its Publications record, so the wiki, websites, Reporting and the Promo Model all use it."
          : field
            ? "Set in Publications by the publisher's organization or PubCommand staff."
            : "PubCommand staff set it once the publication is in Publications."}
      </p>
    </>
  );
}

export function PublicationForm({ pub, categories, shared = false, pubType = null }: { pub?: Publication | null; categories: readonly CategoryOption[]; shared?: boolean; pubType?: PubTypeField }) {
  const values = pub ?? { status: "active", color: "#7f77dd", sortOrder: 0 };
  return (
    <form action={savePublication} className="max-w-4xl space-y-5">
      {pub ? <input type="hidden" name="publicationId" value={pub.id} /> : null}
      {shared ? <p className="text-xs text-muted">Name, Code and Pub type: shared with Publications (console). Edits here update the publication record everywhere.</p> : null}
      <FieldSections defs={PUBLICATION_FIELDS} values={values} categories={categories} extra={{ after: "categoryId", node: <PubTypeInput field={pubType} /> }} />
      <fieldset className="rounded-xl border border-line bg-white p-4">
        <legend className="px-1 text-sm font-semibold">Logos</legend>
        <LogoSlotsField
          light={pub?.logos.light ? imageUrl("pub-logo", pub.id, pub.updatedAt) : null}
          dark={pub?.logos.dark ? imageUrl("pub-logo-dark", pub.id, pub.updatedAt) : null}
        />
        <p className="mt-2 text-xs text-muted">Leave both empty to use the brand logo.</p>
      </fieldset>
      <fieldset className="rounded-xl border border-line bg-white p-4">
        <legend className="px-1 text-sm font-semibold">Cover image</legend>
        <ImageField name="cover" label="Cover image" src={pub?.hasCover ? imageUrl("pub-cover", pub.id, pub.updatedAt) : null} hint="Optional. Shown on wiki and funnel pages. Under 5 MB." />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{pub ? "Save publication" : "Add publication"}</Button>
        <Link href={pub ? `/settings/publication-setup/publications/${pub.id}` : "/settings/publication-setup"} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold">
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function EditorForm({ editor }: { editor?: Editor | null }) {
  const values = editor ?? { status: "active", sortOrder: 0 };
  return (
    <form action={saveEditor} className="max-w-4xl space-y-5">
      {editor ? <input type="hidden" name="editorId" value={editor.id} /> : null}
      <fieldset className="rounded-xl border border-line bg-white p-4">
        <legend className="px-1 text-sm font-semibold">Photo</legend>
        <ImageField name="photo" label="Headshot" round src={editor?.hasPhoto ? imageUrl("editor-photo", editor.id, editor.updatedAt) : null} hint="Square works best. PNG, JPG or WebP, under 3 MB." />
      </fieldset>
      <FieldSections defs={EDITOR_FIELDS} values={values} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{editor ? "Save editor" : "Add editor"}</Button>
        <Link href={editor ? `/settings/publication-setup/editors/${editor.id}` : "/settings/publication-setup/editors"} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold">
          Cancel
        </Link>
      </div>
    </form>
  );
}
