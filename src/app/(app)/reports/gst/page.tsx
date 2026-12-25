import { GstRegisterView } from "@/components/reports/gst-register-view";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { todayIst } from "@/lib/dates";
import { gstRegister, parseRange } from "@/lib/reports/gst-register";

export const metadata = { title: "GST sales register · QuoteCraft AI" };

export default async function Page({ searchParams }: PageProps<"/reports/gst">) {
  const q = await searchParams;
  const session = await requireSession();
  const today = todayIst();
  const { from, to } = parseRange(q.from, q.to, today);
  return <GstRegisterView reg={await gstRegister(getDb(), session.workspaceId, from, to)} today={today} />;
}
