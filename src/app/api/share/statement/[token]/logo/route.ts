import { getDb } from "@/db";
import { logoResponse } from "@/lib/share/logo-response";
import { findStatementByToken } from "@/lib/statements/share";

/** The sender's logo for a shared statement page, for anyone holding that link. */
export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const shared = await findStatementByToken(getDb(), (await ctx.params).token);
  return logoResponse(shared?.workspaceId);
}
