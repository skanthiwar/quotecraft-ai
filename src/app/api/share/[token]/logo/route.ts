import { getDb } from "@/db";
import { findByToken } from "@/lib/share/repo";
import { logoResponse } from "@/lib/share/logo-response";

/** The sender's logo for a shared document page, for anyone holding that link. */
export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const shared = await findByToken(getDb(), (await ctx.params).token);
  return logoResponse(shared?.workspaceId);
}
