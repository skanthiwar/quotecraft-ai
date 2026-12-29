import { ButtonLink } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/db";
import { listMyWorkspaces } from "@/lib/team/repo";
import { WorkspaceSwitcher } from "./workspace-switcher";

/** The "+ New quotation" button (only for roles that can write) and the workspace switcher (only with more than one workspace). Inside <Suspense>. */
export async function TeamBar() {
  const session = await getSession();
  if (!session) return null;
  const mine = await listMyWorkspaces(getDb(), session.user.id);
  return (
    <>
      {mine.length > 1 && <WorkspaceSwitcher current={session.workspaceId} workspaces={mine} />}
      {can(session.role, "write") && (
        <ButtonLink href="/quotations/new" size="sm">
          <span>
            + New<span className="max-sm:hidden"> quotation</span>
          </span>
        </ButtonLink>
      )}
    </>
  );
}
