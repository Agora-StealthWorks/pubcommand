import { hasFullPlatformAccess } from "@pubcommand/core";
import { moduleRegistry } from "@pubcommand/modules";
import { Button } from "@pubcommand/ui";
import Link from "next/link";
import { Denied, Flash, PageHeader } from "@/components/ui";
import { createArticleAction } from "@/features/platform-support/actions";
import { listAudiences } from "@/features/platform-support/data";
import { readSession, readStaff } from "@/lib/auth";
import { KB_CATEGORIES, appFeatureOptions } from "../../../../../../../../../modules/support/platform-kb";

export const dynamic = "force-dynamic";
export const metadata = { title: "New tutorial" };

const input = "mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-base sm:text-sm";

/** Console → Support → New tutorial (super admins): publish a guide written here, live at once. */
export default async function NewSupportArticlePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const staff = auth.user ? await readStaff(auth.user.id) : null;
  if (!staff || !hasFullPlatformAccess(staff.role)) return <Denied title="Only super admins can write Platform Support tutorials" />;
  const audiences = (await listAudiences()).filter((audience) => !audience.archivedAt);
  const options = appFeatureOptions(moduleRegistry.all());

  return (
    <div className="space-y-5">
      <Link href="/support" className="text-sm font-semibold text-accent">← Platform Support</Link>
      <PageHeader title="New tutorial" description="Live as soon as you publish it, for the audience you choose. It has no repository file, so the nightly sync keeps it." />
      <Flash error={query.error} />
      <form action={createArticleAction} className="space-y-3 rounded-xl border border-line bg-white p-5">
        <label className="block text-sm font-medium" htmlFor="n-title">
          Title
          <input id="n-title" name="title" maxLength={200} required className={input} />
        </label>
        <label className="block text-sm font-medium" htmlFor="n-slug">
          Link name (lowercase words joined by hyphens, e.g. exporting-form-results)
          <input id="n-slug" name="slug" maxLength={80} required pattern="[a-z0-9]+(-[a-z0-9]+)*" className={input} />
        </label>
        <label className="block text-sm font-medium" htmlFor="n-summary">
          Summary (one plain sentence)
          <input id="n-summary" name="summary" maxLength={400} required className={input} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm font-medium" htmlFor="n-app">
            App / feature
            <select id="n-app" name="app" defaultValue="" className={input}>
              <option value="">None (general)</option>
              <optgroup label="Apps">
                {options.filter((o) => o.kind === "app").map((o) => (
                  <option key={o.key} value={o.key}>{o.name}</option>
                ))}
              </optgroup>
              <optgroup label="Features">
                {options.filter((o) => o.kind === "feature").map((o) => (
                  <option key={o.key} value={o.key}>{o.name}</option>
                ))}
              </optgroup>
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="n-category">
            Section
            <select id="n-category" name="category" defaultValue="Apps" className={input}>
              {KB_CATEGORIES.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="n-audience">
            Audience (who can read it)
            <select id="n-audience" name="audience" defaultValue="platform-wide" className={input}>
              {audiences.map((audience) => (
                <option key={audience.slug} value={audience.slug}>{audience.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium" htmlFor="n-order">
            Order in its section
            <input id="n-order" name="order" type="number" defaultValue={100} className={input} />
          </label>
        </div>
        <label className="block text-sm font-medium" htmlFor="n-body">
          Tutorial (Markdown)
          <textarea id="n-body" name="body" rows={18} required className="mt-1 block w-full rounded-md border border-line px-3 py-2 font-mono text-sm" />
        </label>
        <Button type="submit">Publish</Button>
      </form>
    </div>
  );
}
