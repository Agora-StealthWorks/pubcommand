import { BrandLogo, OWNER_NAME } from "@/components/brand";
import { MCP_NAME } from "./mcp-brand";

/**
 * The top of the OAuth consent pages (org, app and admin hosts): the PubCommand logo, the connecting
 * app's icon when it registered a safe one (https, from dynamic client registration), and
 * "{app} wants to connect to the PubCommand MCP". The page's layout adds the "by Agora StealthWorks" footer.
 */
export function ConsentHeader({ appName, logoUri, eyebrow, logo = true }: { appName: string; logoUri: string | null; eyebrow?: string; logo?: boolean }) {
  return (
    <div>
      {logo ? (
        <div className="mb-5 flex items-center gap-3">
          <BrandLogo themed className="h-8 w-auto" />
          {logoUri ? (
            <>
              <span aria-hidden className="text-muted">
                ⇄
              </span>
              {/* The connecting app's own icon (https only, from its registration). */}
              <img src={logoUri} alt={appName} width={32} height={32} referrerPolicy="no-referrer" className="h-8 w-8 rounded-md border border-line object-contain" />
            </>
          ) : null}
        </div>
      ) : null}
      {eyebrow ? <p className="text-xs font-semibold uppercase tracking-wider text-muted">{eyebrow}</p> : null}
      <h1 className="mt-1 text-xl font-semibold">
        {appName} wants to connect to the {MCP_NAME}
      </h1>
      <p className="mt-1 text-xs text-muted">
        {MCP_NAME} by {OWNER_NAME}
      </p>
    </div>
  );
}
