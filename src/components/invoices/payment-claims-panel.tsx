import { getDb } from "@/db";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { formatMoney, toPlainDecimal } from "@/lib/money";
import { listClaims } from "@/lib/payments/claims";
import { PaymentClaimsForm } from "./payment-claims-form";

/** The client's "I have paid" notices for one invoice. Renders nothing when the client has never sent one. */
export async function PaymentClaimsPanel({ workspaceId, invoiceId }: { workspaceId: string; invoiceId: string }) {
  const claims = await listClaims(getDb(), workspaceId, invoiceId);
  if (!claims.length) return null;
  return (
    <PaymentClaimsForm
      invoiceId={invoiceId}
      claims={claims.map((c) => ({ id: c.id, status: c.status, payerName: c.payerName, amount: formatMoney(c.amountMinor, c.currency), amountInput: toPlainDecimal(c.amountMinor, c.currency), paidOn: formatIsoDate(c.paidOn), sentOn: formatIsoDate(todayIst(c.createdAt)), reference: c.reference }))}
    />
  );
}
