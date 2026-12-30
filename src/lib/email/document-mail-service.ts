import { renderToBuffer } from "@react-pdf/renderer";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { formatMoney } from "@/lib/money";
import { logEvent } from "@/lib/log";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import { ProposalPdf } from "@/lib/pdf/proposal-pdf";
import { QuotationPdf } from "@/lib/pdf/quotation-pdf";
import { loadPublicDocument } from "@/lib/share/public-document";
import { loadPublicProposal } from "@/lib/share/public-proposal";
import { createOrRotateShare, findByToken, getShare, isShareable } from "@/lib/share/repo";
import { documentEmailMessage } from "./document-email";
import { FAILURE_MESSAGES, sendDocumentMail, type SendFailure } from "./send-document";

const { documentEmails: e, documents: d } = schema;

/** Most emails one workspace can send in 24 hours. It stops our sender being used to spam strangers. */
export const DAILY_EMAIL_CAP = 25;

export interface SentEmail {
  toEmail: string;
  status: "sent" | "failed";
  createdAt: Date;
}

/**
 * Emails that went out (accepted by the email service) in the last 24 hours: documents, payment reminders and client
 * statements together, because the daily cap is one limit for everything a workspace sends.
 */
export async function emailsSentToday(db: AppDb, workspaceId: string): Promise<number> {
  const since = sql`now() - interval '24 hours'`;
  const [r] = await db
    // One EMAIL counts once. A combined reminder is logged as one row per invoice it listed, all sharing one email_group id,
    // so that email counts once. Every other row has no group and counts as itself.
    .select({ n: sql<number>`count(distinct coalesce(${e.emailGroup}, ${e.id}))::int` })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), eq(e.status, "sent"), gt(e.createdAt, since)));
  const [s] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.statementEmails)
    .where(and(eq(schema.statementEmails.workspaceId, workspaceId), eq(schema.statementEmails.status, "sent"), gt(schema.statementEmails.createdAt, since)));
  return r.n + s.n;
}

/** The latest emails for one document, newest first. RULE: workspace-scoped. */
export async function listDocumentEmails(db: AppDb, workspaceId: string, documentId: string, limit = 5): Promise<SentEmail[]> {
  return db
    .select({ toEmail: e.toEmail, status: e.status, createdAt: e.createdAt })
    .from(e)
    .where(and(eq(e.workspaceId, workspaceId), eq(e.documentId, documentId), eq(e.kind, "document")))
    .orderBy(desc(e.createdAt))
    .limit(limit);
}

export type EmailFailure = "not_found" | "not_shareable" | "draft" | "void" | "link_off" | "unavailable" | "daily_limit" | SendFailure;
export type EmailResult = { ok: true } | { ok: false; reason: EmailFailure; message: string };

const MESSAGES: Record<Exclude<EmailFailure, SendFailure>, string> = {
  not_found: "Document not found",
  not_shareable: "Only a quotation, proposal, invoice or credit note can be emailed.",
  draft: "Mark it as Sent first. Only an issued document can be emailed.",
  void: "This one is cancelled, so it cannot be emailed.",
  link_off: "The share link is turned off. Turn it back on first: the email carries that link.",
  unavailable: "We could not prepare this document. Open it, check the amounts and save it, then try again.",
  daily_limit: `You have reached today's limit of ${DAILY_EMAIL_CAP} emails. Please try again tomorrow.`,
};
const fail = (reason: Exclude<EmailFailure, SendFailure>) => ({ ok: false as const, reason, message: MESSAGES[reason] });

/**
 * Emails an issued quotation, proposal, invoice or credit note to one client: the private share link plus the PDF.
 * The caller has already proven who the user is; everything here is scoped to that workspace. The link is made
 * if the document has none, but never switched back on behind the owner's back if they turned it off.
 */
