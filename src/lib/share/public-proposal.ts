import { getDb } from "@/db";
import { getClient } from "@/lib/clients/repo";
import { formatIsoDate, todayIst } from "@/lib/dates";
import { proposalContentSchema } from "@/lib/documents/schemas";
import { loadSeller, sellerDetails } from "@/lib/pdf/seller-data";
import type { ProposalPdfData } from "@/lib/pdf/proposal-pdf";
import { printableSections } from "@/lib/proposal/sections";
import type { StoredStatus } from "@/db/schema/documents";
import type { SharedDocument } from "./repo";

export interface PublicProposal {
  /** Everything the PDF needs; the web page shows the same content from the same object. */
  pdf: ProposalPdfData;
  kind: "proposal";
  status: StoredStatus;
}

/**
 * Builds a shared proposal from what is SAVED. Nothing comes from the browser. A proposal has no prices (those
 * belong in a quotation), so there is nothing to calculate. Sections with an empty heading or body are left out,
 * exactly as in the owner's own PDF. Null when it cannot be read or has nothing to show.
 */
export async function loadPublicProposal(shared: SharedDocument): Promise<PublicProposal | null> {
  const { document: doc, workspaceId } = shared;
  if (doc.type !== "proposal") return null;
  const parsed = proposalContentSchema.safeParse(doc.content);
  if (!parsed.success) return null;
  const sections = printableSections(parsed.data.sections);
  if (sections.length === 0) return null;
  const seller = await loadSeller(workspaceId, undefined);
  if (!seller) return null;
  const saved = doc.clientId ? await getClient(getDb(), workspaceId, doc.clientId) : null;
  return {
    kind: "proposal",
    status: doc.status,
    pdf: {
      seller,
      clientName: parsed.data.clientName,
      clientDetails: saved ? sellerDetails({ ...saved, website: null }) : [],
      title: parsed.data.title,
      // A proposal has no date of its own: show the day it was created.
      issueDate: formatIsoDate(todayIst(doc.createdAt)),
      sections,
    },
  };
}
