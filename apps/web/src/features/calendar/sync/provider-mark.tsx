import type { SyncProvider } from "../../../../../../modules/editorial/sync-providers";

/** The small "M" / "G" mark next to Microsoft 365 and Google, the same on the Sync page and the Calendar's Sync panel. */
export function ProviderMark({ provider }: { provider: SyncProvider }) {
  return provider === "microsoft" ? (
    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded bg-[#0078d4] text-[11px] font-bold text-white">
      M
    </span>
  ) : (
    <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded border border-line bg-white text-[11px] font-extrabold text-[#4285f4]">
      G
    </span>
  );
}