export async function emailDocument(
  db: AppDb,
  workspaceId: string,
  documentId: string,
  input: { to: string; replyTo: string; message: string; /** The site address the owner is using, e.g. https://app.example.com. Taken from the request, never from a setting that could be stale. */ baseUrl: string },
): Promise<EmailResult> {
  const [doc] = await db.select({ type: d.type, status: d.status }).from(d).where(and(eq(d.id, documentId), eq(d.workspaceId, workspaceId))).limit(1);
  if (!doc) return fail("not_found");
  if (!isShareable(doc.type)) return fail("not_shareable");
  if (doc.status === "draft") return fail("draft");
  if (doc.status === "void") return fail("void");

  let link = await getShare(db, workspaceId, documentId);
  if (!link) {
    const made = await createOrRotateShare(db, workspaceId, documentId);
    if (!made.ok) return fail(made.reason === "not_found" ? "not_found" : made.reason === "draft" ? "draft" : made.reason === "void" ? "void" : "not_shareable");
    link = made.share;
  }
  if (!link.active) return fail("link_off");

  if ((await emailsSentToday(db, workspaceId)) >= DAILY_EMAIL_CAP) return fail("daily_limit");

  const shared = await findByToken(db, link.token);
  const url = `${input.baseUrl.replace(/\/+$/, "")}/share/${link.token}`;
  registerPdfFonts();

  // What differs by kind of document: who it is from, how it is described, the figures, and the PDF.
  let sellerName: string;
  let sellerAccent: string | undefined;
  let hasLogo = false;
  let docLabel: string;
  let number: string | null;
  let clientName: string;
  const facts: { label: string; value: string }[] = [];
  let pdf: Uint8Array;
  let filename: string;
  const proposal = shared?.document.type === "proposal" ? await loadPublicProposal(shared) : null;
  if (proposal) {
    // A proposal has no prices: nothing to show as a figure. The words are in the PDF and on the page.
    sellerName = proposal.pdf.seller.name;
    sellerAccent = proposal.pdf.seller.accent;
    hasLogo = !!proposal.pdf.seller.logo;
    docLabel = "Proposal";
    number = null;
    clientName = proposal.pdf.clientName;
    pdf = await renderToBuffer(ProposalPdf({ data: proposal.pdf }));
    filename = `proposal-${clientName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "client"}.pdf`;
  } else {
    const pub = shared ? await loadPublicDocument(shared) : null;
    if (!pub) return fail("unavailable");
    const p = pub.pdf;
    const money = (v: bigint) => formatMoney(v, p.currency);
    if (pub.kind === "invoice") {
      facts.push({ label: "Invoice total", value: money(p.result.total) });
      if (pub.balanceMinor !== null && pub.balanceMinor !== p.result.total) facts.push({ label: "Balance due", value: money(pub.balanceMinor) });
    } else {
      facts.push({ label: pub.kind === "credit_note" ? "Credit amount" : "Total", value: money(p.result.total) });
    }
    if (pub.secondDate) facts.push({ label: pub.secondDate.label, value: pub.secondDate.value });
    sellerName = p.seller.name;
    sellerAccent = p.seller.accent;
    hasLogo = !!p.seller.logo;
    docLabel = p.docLabel ?? "Document";
    number = p.number ?? null;
    clientName = p.clientName;
    pdf = await renderToBuffer(QuotationPdf({ data: p }));
    const safeName = (p.number ?? p.clientName).replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "document";
    filename = `${pub.kind}-${safeName}.pdf`;
  }
  const mail = documentEmailMessage({ businessName: sellerName, accent: sellerAccent, hasLogo, docLabel, number, clientName, facts, message: input.message, url, replyTo: input.replyTo, hasPdf: true });

  const sent = await sendDocumentMail({
    to: input.to,
    replyTo: input.replyTo,
    fromName: sellerName,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    attachment: { filename, content: Buffer.from(pdf) },
  });

  if (sent.ok) {
    await db.insert(e).values({ workspaceId, documentId, toEmail: input.to, status: "sent" });
    return { ok: true };
  }
  // The provider's own words go to our logs, not to the screen or the database.
  logEvent("warn", "email.document_failed", { reason: sent.reason, detail: sent.detail.slice(0, 200) });
  await db.insert(e).values({ workspaceId, documentId, toEmail: input.to, status: "failed", error: FAILURE_MESSAGES[sent.reason] });
  return { ok: false, reason: sent.reason, message: FAILURE_MESSAGES[sent.reason] };
}
