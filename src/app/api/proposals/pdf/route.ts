import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { loadSeller } from "@/lib/pdf/seller-data";
import { ProposalPdf } from "@/lib/pdf/proposal-pdf";
import { LIMITS, printableSections } from "@/lib/proposal/sections";

const bodySchema = z.object({
  // Optional: the saved business profile wins. This is only a fallback for users who have none yet.
  businessName: z.string().max(120).trim().optional(),
  clientName: z.string().max(120).trim().min(1, "Client name is required"),
  title: z.string().max(160),
  sections: z
    .array(
      z.object({
        id: z.string().max(64),
        heading: z.string().max(LIMITS.heading),
        body: z.string().max(LIMITS.body),
      }),
    )
    .max(LIMITS.sections),
});

function fileName(clientName: string) {
  const safe = clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
  return `proposal-${safe}.pdf`;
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
  const { businessName, clientName, title, sections } = parsed.data;

  const printable = printableSections(sections);
  if (printable.length === 0) {
    return Response.json({ error: "Add content to at least one section" }, { status: 422 });
  }

  const seller = await loadSeller(session.workspaceId, businessName);
  if (!seller) {
    return Response.json({ error: "Add your business name in Settings (or in the form) first." }, { status: 422 });
  }

  try {
    registerPdfFonts();
    const issueDate = new Date().toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    const buffer = await renderToBuffer(
      ProposalPdf({ data: { seller, clientName, title, issueDate, sections: printable } }),
    );
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileName(clientName)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("Proposal PDF generation failed", e);
    return Response.json({ error: "Could not generate the PDF" }, { status: 500 });
  }
}
