---
title: "Staff connect assistants through the same PubCommand MCP address"
date: 2026-12-03
summary: "PubCommand staff can now connect Claude, ChatGPT or GrokBot through the same address everyone uses. The sign-in screen offers them a staff option instead of saying they belong to no organization."
apps: [ai-agents, console]
---

The app host's OAuth login (`app.<root>/agents/connect`) shows **Connect as a platform agent (all organizations)** to
full-access platform staff (`canConnectPlatformAgent`). It forwards the same OAuth request to the console's consent page
(`admin.<root>/agents/connect`, staff session and 2FA checked, platform level picked), which issues the code.

The app host now serves console-workspace tokens and grants as platform agents, but only for agents whose scope is
`platform`. This covers MCP (`appHostOrganization` in `features/agents/context.ts`) and the token and revoke endpoints
(`organizationOfGrant` in `features/agents/oauth.ts`). Organization agents are unchanged.

Before this, a super admin without organization memberships saw "You are not a member of any organization yet" on that
screen. Tests: `features/agents/app-host-platform.test.ts`.
