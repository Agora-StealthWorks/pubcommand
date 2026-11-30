import type { Viewport } from "next";
import { brandMetadata, brandThemeColor } from "@/components/brand";
import { canAccessPlatformConsole } from "@pubcommand/core";
import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin-shell";
import { readSession, readStaff, staffTwoFactorRequired } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { loadSwitcher } from "@/features/navigation/load";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { SupportChatWidget } from "@/components/support-chat-widget";

export const dynamic = "force-dynamic";
/** PubCommand's favicon and icons on its own pages (public customer sites set their own). */
export const metadata = brandMetadata;
export const viewport: Viewport = { themeColor: brandThemeColor };


export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const request = await currentRequest();
  const auth = await readSession();
  if (!auth.user || !auth.session) redirect("/login");
  const staff = await readStaff(auth.user.id);
  if (!staff) {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="text-2xl font-semibold">Platform staff only</h1>
        <p className="mt-2 text-sm text-muted">
          You are signed in as <b className="text-ink">{auth.user.email}</b>, which is not PubCommand staff. An organization role does not grant access to admin.{process.env.ROOT_DOMAIN}.
        </p>
        <form action="/api/auth/logout" method="post" className="mt-4">
          <button className="inline-flex min-h-11 items-center rounded-md bg-accent px-3.5 text-sm font-semibold text-white">Sign out and use another account</button>
        </form>
      </main>
    );
  }
  const mfa = canAccessPlatformConsole({
    role: staff.role,
    disabled: false,
    totpConfirmed: staffTwoFactorRequired() ? Boolean(staff.totpConfirmedAt) : true,
    mfaVerified: staffTwoFactorRequired() ? auth.session.mfaVerified : true,
  });
  if (!mfa) {
    if (request.pathname !== "/2fa") redirect("/2fa");
    return <div className="min-h-screen bg-canvas">{children}</div>;
  }
  if (request.pathname === "/2fa") redirect("/");
  const [switcher, userMenu] = await Promise.all([
    loadSwitcher({ userId: auth.user.id, session: auth.session, here: { kind: "admin" } }),
    loadUserMenu(auth.user),
  ]);
  return (
    <AdminShell role={staff.role} email={auth.user.email} pathname={request.pathname} switcher={switcher} userMenu={userMenu}>
      {children}
      <SupportChatWidget />
    </AdminShell>
  );
}
