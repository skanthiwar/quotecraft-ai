import { getDb } from "@/db";
import { formatIsoDate } from "@/lib/dates";
import { getStatementShare } from "@/lib/statements/share";
import { StatementSharePanel } from "./statement-share-panel";

/** The "Share with your client" panel for the statement on screen, with the saved link (if any) loaded on the server. */
export async function StatementShare({ workspaceId, clientId, currency, from, to }: { workspaceId: string; clientId: string; currency: string; from: string; to: string }) {
  const s = await getStatementShare(getDb(), workspaceId, { clientId, currency, from, to });
  return (
    <StatementSharePanel
      clientId={clientId}
      currency={currency}
      from={from}
      to={to}
      periodLabel={`${formatIsoDate(from)} to ${formatIsoDate(to)}`}
      share={s && { active: s.active, token: s.token, viewCount: s.viewCount, firstViewedAt: s.firstViewedAt?.toISOString() ?? null, lastViewedAt: s.lastViewedAt?.toISOString() ?? null }}
    />
  );
}
