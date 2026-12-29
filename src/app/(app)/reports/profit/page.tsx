import { ProfitView } from "@/components/reports/profit-view";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { parseRange } from "@/lib/reports/gst-register";
import { profitReport } from "@/lib/reports/profit";

export const metadata = { title: "Money in and out · QuoteCraft AI" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const session = await requireSession();
  const today = todayIst();
  const { from, to } = parseRange(q.from, q.to, today);
  return <ProfitView r={await profitReport(getDb(), session.workspaceId, from, to)} today={today} />;
}
