import Link from "next/link";
import { contrastInk, STAGE_COLORS, STAGE_LABELS, type StageKey } from "../../../../../modules/editorial/stages";

export function PubChip({ code, color }: { code: string; color?: string | null }) {
  const bg = color || STAGE_COLORS.issue;
  return (
    <span className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide" style={{ background: bg, color: contrastInk(bg) }}>
      {code}
    </span>
  );
}

export function StageDot({ stage }: { stage: StageKey | "issue" }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: STAGE_COLORS[stage] }} aria-hidden />;
}

export function StageNow({ stage }: { stage: StageKey | null }) {
  if (!stage) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: `${STAGE_COLORS[stage]}1a`, color: STAGE_COLORS[stage] }}>
      <StageDot stage={stage} />
      {STAGE_LABELS[stage]} now
    </span>
  );
}

export function StageLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      {(["pre", "event", "post", "issue"] as const).map((key) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <StageDot stage={key} />
          {key === "issue" ? "Editorial issue" : STAGE_LABELS[key]}
        </span>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block min-w-0">
      <span className="text-sm font-medium text-ink">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint ? <span className="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white px-3 py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export function LinkButton({ href, children, primary }: { href: string; children: React.ReactNode; primary?: boolean }) {
  return (
    <Link
      href={href}
      className={
        primary
          ? "inline-flex min-h-11 items-center rounded-md bg-accent px-3 text-sm font-semibold text-white"
          : "inline-flex min-h-11 items-center rounded-md border border-line bg-white px-3 text-sm font-semibold hover:bg-canvas"
      }
    >
      {children}
    </Link>
  );
}

export function ExternalLink({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="break-words [overflow-wrap:anywhere] font-medium text-accent hover:underline">
      {children}
    </a>
  );
}

export function money(n: number | null | undefined): string {
  return n == null ? "—" : `$${n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`;
}

export function count(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("en-US");
}

export function pct(ratio: number | null | undefined): string {
  return ratio == null ? "—" : `${(ratio * 100).toFixed(2)}%`;
}

export function PromoSelect({ promos, value, name = "promoProjectId", label = "Promo project", hint }: { promos: { id: string; name: string; stage: string }[]; value?: string | null; name?: string; label?: string; hint?: string }) {
  return (
    <Field label={label} hint={hint ?? (promos.length ? undefined : "No promo projects yet. Add them under Promo projects.")}>
      <select name={name} className="pc-control w-full" defaultValue={value ?? ""}>
        <option value="">None</option>
        {promos.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.stage}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function OptionSelect({ name, options, value, label }: { name: string; options: string[]; value?: string | null; label: string }) {
  const list = value && !options.includes(value) ? [...options, value] : options;
  return (
    <Field label={label}>
      <select name={name} className="pc-control w-full" defaultValue={value ?? list[0] ?? ""}>
        {list.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </Field>
  );
}

/** A linked calendar promo with its pipeline stage. */
export function PromoLine({ promo, stage = true }: { promo: { id: string; name: string; stage?: string } | null; stage?: boolean }) {
  if (!promo) return <span>—</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Link href={`/editorial/promos/${promo.id}`} className="break-words [overflow-wrap:anywhere] font-medium text-accent hover:underline">
        {promo.name}
      </Link>
      {stage && promo.stage ? <span className="rounded-full bg-[#fde8f2] px-2 py-0.5 text-xs font-semibold text-[#8a1155]">{promo.stage}</span> : null}
    </span>
  );
}

/** Analytics and What's Working when the person cannot open Reporting (its email sends are the only source). */
export function NoSendData({ reason, fix }: { reason: string; fix: "brand" | "access" }) {
  return (
    <div className="max-w-2xl rounded-xl border border-line bg-white p-5 text-sm">
      <p className="font-semibold">Editorial stats come from the email sends in Reporting.</p>
      <p className="mt-1 text-muted">
        {reason}{" "}
        {fix === "brand"
          ? "The brand type (finance or health) is set in organization Settings → Brands."
          : "Ask an admin for access to Reporting to see send stats here."}
      </p>
    </div>
  );
}

/** The List's chip for an issue with sends from Reporting: weighted open and click rates. */
export function SendStatsChip({ stats }: { stats: { mailed: number; openRate: number | null; clickRate: number | null } | null | undefined }) {
  if (!stats || !stats.mailed) return null;
  const rate = (v: number | null) => (v == null ? "—" : `${(v * 100).toFixed(1)}%`);
  return (
    <span className="inline-flex shrink-0 items-center rounded bg-[#ecfdf3] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#067647]" title="Send stats from Reporting: open rate and click rate of this issue's sends">
      {rate(stats.openRate)} open · {rate(stats.clickRate)} click
    </span>
  );
}

/** Mini-Blog post stats on a Calendar issue (views and CTR from the Mini-Blog stat engine). */
export function PostStatsChip({ stats }: { stats: { views: number; ctr: number | null } | null }) {
  if (!stats) return null;
  const ctr = stats.ctr == null ? "—" : `${(stats.ctr * 100).toFixed(1)}%`;
  return (
    <span className="inline-flex shrink-0 items-center rounded bg-[#eef4ff] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1e3a8a]" title="Mini-Blog post: page views and click-through rate (unique clickers ÷ unique views)">
      {stats.views.toLocaleString("en-US")} views · {ctr} CTR
    </span>
  );
}

/** Small labels for an item's content restrictions ("Unlimited", "Pro"). */
export function RestrictionLabels({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <>
      {names.map((name) => (
        <span key={name} className="inline-flex shrink-0 items-center rounded bg-[#f2f4f7] px-1.5 py-0.5 text-[11px] font-semibold text-[#344054]" title="Content restriction">
          {name}
        </span>
      ))}
    </>
  );
}

/**
 * The "Content restriction" multi-select: one tick box per live entry of the brand's list, plus any removed entry the
 * item already has (marked removed). Posts `restrictionIds` and `restrictionsField` (so a save without the picker
 * keeps the item's restrictions).
 */
export function RestrictionPicker({
  restrictions,
  chosen = [],
  compact = false,
}: {
  restrictions: { id: string; name: string; sortOrder: number; deletedAt: Date | null }[];
  chosen?: string[];
  compact?: boolean;
}) {
  const shown = restrictions
    .filter((r) => !r.deletedAt || chosen.includes(r.id))
    .sort((a, b) => Number(Boolean(a.deletedAt)) - Number(Boolean(b.deletedAt)) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return (
    <fieldset className="min-w-0">
      <input type="hidden" name="restrictionsField" value="1" />
      <legend className={compact ? "sr-only" : "text-sm font-medium text-ink"}>Content restriction</legend>
      <div className={`${compact ? "" : "mt-1 "}flex flex-wrap gap-2`}>
        {shown.length ? (
          shown.map((r) => (
            <label key={r.id} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line bg-white px-3 text-sm has-[:checked]:border-accent has-[:checked]:bg-[#eef4ff]">
              <input type="checkbox" name="restrictionIds" value={r.id} defaultChecked={chosen.includes(r.id)} className="h-4 w-4" />
              {r.name}
              {r.deletedAt ? <span className="text-xs text-muted">(removed)</span> : null}
            </label>
          ))
        ) : (
          <span className="text-sm text-muted">None set up. Add them in Settings → Calendar.</span>
        )}
      </div>
      {compact ? null : <span className="mt-1 block text-xs text-muted">Tick all that apply (both Unlimited and Pro means it is for both).</span>}
    </fieldset>
  );
}
