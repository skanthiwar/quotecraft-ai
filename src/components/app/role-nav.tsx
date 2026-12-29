import { getSession } from "@/lib/auth/session";
import { MobileNav } from "./mobile-nav";
import { Sidebar } from "./sidebar";
import { allowedNavHrefs } from "./nav-items";

/** The menus for the signed-in person's role. Reads the session, so it must sit inside <Suspense>. */
export async function RoleSidebar() {
  const session = await getSession();
  return <Sidebar allowed={session ? allowedNavHrefs(session.role) : undefined} />;
}

export async function RoleMobileNav() {
  const session = await getSession();
  return <MobileNav allowed={session ? allowedNavHrefs(session.role) : undefined} />;
}
