import Link from "next/link";
import { notFound } from "next/navigation";
import { Denied, Flash } from "@/components/ui";
import { PublicationForm } from "@/features/pubsetup/forms";
import { pubsetupPage } from "@/features/pubsetup/guard";
import { getCategories, getPublication } from "@/features/pubsetup/read";
import { registryPublicationIdOf } from "@/features/ispy/setup-sync";
import { typeLabel } from "@/features/publication-types/core";
import { loadPublicationTypes, typesOfSetupRecords } from "@/features/publication-types/store";

export default async function EditPublicationPage({ params, searchParams }: { params: Promise<{ slug: string; publicationId: string }>; searchParams: Promise<{ error?: string }> }) {
  const { slug, publicationId } = await params;
  const query = await searchParams;
  const access = await pubsetupPage(slug);
  if (access.kind === "missing") notFound();
  if (access.kind === "denied") return <Denied title={access.title} />;
  const pub = await getPublication(access.ctx.resolved.id, access.ctx.brand.id, publicationId);
  if (!pub || pub.id !== publicationId) notFound();
  const [typeKey, types] = await Promise.all([typesOfSetupRecords([pub.id]).then((m) => m.get(pub.id) ?? null), loadPublicationTypes()]);
  return (
    <div>
      <Link href={`/settings/publication-setup/publications/${pub.id}`} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink">
        ← {pub.name}
      </Link>
      <h2 className="mb-4 text-lg font-semibold">Edit {pub.name}</h2>
      <Flash error={query.error} />
      <PublicationForm pub={pub} categories={await getCategories(access.ctx.resolved.id, access.ctx.brand.id)} shared={Boolean(await registryPublicationIdOf(pub.id).catch(() => null))} publicationType={typeKey ? typeLabel(types, typeKey) : null} />
    </div>
  );
}
