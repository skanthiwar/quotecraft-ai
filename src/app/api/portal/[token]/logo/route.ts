import { getDb } from "@/db";
import { findPortalByToken } from "@/lib/portal/repo";
import { logoResponse } from "@/lib/share/logo-response";

/** The sender's logo for a client portal page, for anyone holding that link. */
export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const shared = await findPortalByToken(getDb(), (await ctx.params).token);
  return logoResponse(shared?.workspaceId);
}
