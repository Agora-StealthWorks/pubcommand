import { notFound } from "next/navigation";
import { Denied } from "@/components/ui";
import { copyToolsContext } from "@/features/copy-tools/context";
import { CopyToolsTabs } from "@/features/copy-tools/tabs";

export default async function CopyToolsLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const context = await copyToolsContext(slug);
  if (!context.ok) {
    if (context.status === 404) notFound();
    return <Denied title={context.error} />;
  }
  const { viewer } = context;
  return (
    <div className="mx-auto min-w-0 max-w-6xl">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Copy tools</h1>
        <p className="text-sm text-muted">Big ideas, copy platforms and research for {viewer.brand.name} promos.</p>
      </div>
      <CopyToolsTabs research={viewer.canResearch} settings={viewer.canSettings} />
      {children}
    </div>
  );
}
