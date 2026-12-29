import { renderToBuffer } from "@react-pdf/renderer";
import { z } from "zod";
import { getSessionFromRequest, unauthorized } from "@/lib/auth/session";
import { denyUnless } from "@/lib/auth/permissions";
import { getDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { proposalSectionsSchema } from "@/lib/documents/schemas";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import { ProposalPdf } from "@/lib/pdf/proposal-pdf";
import { printableSections } from "@/lib/proposal/sections";
import { rateLimited } from "@/lib/rate-limit";
import { readJson } from "@/lib/http";

const bodySchema = z.object({
  // Optional: the saved business profile wins. This is only a fallback for users who have none yet.
  businessName: z.string().max(120).trim().optional(),
  clientId: z.uuid().nullable().optional(),
  clientName: z.string().max(120).trim().min(1, "Client name is required"),
  title: z.string().max(160),
  sections: proposalSectionsSchema,
});

function fileName(clientName: string) {
  const safe = clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client";
  return `proposal-${safe}.pdf`;
}

// Requires a signed-in user, and is limited per user (see lib/rate-limit.ts).
export async function POST(request: Request) {
  const session = await getSessionFromRequest(request);
  if (!session) return unauthorized();
  const denied = denyUnless(session, "view");
  if (denied) return denied;
  const limited = await rateLimited(session, "pdf");
  if (limited) return limited;

  let json: unknown;
  try {
    json = await readJson(request);
  } catch {
    return Response.json({ error: "We could not read that request. Please try again." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json({ error: "Something in the form is not valid. Please check your entries and try again.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { businessName, clientId, clientName, title, sections } = parsed.data;

  const printable = printableSections(sections);
  if (printable.length === 0) {
    return Response.json({ error: "Add content to at least one section" }, { status: 422 });
  }

  const seller = await loadSeller(session.workspaceId, businessName);
  if (!seller) {
    return Response.json({ error: "Add your business name in Settings (or in the form) first." }, { status: 422 });
  }

  // Saved-client details come from the database, and only for a client in THIS workspace.
  const saved = clientId ? await getClient(getDb(), session.workspaceId, clientId) : null;
  const clientDetails = saved ? sellerDetails({ ...saved, website: null }) : [];

  try {
    registerPdfFonts();
    const issueDate = new Date().toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    });
    const buffer = await renderToBuffer(
      ProposalPdf({ data: { seller, clientName, clientDetails, title, issueDate, sections: printable } }),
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
    return Response.json({ error: "We could not create the PDF just now. Please try again." }, { status: 500 });
  }
}
