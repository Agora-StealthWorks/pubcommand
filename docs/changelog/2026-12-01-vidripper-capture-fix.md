---
title: "VidRipper extension: page captures arrive in one piece"
date: 2026-12-01
summary: Capturing a page's video from the PubCommand Extension works again, including on large, high-resolution screens. No extension update is needed.
apps: [vidripper, extension]
---

- Cause: the page screenshot made the capture several MB. With Node.js middleware, Next.js 15.5 swaps the request body for its buffered copy without waiting for the upload to finish (`next-server.js` calls `body.finalize()` unawaited). A route that starts before a slow upload ends (the capture route first checks the key in the database) read a cut-up body, so the server answered "Send JSON." (earlier "Pick the organization and brand in the extension."). Small bodies, like a pasted link, were not affected.
- Fix: the middleware matcher skips `/api/extension/*` (those routes use a Bearer key and need nothing middleware sets).
- The capture route reads the body once as text (`features/extension/body.ts`). A body that does not parse now answers "The capture arrived incomplete (N bytes). Try again, or paste the page link instead." The declared content-length and the bytes received are logged, never the content.
