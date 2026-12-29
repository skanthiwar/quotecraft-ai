import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ReceiptPdf } from "@/lib/pdf/receipt-pdf";
import { loadReceiptData } from "@/lib/payments/receipt-data";
import { rateLimited } from "@/lib/rate-limit";

const idSchema = z.uuid();

/** The receipt for one payment, as a PDF. Read from the database only: nothing comes from the browser. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string; paymentId: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;
  const { id, paymentId } = await ctx.params;
  const a = idSchema.safeParse(id);
  const b = idSchema.safeParse(paymentId);
  if (!a.success || !b.success) return Response.json({ error: "Receipt not found" }, { status: 404 });

  const loaded = await loadReceiptData(getDb(), session.workspaceId, a.data, b.data);
  if (!loaded.ok) return loaded.reason === "no_business" ? Response.json({ error: "Add your business name in Settings first." }, { status: 422 }) : Response.json({ error: "Receipt not found" }, { status: 404 });

  registerPdfFonts();
  const buffer = await renderToBuffer(ReceiptPdf({ data: loaded.data }));
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="receipt-${loaded.data.receiptNumber}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
