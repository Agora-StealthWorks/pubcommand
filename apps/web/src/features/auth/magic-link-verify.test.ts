import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { rawPrisma } from "@pubcommand/db";
import { GET as openLink, POST as continueLink } from "@/app/api/auth/magic-link/verify/route";
import type * as auth from "@/lib/auth";
import { checkPasswordReset, consumePasswordReset, createInviteLink, issuePasswordReset, refusedMagicLink, verifyMagicLink } from "@/lib/auth";

// The signed-in user is normally read from the session cookie, which needs a request scope.
const signedIn = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof auth>()),
  signedInUserId: async () => signedIn.userId,
}));

/**
 * Invite links clicked twice. A double click on Continue (or opening the email again) used to
 * show "invalid or expired" even though the first click had signed the person in. Steps that set
 * a session cookie need a request scope, so the sign-in itself is done with verifyMagicLink.
 */

process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/pubcommand";
process.env.AUTH_SECRET ??= "local-dev-secret-at-least-16-chars";

const db = rawPrisma();
const suffix = randomBytes(4).toString("hex");
let userId = "";
const base = "http://app.localhost:3000/api/auth/magic-link/verify";

function continueClick(token: string) {
  const body = new FormData();
  body.set("token", token);
  return continueLink(new Request(base, { method: "POST", body, headers: { host: "app.localhost:3000", origin: "http://app.localhost:3000", "sec-fetch-site": "same-origin" } }));
}

function errorOf(response: Response): string {
  return new URL(response.headers.get("location") ?? "", "http://x").searchParams.get("error") ?? "";
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy --schema prisma/schema", { cwd: new URL("../../../../../packages/db", import.meta.url).pathname, env: process.env, stdio: "ignore" });
  userId = (await db.user.create({ data: { email: `double-click-${suffix}@example.com` } })).id;
});

afterAll(async () => {
  if (userId) await db.user.delete({ where: { id: userId } });
  await db.$disconnect();
});

describe("invite links clicked twice", () => {
  it("the Continue button turns itself off after the first click", async () => {
    const invite = await createInviteLink(userId);
    const page = await (await openLink(new Request(`${base}?token=${invite.token}`, { headers: { host: "app.localhost:3000" } }))).text();
    expect(page).toContain("b.disabled=true");
    expect(page).toContain("Signing you in");
  });

  it("a used invite says it was used, not invalid, on a second click and on reopening the email", async () => {
    const invite = await createInviteLink(userId);
    expect(await verifyMagicLink(invite.token)).toMatchObject({ userId });
    expect(await refusedMagicLink(invite.token)).toEqual({ reason: "used", userId });

    const second = await continueClick(invite.token);
    expect(second.status).toBe(303);
    expect(errorOf(second)).toContain("already used");
    expect(errorOf(second)).toContain("Forgot your password?");

    const reopened = await openLink(new Request(`${base}?token=${invite.token}`, { headers: { host: "app.localhost:3000" } }));
    expect(errorOf(reopened)).toContain("already used");
  });

  it("an earlier invite email still works after a newer one; using one retires the other", async () => {
    const older = await createInviteLink(userId);
    const newer = await createInviteLink(userId);
    expect(await verifyMagicLink(older.token)).toMatchObject({ userId });
    expect(await refusedMagicLink(newer.token)).toEqual({ reason: "used", userId });
    expect(errorOf(await continueClick(newer.token))).toContain("already used");
  });

  it("the link's owner, already signed in, is sent on instead of shown an error", async () => {
    const invite = await createInviteLink(userId);
    await verifyMagicLink(invite.token);
    signedIn.userId = userId;
    try {
      const again = await continueClick(invite.token);
      expect(again.status).toBe(303);
      expect(again.headers.get("location")).not.toContain("/login");
      const reopened = await openLink(new Request(`${base}?token=${invite.token}`, { headers: { host: "app.localhost:3000" } }));
      expect(reopened.headers.get("location")).not.toContain("/login");

      // Someone else signed in on that browser still gets the message, and a reset token stays refused.
      signedIn.userId = "00000000-0000-4000-8000-000000000000";
      expect(errorOf(await continueClick(invite.token))).toContain("already used");
      signedIn.userId = userId;
      const reset = (await issuePasswordReset(`double-click-${suffix}@example.com`))!;
      expect(errorOf(await continueClick(reset.token))).toBe("That sign-in link is invalid or expired.");
    } finally {
      signedIn.userId = null;
    }
  });

  it("an earlier reset email still works after asking again; using one retires the other", async () => {
    const email = `double-click-${suffix}@example.com`;
    const first = (await issuePasswordReset(email))!;
    const second = (await issuePasswordReset(email))!;
    expect(await checkPasswordReset(first.token)).toMatchObject({ userId });
    expect(await consumePasswordReset(first.token)).toMatchObject({ userId });
    expect(await checkPasswordReset(second.token)).toBeNull();
  });

  it("unknown tokens and reset tokens keep the generic message", async () => {
    expect(errorOf(await continueClick("not-a-real-token"))).toBe("That sign-in link is invalid or expired.");
    const reset = (await issuePasswordReset(`double-click-${suffix}@example.com`))!;
    expect(await refusedMagicLink(reset.token)).toEqual({ reason: "invalid", userId: null });
    expect(errorOf(await continueClick(reset.token))).toBe("That sign-in link is invalid or expired.");
  });
});
