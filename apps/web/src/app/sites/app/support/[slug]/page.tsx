import "@/features/brain/brain.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandLogo } from "@/components/brand";
import { getArticle, listArticles } from "@/features/platform-support/data";
import { ArticleBody, appName } from "@/features/platform-support/view";
import { supportReader } from "../guard";

export const dynamic = "force-dynamic";

/** One PubCommand Support tutorial. */
export default async function SupportArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { audiences, home } = await supportReader();
  const article = await getArticle(slug, { audiences });
  if (!article) notFound();
  const related = (await listArticles({ audiences })).filter((a) => a.slug !== article.slug && (article.moduleId ? a.moduleId === article.moduleId : a.category === article.category)).slice(0, 4);
  const app = appName(article.moduleId);

  return (
    <main data-surface="app" className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a href={home} aria-label="PubCommand home">
          <BrandLogo className="h-8 w-auto" />
        </a>
        <Link href="/support" className="text-sm font-semibold text-accent">All guides</Link>
      </div>
      <nav className="mt-6 text-sm text-muted" aria-label="Breadcrumb">
        <Link href="/support" className="hover:underline">Support</Link>
        <span aria-hidden> / </span>
        {article.moduleId ? <Link href={`/support?app=${encodeURIComponent(article.moduleId)}`} className="hover:underline">{app}</Link> : <span>{article.category}</span>}
      </nav>
      <h1 className="mt-2 break-words text-3xl font-semibold">{article.title}</h1>
      <p className="mt-2 text-base text-muted">{article.summary}</p>
      <article className="mt-6 rounded-xl border border-line bg-white p-5 sm:p-6">
        <ArticleBody body={article.body} />
      </article>
      {related.length ? (
        <section className="mt-8">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Related guides</h2>
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
            {related.map((item) => (
              <li key={item.slug}>
                <Link href={`/support/${item.slug}`} className="block px-4 py-3 hover:bg-canvas">
                  <span className="font-medium">{item.title}</span>
                  <span className="block text-sm text-muted">{item.summary}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="mt-8 text-sm text-muted">
        Still stuck? Ask your organization admin, or <Link href="/support" className="font-semibold text-accent">search the guides</Link> with other words.
      </p>
    </main>
  );
}
