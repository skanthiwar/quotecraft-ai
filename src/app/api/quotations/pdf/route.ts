import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { MoneyError } from "@/lib/money";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { loadSeller } from "@/lib/pdf/seller-data";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { computeQuoteForm } from "@/lib/quotation/compute-form";

// react-pdf needs the Node.js runtime. With cacheComponents enabled, Node.js
// is the default and the `runtime` export is not allowed, so nothing to set.

const text = (max: number) => z.string().max(max);

const bodySchema = z.object({
  // Optional: the saved business profile wins. This is only a fallback for users who have none yet.
  businessName: text(120).trim().optional(),
  clientName: text(120).trim().min(1, "Client name is required"),
  title: text(160),
  notes: text(2000),
  form: z.object({
    currency: z.enum(["INR", "USD", "EUR", "GBP"]),
    lines: z
      .array(
        z.object({
          id: text(64),
          description: text(500),
          quantity: text(20),
          unitPrice: text(20),
        }),
      )
      .min(1)
      .max(100),
    discountKind: z.enum(["none", "percent", "fixed"]),
    discountValue: text(20),
    taxKind: z.enum(["none", "gst_intra", "gst_inter"]),
    gstRatePercent: text(10),
  }),
});

const fmtDate = (d: Date) =>
  d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function fileName(clientName: string) {
  const safe = clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
  return `quotation-${safe}.pdf`;
}

// Requires a signed-in user. TODO before public launch: per-user rate limiting.
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Invalid request", details: parsed.error.flatten() }, { status: 400 });
  }
  const { businessName, clientName, title, notes, form } = parsed.data;

  const seller = await loadSeller(session.workspaceId, businessName);
  if (!seller) {
    return Response.json({ error: "Add your business name in Settings (or in the form) first." }, { status: 422 });
  }

  // The server recomputes every figure. Nothing from the browser's own
  // totals is trusted or even accepted.
  const outcome = computeQuoteForm(form);
  if (!outcome.ok) {
    return Response.json({ error: "Quotation has invalid values", details: outcome.errors }, { status: 422 });
  }

  try {
    registerPdfFonts();
    const amounts = new Map(outcome.result.lines.map((l) => [l.id, l.amount]));
    const now = new Date();
    const validUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const buffer = await renderToBuffer(
      QuotationPdf({
        data: {
          seller,
          clientName,
          title,
          notes,
          currency: form.currency,
          issueDate: fmtDate(now),
          validUntil: fmtDate(validUntil),
          lines: outcome.input.lines.map((l, i) => ({
            description: form.lines[i].description,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            amount: amounts.get(l.id) ?? 0n,
          })),
          result: outcome.result,
        },
      }),
    );

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName(clientName)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("PDF generation failed", e instanceof MoneyError ? e.message : e);
    return Response.json({ error: "Could not generate the PDF" }, { status: 500 });
  }
}
