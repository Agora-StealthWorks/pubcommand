import type { PromoAnalyzerBlock } from "./promo-analyzer-access";

/** Why the viewer can't send to Promo Analyzer here, and a link to turn it on when they can (promoAnalyzerBlock). */
export function PromoAnalyzerBlockedNotice({ block, className = "text-sm" }: { block: PromoAnalyzerBlock; className?: string }) {
  return (
    <p className={`${className} text-muted`}>
      {block.message}
      {block.fix ? (
        <>
          {" "}
          <a href={block.fix.href} className="text-accent underline">
            {block.fix.label}
          </a>
        </>
      ) : null}
    </p>
  );
}
