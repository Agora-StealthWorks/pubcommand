import type { UserMenuModel } from "@/features/navigation/user-menu";
import { BrandLogo } from "./brand";
import { UserMenu } from "./user-menu";

/**
 * The top bar of app.<root> pages for signed-in people (home, Your settings, Downloads):
 * PubCommand's logo (to the home page) and the user menu.
 */
export function AppHostBar({ userMenu }: { userMenu: UserMenuModel }) {
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex min-h-14 w-full max-w-5xl items-center gap-3 px-4 py-2 sm:px-6">
        <a href={userMenu.homeHref} aria-label="PubCommand home" className="shrink-0">
          <BrandLogo className="h-7 w-auto" />
        </a>
        <div className="ml-auto">
          <UserMenu model={userMenu} />
        </div>
      </div>
    </header>
  );
}
