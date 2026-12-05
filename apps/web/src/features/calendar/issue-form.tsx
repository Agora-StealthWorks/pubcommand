import { Button, Input, Textarea } from "@pubcommand/ui";
import { ITEM_TYPES, ITEM_TYPE_LABELS, itemTypeOf } from "../../../../../modules/editorial/categories";
import type { LoadedIssue, PublicationView } from "./data";
import type { FormExtras } from "./options";
import { IssueListSelect, IssuePublicationScope, IssuePublicationSelect } from "./issue-publication-list";
import { setupPublicationLabel } from "./registry-links-core";
import { IssuePeoplePickers, issueListChoices } from "./registry-pickers";
import { Field, OptionSelect, PromoSelect, RestrictionPicker } from "./ui";

export function IssueForm({
  action,
  publications,
  loaded,
  defaults,
  extras,
}: {
  action: (formData: FormData) => Promise<void>;
  publications: PublicationView[];
  loaded?: LoadedIssue;
  defaults?: { publicationCode?: string; mailDate?: string; issueType?: string; promoProjectId?: string };
  extras: FormExtras;
}) {
  const i = loaded?.issue;
  const pubs = publications.filter((p) => p.active || p.code === i?.publicationCode);
  const initialCode = i?.publicationCode ?? defaults?.publicationCode ?? pubs[0]?.code ?? "";
  return (
    <form action={action} className="space-y-5">
      {i ? <input type="hidden" name="issueId" value={i.id} /> : null}
      <IssuePublicationScope initialCode={initialCode}>
      <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <Field label="Title / topic">
          <Input name="title" required maxLength={200} defaultValue={i?.title ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <IssuePublicationSelect publications={pubs.map((p) => ({ id: p.id, code: p.code, label: setupPublicationLabel(p) }))} emptyLabel="Add a publication in Publication Setup" />
          <Field label="Mail date">
            <input type="date" name="mailDate" className="pc-control w-full" defaultValue={loaded?.mailDate ?? defaults?.mailDate ?? ""} />
          </Field>
          <OptionSelect name="status" label="Status" options={extras.options["issue.status"]} value={i?.status ?? (extras.options["issue.status"].includes("Planned") ? "Planned" : undefined)} />
          <Field label="Type" hint="Issues, updates and livestreams fill the matching slot in the Editorial Calendar.">
            <select name="issueType" className="pc-control w-full" defaultValue={itemTypeOf(i?.issueType ?? defaults?.issueType)}>
              {ITEM_TYPES.map((c) => (
                <option key={c} value={c}>
                  {ITEM_TYPE_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <RestrictionPicker restrictions={extras.restrictions} chosen={loaded?.restrictionIds ?? []} />
        <div className="grid gap-4 sm:grid-cols-2">
          <IssuePeoplePickers registry={extras.registry} guru={loaded?.guru ?? null} writer={i?.writer ?? null} unreviewed={Boolean(i && !i.linksReviewedAt)} />
          <IssueListSelect choices={issueListChoices(extras.registry, pubs, loaded?.list ?? null)} initialListId={i?.listId ?? null} />
          <Field label="Offer">
            <Input name="offer" maxLength={300} defaultValue={i?.offer ?? ""} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <PromoSelect promos={extras.promos} value={i?.promoProjectId ?? defaults?.promoProjectId} />
          {extras.tickers ? (
            <Field label="Tickers mentioned" hint="Separate with commas, e.g. NVDA, AAPL. Prices come from market data.">
              <Input name="tickers" maxLength={400} defaultValue={i?.tickers.join(", ") ?? ""} />
            </Field>
          ) : (
            <input type="hidden" name="tickers" value={i?.tickers.join(", ") ?? ""} />
          )}
        </div>
        <Field label="Subject lines" hint="One per line. Used to tell two same-day sends apart when stats are imported.">
          <Textarea name="subjectLines" rows={3} defaultValue={i?.subjectLines.join("\n") ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Web version link">
            <Input name="websiteLink" type="url" inputMode="url" defaultValue={i?.websiteLink ?? ""} />
          </Field>
          <Field label="Call-to-action link">
            <Input name="ctaLink" type="url" inputMode="url" defaultValue={i?.ctaLink ?? ""} />
          </Field>
        </div>
      </section>
      </IssuePublicationScope>
      <section className="space-y-4 rounded-xl border border-line bg-white p-4 sm:p-5">
        <Field label="Body or outline">
          <Textarea name="body" rows={10} defaultValue={i?.body ?? ""} />
        </Field>
        <Field label="Notes">
          <Textarea name="notes" rows={4} defaultValue={i?.notes ?? ""} />
        </Field>
      </section>
      <Button type="submit" className="w-full sm:w-auto">
        {i ? "Save" : "Save issue"}
      </Button>
    </form>
  );
}
