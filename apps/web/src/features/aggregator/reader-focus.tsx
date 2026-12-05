"use client";

import { useEffect, useRef } from "react";

/**
 * On a phone (below the `lg` breakpoint) the article list is hidden while an article is open, so bring the reader to
 * the top of the screen when it opens or changes. On a wide screen it sits beside the list and nothing moves.
 */
export function ReaderFocus({ articleId }: { articleId: string }) {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!window.matchMedia("(max-width: 1023px)").matches) return;
    marker.current?.closest("aside")?.scrollIntoView({ block: "start" });
  }, [articleId]);
  return <span ref={marker} hidden />;
}
