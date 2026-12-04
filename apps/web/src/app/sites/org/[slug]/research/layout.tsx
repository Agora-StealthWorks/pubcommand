import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { copyToolsContext } from "@/features/copy-tools/context";
import { CopyToolsHeader, CopyToolsTabs } from "@/features/copy-tools/tabs";
import { researchContext } from "@/features/research/context";

export default async function ResearchLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const context = await researchContext(slug);
  if (!context.ok) {
    if (context.status === 404) notFound();
    return <Denied title={context.error} />;
  }
  // Research Extractor sits under Copy tools: its pages carry the Copy tools tabs when the person can open Copy tools.
  const copy = await copyToolsContext(slug);
  return (
    <div className="mx-auto max-w-6xl">
      {copy.ok ? (
        <>
          <CopyToolsHeader brandName={copy.viewer.brand.name} />
          <CopyToolsTabs research settings={copy.viewer.canSettings} />
        </>
      ) : null}
      {children}
    </div>
  );
}
