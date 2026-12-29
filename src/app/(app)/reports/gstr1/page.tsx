import { Gstr1View } from "@/components/reports/gstr1-view";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { gstr1, parseGstr1Range } from "@/lib/reports/gstr1";

export const metadata = { title: "GSTR-1 preparation · QuoteCraft AI" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const session = await requireSession();
  const today = todayIst();
  const { from, to } = parseGstr1Range(q.from, q.to, today);
  return <Gstr1View g={await gstr1(getDb(), session.workspaceId, from, to)} today={today} />;
}
