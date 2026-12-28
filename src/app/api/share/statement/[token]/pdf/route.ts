import { renderToBuffer } from "@react-pdf/renderer";
import { getDb } from "@/db";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { StatementPdf } from "@/lib/pdf/statement-pdf";
import { consume } from "@/lib/rate-limit";
import { loadPublicStatement } from "@/lib/statements/public-statement";
import { findStatementByToken } from "@/lib/statements/share";

const gone = () => Response.json({ error: "This link is no longer available." }, { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

/** The PDF of a shared statement, for anyone holding its link. Nothing else about the account is reachable from here. */
export async function GET(_request: Request, ctx: { params: Promise<{ token: string }> }) {
  const shared = await findStatementByToken(getDb(), (await ctx.params).token);
  if (!shared) return gone();
  // Rendering a PDF is the costliest thing we do, and this route has no sign-in: cap it per link.
  const { allowed, retryAfterSec } = await consume(getDb(), `stmtpdf:${shared.linkId}`, { limit: 20, windowSec: 60 });
  if (!allowed) return Response.json({ error: "Too many downloads just now. Please wait a minute and try again." }, { status: 429, headers: { "Retry-After": String(retryAfterSec) } });

  const pub = await loadPublicStatement(shared);
  if (!pub) return gone();
  try {
    registerPdfFonts();
    const buffer = await renderToBuffer(StatementPdf({ data: pub.pdf }));
    const safe = pub.pdf.clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
    return new Response(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="statement-${safe}-${shared.from}-to-${shared.to}.pdf"`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  } catch (e) {
    console.error("Shared statement PDF failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "We could not create the PDF just now. Please try again." }, { status: 500 });
  }
}
