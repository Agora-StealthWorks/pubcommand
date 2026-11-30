import { Button, Input, Label, Textarea } from "@pubcommand/ui";
import Link from "next/link";
import type { PromoBreakdown } from "../view-types";
import type { PromoFormAction } from "./data";

type Row = { label: string; value: string | null; wide?: boolean };

function rows(b: PromoBreakdown): Row[] {
  const teased = b.teased
    ? [b.teased.what, b.teased.guess ? `best guess: ${b.teased.guess}` : null, b.teased.confidence ? `${b.teased.confidence} confidence` : null].filter(Boolean).join(" · ")
    : null;
  return [
    { label: "What it's about", value: b.about, wide: true },
    { label: "Big idea", value: b.bigIdea, wide: true },
    { label: "Mechanism", value: b.mechanism },
    { label: "Expert", value: b.expert },
    { label: "Product", value: b.product },
    { label: "Price", value: b.price },
    { label: "Payment", value: b.payment },
    { label: "Premiums", value: b.premiums.length ? b.premiums.join(" · ") : null },
    { label: "Guarantee", value: b.guarantee },
    { label: "Urgency", value: b.urgency },
    { label: "Teased", value: teased, wide: true },
  ];
}

/** "What this promo is": the spec list, an edit form, or the empty state before the first review. */
export function BreakdownCard({
  breakdown,
  promoId,
  versionId,
  editing,
  writable,
  editHref,
  cancelHref,
  action,
}: {
  breakdown: PromoBreakdown | null;
  promoId: string;
  versionId: string | null;
  editing: boolean;
  writable: boolean;
  editHref: string;
  cancelHref: string;
  action: PromoFormAction;
}) {
  if (editing && writable) return <BreakdownForm breakdown={breakdown} promoId={promoId} versionId={versionId} cancelHref={cancelHref} action={action} />;
  return (
    <section className="rounded-lg border border-line bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-semibold">What this promo is</h2>
        {writable && breakdown ? (
          <Link href={editHref} className="text-sm font-semibold text-accent hover:underline">
            Edit
          </Link>
        ) : null}
      </div>
      {breakdown ? (
        <>
          <dl className="mt-2 grid grid-cols-2 gap-x-4">
            {rows(breakdown).map((row) => (
              <div key={row.label} className={`border-b border-line py-2.5 ${row.wide ? "col-span-2" : "col-span-2 sm:col-span-1"}`}>
                <dt className="text-xs font-medium text-muted">{row.label}</dt>
                <dd className={`pc-break mt-0.5 text-sm ${row.value ? "" : "text-muted"}`}>{row.value ?? "Not found"}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted">
            {breakdown.editedByStaff ? "Corrected by staff; the review pass no longer overwrites it." : "Written from the copy by the review pass; staff can correct it."}
          </p>
        </>
      ) : (
        <div className="mt-2 space-y-2 text-sm text-muted">
          <p>No breakdown yet. It is written by the review pass once the copy has been read.</p>
          {writable ? (
            <Link href={editHref} className="inline-block font-semibold text-accent hover:underline">
              Fill it in by hand
            </Link>
          ) : null}
        </div>
      )}
    </section>
  );
}

function Field({ name, label, value, multiline }: { name: string; label: string; value: string | null | undefined; multiline?: boolean }) {
  return (
    <div>
      <Label htmlFor={`bd-${name}`}>{label}</Label>
      {multiline ? <Textarea id={`bd-${name}`} name={name} rows={3} defaultValue={value ?? ""} maxLength={2000} /> : <Input id={`bd-${name}`} name={name} defaultValue={value ?? ""} maxLength={500} />}
    </div>
  );
}

function BreakdownForm({ breakdown: b, promoId, versionId, cancelHref, action }: { breakdown: PromoBreakdown | null; promoId: string; versionId: string | null; cancelHref: string; action: PromoFormAction }) {
  return (
    <form action={action} className="space-y-4 rounded-lg border border-line bg-white p-4 sm:p-5">
      <input type="hidden" name="promoId" value={promoId} />
      <input type="hidden" name="versionId" value={versionId ?? ""} />
      <div>
        <h2 className="font-semibold">Edit what this promo is</h2>
        <p className="mt-1 text-sm text-muted">Your corrections are kept: the review pass won't overwrite them.</p>
      </div>
      <Field name="about" label="What it's about" value={b?.about} multiline />
      <Field name="bigIdea" label="Big idea" value={b?.bigIdea} multiline />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="mechanism" label="Mechanism" value={b?.mechanism} />
        <Field name="expert" label="Expert" value={b?.expert} />
        <Field name="product" label="Product" value={b?.product} />
        <Field name="price" label="Price" value={b?.price} />
        <Field name="payment" label="Payment" value={b?.payment} />
        <Field name="guarantee" label="Guarantee" value={b?.guarantee} />
        <Field name="urgency" label="Urgency" value={b?.urgency} />
      </div>
      <div>
        <Label htmlFor="bd-premiums">Premiums (one per line)</Label>
        <Textarea id="bd-premiums" name="premiums" rows={3} defaultValue={b?.premiums.join("\n") ?? ""} maxLength={2000} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_160px]">
        <Field name="teasedWhat" label="Teased" value={b?.teased?.what} />
        <Field name="teasedGuess" label="Best guess" value={b?.teased?.guess} />
        <div>
          <Label htmlFor="bd-teasedConfidence">Confidence</Label>
          <select id="bd-teasedConfidence" name="teasedConfidence" className="pc-control" defaultValue={b?.teased?.confidence ?? ""}>
            <option value="">—</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Save breakdown</Button>
        <Link href={cancelHref} className="inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3.5 text-sm font-semibold hover:bg-canvas">
          Cancel
        </Link>
      </div>
    </form>
  );
}
