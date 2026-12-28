import { getDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { listGatewayPayments } from "@/lib/payments/gateway";
import { OnlinePaymentsList } from "./online-payments-list";

/** Online (Razorpay) payment attempts on one invoice. Renders nothing when there are none. A paid one is already a normal payment above. */
export async function OnlinePaymentsPanel({ workspaceId, invoiceId }: { workspaceId: string; invoiceId: string }) {
  const rows = await listGatewayPayments(getDb(), workspaceId, invoiceId);
  if (!rows.length) return null;
  return (
    <OnlinePaymentsList
      invoiceId={invoiceId}
      rows={rows.map((r) => ({ id: r.id, status: r.status, amount: formatMoney(r.amountMinor, r.currency), startedOn: formatIsoDate(todayIst(r.createdAt)), paymentId: r.razorpayPaymentId, note: r.note }))}
    />
  );
}
