import "@/features/brain/brain.css";
import { Button, Input } from "@pubcommand/ui";
import Link from "next/link";
import { AppHostBar } from "@/components/app-host-frame";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { listArticles, searchArticles, type ArticleSummary } from "@/features/platform-support/data";
import { appName, lastUpdatedLabel } from "@/features/platform-support/view";
import { KB_CATEGORIES } from "../../../../../../../modules/support/platform-kb";
import { supportReader } from "./guard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Platform Support" };

/** app.<root>/support: Platform Support, simple how-to tutorials for every app and feature. Any signed-in person. */
export default async function SupportHome({ searchParams }: { searchParams: Promise<{ q?: string; app?: string }> }) {
  const query = await searchParams;
  const { user, audiences } = await supportReader();
  const q = query.q?.trim().slice(0, 200) ?? "";
  const [articles, hits, userMenu] = await Promise.all([
    listArticles({ audiences }),
    q ? searchArticles(q, { audiences }, { limit: 12, gapSource: "reader" }) : Promise.resolve(null),
    loadUserMenu(user),
  ]);
  const app = query.app && articles.some((a) => a.moduleId === query.app) ? query.app : null;
  const shown = app ? articles.filter((a) => a.moduleId === app) : articles;
  const groups = [...KB_CATEGORIES, "Other"].map((category) => ({
    category,
    items: shown.filter((a) => (category === "Other" ? !(KB_CATEGORIES as readonly string[]).includes(a.category) : a.category === category)),
  }));
  const apps = [...new Map(articles.filter((a) => a.moduleId).map((a) => [a.moduleId as string, appName(a.moduleId) as string])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <>
    <AppHostBar userMenu={userMenu} />
    <main data-surface="app" className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      <h1 className="text-3xl font-semibold">Platform Support</h1>
      <p className="mt-1 text-sm text-muted">Short, simple guides for every part of PubCommand. Search, or pick an app.</p>

      <form method="get" action="/support" className="mt-5 flex flex-wrap gap-2" role="search">
        <label htmlFor="support-q" className="sr-only">Search the guides</label>
        <Input
          id="support-q"
          name="q"
          defaultValue={q}
          placeholder="What do you want to do? e.g. make a form, share a funnel"
          className="min-w-0 flex-1 text-base sm:text-sm"
        />
        <Button type="submit">Search</Button>
      </form>

      {hits ? (
        <section className="mt-6" aria-label="Search results">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{hits.length ? `Results for “${q}”` : `Nothing found for “${q}”`}</h2>
          {hits.length ? (
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
              {hits.map((hit) => (
                <li key={hit.slug}>
                  <Link href={`/support/${hit.slug}`} className="block px-4 py-3 hover:bg-canvas">
                    <span className="font-semibold">{hit.title}</span>
                    {hit.moduleId ? <span className="ml-2 text-xs text-muted">{appName(hit.moduleId)}</span> : null}
                    <span className="mt-0.5 block text-sm text-muted">{hit.snippet}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">We do not have a guide for that yet. We have noted the question. Try other words, browse below, or ask your organization admin.</p>
          )}
        </section>
      ) : null}

      {apps.length ? (
        <nav className="mt-6 flex flex-wrap gap-2" aria-label="Filter by app or feature">
          <Link href="/support" className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${app ? "border-line bg-white" : "border-accent bg-[#eef2ff] font-semibold"}`}>All</Link>
          {apps.map(([id, name]) => (
            <Link key={id} href={`/support?app=${encodeURIComponent(id)}`} className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${app === id ? "border-accent bg-[#eef2ff] font-semibold" : "border-line bg-white"}`}>
              {name}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="mt-6 space-y-6">
        {groups
          .filter((group) => group.items.length)
          .map((group) => (
            <section key={group.category}>
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{group.category}</h2>
              <ArticleGrid items={group.items} />
            </section>
          ))}
        {articles.length === 0 ? <p className="rounded-lg border border-line bg-white p-6 text-sm text-muted">The guides are being loaded. Check back in a minute.</p> : null}
      </div>
    </main>
    </>
  );
}

function ArticleGrid({ items }: { items: ArticleSummary[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {items.map((article) => (
        <li key={article.slug} className="min-w-0">
          <Link href={`/support/${article.slug}`} className="block h-full rounded-lg border border-line bg-white p-4 hover:border-accent">
            <span className="font-semibold">{article.title}</span>
            <span className="mt-1 block text-sm text-muted">{article.summary}</span>
            <span className="mt-2 block text-xs text-muted">{lastUpdatedLabel(article.updatedAt)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
