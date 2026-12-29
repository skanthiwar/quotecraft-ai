import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getDb } from "@/db";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import { StatementPdf } from "@/lib/pdf/statement-pdf";
import { rateLimited } from "@/lib/rate-limit";
import { parseRange } from "@/lib/reports/gst-register";
import { clientCurrencies, clientStatement } from "@/lib/statements/statement";

const idSchema = z.uuid();
const KIND = { invoice: "Invoice", credit_note: "Credit note", payment: "Payment" } as const;

/** A client's statement of account as a PDF. Read from saved records only: nothing comes from the browser but the period. */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;
  const parsedId = idSchema.safeParse((await ctx.params).id);
  if (!parsedId.success) return Response.json({ error: "Client not found" }, { status: 404 });

  const db = getDb();
  const client = await getClient(db, session.workspaceId, parsedId.data);
  if (!client) return Response.json({ error: "Client not found" }, { status: 404 });

  const q = new URL(request.url).searchParams;
  const today = todayIst();
  const { from, to } = parseRange(q.get("from"), q.get("to"), today);
  const currencies = await clientCurrencies(db, session.workspaceId, client.id);
  const asked = q.get("currency");
  const currency = asked && currencies.includes(asked) ? asked : (currencies.includes("INR") ? "INR" : currencies[0]);
  if (!currency) return Response.json({ error: "This client has no invoices yet, so there is nothing to put on a statement." }, { status: 422 });

  const seller = await loadSeller(session.workspaceId, undefined);
  if (!seller) return Response.json({ error: "Add your business name in Settings first." }, { status: 422 });

  const st = await clientStatement(db, session.workspaceId, client.id, currency, from, to);
  try {
    registerPdfFonts();
    const buffer = await renderToBuffer(
      StatementPdf({
        data: {
          seller,
          clientName: client.name,
          clientDetails: sellerDetails({ ...client, website: null }),
          statement: st,
          fromLabel: formatIsoDate(from),
          toLabel: formatIsoDate(to),
          generatedLabel: formatIsoDate(today),
          lines: st.entries.map((e) => ({ dateLabel: formatIsoDate(e.date), ref: e.ref, detail: e.detail, kindLabel: KIND[e.kind], debit: e.debit, credit: e.credit, balance: e.balance })),
          outstanding: st.outstanding.map((o) => ({ number: o.number, issueLabel: formatIsoDate(o.issueDate), dueLabel: o.dueDate ? formatIsoDate(o.dueDate) : "No due date", daysOverdue: o.daysOverdue, balance: o.balance })),
        },
      }),
    );
    const safe = client.name.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="statement-${safe}-${from}-to-${to}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("Statement PDF failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "We could not create the statement just now. Please try again." }, { status: 500 });
  }
}
