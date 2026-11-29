import { EXTENSION_NAME, EXTENSION_VERSION } from "@/features/extension/package";

/**
 * Everything people can download from PubCommand, listed on app.<root>/downloads (user menu →
 * Downloads). Add an item here when a new download ships; the page needs no other change.
 */
export type DownloadItem = {
  key: string;
  name: string;
  icon: string;
  description: string;
  /** Version shown next to the name. */
  version?: string;
  /** Platforms it runs on, e.g. "Chrome". */
  platform: string;
  /** The page that explains how to install it (on the app host). */
  href: string;
  /** A direct file link, when there is one. */
  downloadHref?: string;
  downloadLabel?: string;
};

export function downloadItems(): DownloadItem[] {
  return [
    {
      key: "extension",
      name: EXTENSION_NAME,
      icon: "🧩",
      description: "PubCommand in Chrome. Sign in once and work in any of your organizations. Today it runs VidRipper: capture a promo video, its page and headline from the page you are on.",
      version: EXTENSION_VERSION,
      platform: "Chrome (and Chromium browsers)",
      href: "/extension",
      downloadHref: "/api/extension/download",
      downloadLabel: "Download .zip",
    },
  ];
}
