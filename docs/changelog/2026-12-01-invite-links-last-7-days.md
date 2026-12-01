---
title: Invite links last 7 days and survive email scanners
date: 2026-12-01
summary: Invite emails now stay good for 7 days instead of 20 minutes. Clicking the link shows a Continue button, so company email security tools that check links can no longer use up an invite before the person opens it.
apps: [account, settings, console]
---

- Invites (organization Settings → Users, console Organizations, console Staff) issue a new `invite` purpose token with a 7-day lifetime. A newer invite voids the person's older unused invite. "Email me a link" sign-in links stay at 20 minutes.
- `GET /api/auth/magic-link/verify` no longer uses the token. It checks it and returns a small **Continue** page; `POST` to the same address (same origin only) uses the token, starts the session and sends people without a password to Your account to set one.
- Cause: invites used the 20-minute sign-in token, and corporate email scanners (Microsoft Safe Links, Mimecast, Proofpoint) open links on delivery, which used the token up, so the person saw "That sign-in link is invalid or expired."
- Invite email copy now says the link "stays good for 7 days".
