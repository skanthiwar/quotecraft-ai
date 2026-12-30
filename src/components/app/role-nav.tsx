import { getSession } from "@/lib/auth/session";
import { PAGE_ENTRIES, pagesForRole } from "@/lib/page-search";
import { SearchBox } from "./search-box";
import { MobileNav } from "./mobile-nav";
import { Sidebar } from "./sidebar";
import { allowedNavHrefs } from "./nav-items";

/** The menus for the signed-in person's role. Reads the session, so it must sit inside <Suspense>. */
export async function RoleSidebar() {
  const session = await getSession();
  return <Sidebar allowed={session ? allowedNavHrefs(session.role) : undefined} />;
}

/** The top-bar search box with "Go to" suggestions for the pages this role can open. Reads the session, so it must sit inside <Suspense>. */
export async function RoleSearchBox() {
  const session = await getSession();
  return <SearchBox variant="topbar" pages={session ? pagesForRole(session.role, PAGE_ENTRIES) : []} />;
}

export async function RoleMobileNav() {
  const session = await getSession();
  return <MobileNav allowed={session ? allowedNavHrefs(session.role) : undefined} />;
}
