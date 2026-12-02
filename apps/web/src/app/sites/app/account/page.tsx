import { AVATAR_MAX_BYTES, AVATAR_SIZE, buildSiteUrl, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, POSITION_MAX_LENGTH, SOCIAL_FIELDS } from "@pubcommand/core";
import { loadOwnProfile, rawPrisma } from "@pubcommand/db";
import { Button, Input, Label } from "@pubcommand/ui";
import { redirect } from "next/navigation";
import { AppHostShell } from "@/components/app-host-frame";
import { Avatar, avatarSrc } from "@/components/avatar";
import { AvatarUpload } from "@/components/avatar-upload";
import { Flash, PageHeader } from "@/components/ui";
import { loadUserMenu } from "@/features/navigation/load-user-menu";
import { readSession, rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";
import { changeMyPassword, removeMyAvatar, saveMyProfile, saveMyTheme, uploadMyAvatar } from "@/server/account-actions";

export const dynamic = "force-dynamic";

const section = "scroll-mt-4 rounded-xl border border-line bg-white p-4 sm:p-5";
const heading = "text-sm font-semibold uppercase tracking-wide text-muted";

/**
 * Your settings (app.<root>/account): every signed-in person's own account, for organization
 * members and platform staff alike. Picture, name, position, primary organization, social links,
 * appearance (light or dark mode), email (read-only) and password. Organization hosts' /account sends people here.
 */
export default async function AccountSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string; welcome?: string }> }) {
  const query = await searchParams;
  const auth = await readSession();
  const request = await currentRequest();
  if (!auth.user || !auth.session) {
    const next = buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "app" }, pathname: "/account" });
    redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login", search: `?next=${encodeURIComponent(next)}` }));
  }
  const [profile, userMenu, otherSessions] = await Promise.all([
    loadOwnProfile(auth.user.id),
    loadUserMenu(auth.user),
    rawPrisma().session.count({ where: { userId: auth.user.id, id: { not: auth.session.id } } }),
  ]);
  if (!profile) redirect(buildSiteUrl({ rootDomain: rootDomain(), requestHost: request.host, site: { kind: "marketing" }, pathname: "/login" }));
  const picture = avatarSrc(profile.id, profile.avatarVersion);

  return (
    <AppHostShell userMenu={userMenu}>
      <div data-surface="app" className="mx-auto w-full max-w-3xl space-y-4">
        <PageHeader title="Your settings" description="Your profile and sign-in, the same in every organization and in the platform console." />
        <Flash error={query.error} notice={query.notice} />
        {!profile.hasPassword ? (
          <p className="rounded-md border border-[#fedf89] bg-[#fffaeb] px-3 py-2 text-sm text-[#93370d]">
            {query.welcome ? "Welcome! " : ""}You do not have a password yet. Set one below so you can log in with your email and password next time.
          </p>
        ) : null}

        <section id="picture" className={section}>
          <h2 className={heading}>Picture</h2>
          <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start">
            <Avatar src={picture} name={profile.name} email={profile.email} size="xl" label={picture ? "Your picture" : "Your initials (no picture yet)"} />
            <div className="min-w-0 flex-1 space-y-3">
              <form action={uploadMyAvatar}>
                <AvatarUpload size={AVATAR_SIZE} maxBytes={AVATAR_MAX_BYTES} />
              </form>
              <p className="text-xs text-muted">PNG, JPEG or WebP. We crop it to a square. Shown to people you work with, next to your name.</p>
              {picture ? (
                <form action={removeMyAvatar}>
                  <Button type="submit" variant="secondary" className="w-full sm:w-auto">
                    Remove picture
                  </Button>
                </form>
              ) : null}
            </div>
          </div>
        </section>

        <section id="profile" className={section}>
          <h2 className={heading}>Profile</h2>
          <form action={saveMyProfile} className="mt-3 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="display-name">Name</Label>
                <Input id="display-name" name="name" defaultValue={profile.name ?? ""} maxLength={80} autoComplete="name" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="position">Position</Label>
                <Input
                  id="position"
                  name="position"
                  defaultValue={profile.position ?? ""}
                  maxLength={POSITION_MAX_LENGTH}
                  autoComplete="organization-title"
                  placeholder="e.g. Senior Copywriter"
                  className="mt-1"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="primary-org">Primary organization</Label>
              <select
                id="primary-org"
                name="primaryOrganizationId"
                defaultValue={profile.primaryOrganizationId ?? ""}
                className="mt-1 block min-h-11 w-full rounded-md border border-line bg-white px-3 text-sm"
                disabled={profile.organizations.length === 0}
              >
                <option value="">None</option>
                {profile.organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-muted">
                {profile.organizations.length === 0 ? "You are not a member of any organization yet." : "The organization you work in most. It is listed first on your home page."}
              </p>
            </div>
            <fieldset>
              <legend className="text-sm font-medium">Social links</legend>
              <p className="text-xs text-muted">A handle (like @name) or a full link. Leave blank to hide.</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {SOCIAL_FIELDS.map((field) => (
                  <div key={field.key}>
                    <Label htmlFor={`social-${field.key}`}>{field.label}</Label>
                    <Input
                      id={`social-${field.key}`}
                      name={`social_${field.key}`}
                      defaultValue={profile.socials[field.key] ?? ""}
                      placeholder={field.placeholder}
                      maxLength={300}
                      inputMode="url"
                      autoComplete={field.key === "website" ? "url" : "off"}
                      className="mt-1"
                    />
                  </div>
                ))}
              </div>
            </fieldset>
            <Button type="submit" className="w-full sm:w-auto">
              Save profile
            </Button>
          </form>
        </section>

        <section id="appearance" className={section}>
          <h2 className={heading}>Appearance</h2>
          <form action={saveMyTheme} className="mt-3 space-y-3">
            <fieldset>
              <legend className="sr-only">Theme</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["light", "Light mode", "Light backgrounds, dark text.", "bg-[#ffffff] border-[#e1e4ea]", "bg-[#e1e4ea]"],
                    ["dark", "Dark mode", "Dark backgrounds, light text. Easier on the eyes at night.", "bg-[#171b24] border-[#2e3542]", "bg-[#2e3542]"],
                  ] as const
                ).map(([value, label, hint, swatch, bar]) => (
                  <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-accent has-[:checked]:ring-2 has-[:checked]:ring-accent/20">
                    <input type="radio" name="theme" value={value} defaultChecked={userMenu.theme === value} className="mt-1 h-5 w-5" />
                    <span aria-hidden className={`mt-0.5 flex h-10 w-14 shrink-0 flex-col gap-1 rounded-md border p-1.5 ${swatch}`}>
                      <span className={`h-1.5 w-8 rounded ${bar}`} />
                      <span className={`h-1.5 w-5 rounded ${bar}`} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{label}</span>
                      <span className="block text-xs text-muted">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-xs text-muted">Applies to PubCommand everywhere you sign in: your organizations and the platform console. Public websites, funnels and forms always stay as designed.</p>
            <Button type="submit" className="w-full sm:w-auto">
              Save appearance
            </Button>
          </form>
        </section>

        <section id="email" className={section}>
          <h2 className={heading}>Email</h2>
          <p className="pc-break mt-2 text-sm font-semibold">{profile.email}</p>
          <p className="mt-1 text-sm text-muted">
            Your email is how you log in and how invitations find you, so it cannot be changed here yet (there is no confirm-the-new-address step). Ask PubCommand support to change it.
          </p>
        </section>

        <section id="password" className={section}>
          <h2 className={heading}>{profile.hasPassword ? "Change password" : "Set a password"}</h2>
          <form action={changeMyPassword} className="mt-3 space-y-3">
            {/* Lets password managers attach the new password to the right account. */}
            <input type="email" name="username" autoComplete="username" defaultValue={profile.email} hidden readOnly />
            {profile.hasPassword ? (
              <div>
                <Label htmlFor="current-password">Current password</Label>
                <Input id="current-password" name="currentPassword" type="password" autoComplete="current-password" required className="mt-1" />
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  name="newPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  required
                  className="mt-1"
                />
                <p className="mt-1 text-xs text-muted">At least {PASSWORD_MIN_LENGTH} characters.</p>
              </div>
              <div>
                <Label htmlFor="confirm-password">Confirm new password</Label>
                <Input
                  id="confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  required
                  className="mt-1"
                />
              </div>
            </div>
            <p className="text-sm text-muted">
              {profile.hasPassword ? "Changing it signs you out on your other devices. You stay signed in here." : "You stay signed in here."}
              {otherSessions > 0 ? ` You are signed in on ${otherSessions} other device${otherSessions === 1 ? "" : "s"}.` : ""}
            </p>
            <Button type="submit" className="w-full sm:w-auto">
              {profile.hasPassword ? "Change password" : "Set password"}
            </Button>
          </form>
        </section>
      </div>
    </AppHostShell>
  );
}
