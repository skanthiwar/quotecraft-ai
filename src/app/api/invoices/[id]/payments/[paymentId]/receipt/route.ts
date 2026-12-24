import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { rupeesInWords } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ReceiptPdf } from "@/lib/pdf/receipt-pdf";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import { balanceMinor, getPayment, listPayments } from "@/lib/payments/repo";
import { paymentMethodLabels } from "@/lib/payments/schemas";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** The receipt for one payment, as a PDF. Read from the database only: nothing comes from the browser. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string; paymentId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;
  const { id, paymentId } = await ctx.params;
  const a = idSchema.safeParse(id);
  const b = idSchema.safeParse(paymentId);
  if (!a.success || !b.success) return Response.json({ error: "Receipt not found" }, { status: 404 });

  const db = getDb();
  const [doc, payment, all] = await Promise.all([
    getDocument(db, session.workspaceId, a.data, "invoice"),
    getPayment(db, session.workspaceId, a.data, b.data),
    listPayments(db, session.workspaceId, a.data),
  ]);
  if (!doc || !payment || !doc.currency || doc.totalMinor === null) return Response.json({ error: "Receipt not found" }, { status: 404 });

  const seller = await loadSeller(session.workspaceId, undefined);
  if (!seller) return Response.json({ error: "Add your business name in Settings first." }, { status: 422 });
  const client = doc.clientId ? await getClient(db, session.workspaceId, doc.clientId) : null;

  // Balance as it stood right after THIS payment: payments up to and including it, in the order received.
  const upTo = all.slice(0, all.findIndex((r) => r.id === payment.id) + 1).reduce((sum, r) => sum + r.amountMinor, 0n);

  registerPdfFonts();
  const buffer = await renderToBuffer(
    ReceiptPdf({
      data: {
        seller,
        clientName: doc.clientName,
        clientDetails: client ? sellerDetails({ ...client, website: null }) : [],
        receiptNumber: payment.receiptNumber,
        paidOn: formatIsoDate(payment.paidOn),
        methodLabel: paymentMethodLabels[payment.method],
        note: payment.note || undefined,
        currency: doc.currency,
        amount: payment.amountMinor,
        amountInWords: doc.currency === "INR" ? rupeesInWords(payment.amountMinor) : undefined,
        invoiceNumber: doc.number,
        invoiceTotal: doc.totalMinor,
        balanceAfter: balanceMinor(doc.totalMinor, upTo),
      },
    }),
  );
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="receipt-${payment.receiptNumber}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
