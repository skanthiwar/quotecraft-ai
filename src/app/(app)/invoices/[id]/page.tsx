import { EinvoicePanel } from "@/components/einvoice/einvoice-panel";
import { einvoicePanelState } from "@/lib/einvoice/panel";
import { OnlinePaymentsPanel } from "@/components/invoices/online-payments-panel";
import { PaymentClaimsPanel } from "@/components/invoices/payment-claims-panel";
import { ReminderPanel } from "@/components/share/reminder-panel";
import { SendSchedulePanel } from "@/components/share/send-schedule-panel";
import { SharePanel } from "@/components/share/share-panel";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { StatusControl } from "@/components/documents/status-control";
import { RecurringPanel } from "@/components/invoices/recurring-panel";
import { PaymentsPanel } from "@/components/invoices/payments-panel";
import { QuotationBuilder } from "@/components/quotation/quotation-builder";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { ViewOnlyBanner } from "@/components/app/not-allowed";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { getBusinessProfile } from "@/lib/business/profile";
import { listClientOptions } from "@/lib/clients/repo";
import { addDays, todayIst } from "@/lib/dates";
import { getDocument } from "@/lib/documents/repo";
import { invoiceContentSchema } from "@/lib/documents/schemas";
import { invoiceDisplayStatus } from "@/lib/documents/status";
import { listPayments, sumPayments } from "@/lib/payments/repo";
import { getScheduleFor } from "@/lib/recurring/repo";
import { listCreditNotes } from "@/lib/payments/settle";
import { getClient } from "@/lib/clients/repo";
import { DAILY_EMAIL_CAP, emailsSentToday } from "@/lib/email/document-mail-service";
import { listSentReceipts } from "@/lib/email/receipt-service";
import { emailConfigured, isSandboxSender } from "@/lib/email/send-document";

export const metadata = { title: "Invoice · QuoteCraft AI" };

export default async function Page({ params }: PageProps<"/invoices/[id]">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [doc, profile, clients] = await Promise.all([
    getDocument(db, session.workspaceId, id, "invoice"),
    getBusinessProfile(db, session.workspaceId),
    listClientOptions(db, session.workspaceId),
  ]);
  const content = doc ? invoiceContentSchema.safeParse(doc.content) : null;
  if (!doc || !content?.success) notFound();

  const created = todayIst(doc.createdAt);
  const defaultDates = { issueDate: created, validUntil: addDays(created, 15) };
  const [payments, creditNotes] = await Promise.all([listPayments(db, session.workspaceId, doc.id), listCreditNotes(db, session.workspaceId, doc.id)]);
  const schedule = await getScheduleFor(db, session.workspaceId, doc.id);
  const [receiptClient, receiptProfile, receiptsSent, sentToday] = await Promise.all([doc.clientId ? getClient(db, session.workspaceId, doc.clientId) : null, getBusinessProfile(db, session.workspaceId), listSentReceipts(db, session.workspaceId, doc.id), emailsSentToday(db, session.workspaceId)]);
  const einv = await einvoicePanelState(db, session.workspaceId, doc.id, can(session.role, "write"));
  const locked = !!einv?.state.record;
  const credited = creditNotes.filter((c) => c.status === "sent").reduce((a, c) => a + (c.totalMinor ?? 0n), 0n);
  const shown = invoiceDisplayStatus(doc.status, content.data.dueDate ?? null, todayIst(), { paid: sumPayments(payments), credited, total: doc.totalMinor });

  if (!can(session.role, "write")) {
    return (
      <>
        <PageHeader title={doc.title || "Untitled invoice"} description={doc.number ?? "No number yet"} />
        <ViewOnlyBanner />
        {einv && <EinvoicePanel state={{ ...einv.state, canRecord: false }} notApplicable={einv.notApplicable} />}
        <QuotationBuilder kind="invoice" viewOnly profileName={profile.businessName} sellerGstin={profile.gstin} documentId={doc.id} number={doc.number} currencyLocked saved={{ ...content.data, clientId: doc.clientId }} clients={clients} defaultDates={defaultDates} />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={doc.title || "Untitled invoice"}
        description={`${doc.number ?? (doc.status === "draft" ? "No number yet: it gets one when you mark it Sent" : "Not numbered yet")} · Changes are saved when you press Save.`}
        actions={<ButtonLink href={`/invoices/new?copy=${doc.id}`} variant="secondary">Duplicate</ButtonLink>}
      />
      <div className="mb-5">
        <StatusControl id={doc.id} type="invoice" status={doc.status} shown={shown} />
        <p className="mt-1.5 text-xs text-ink-3">
          You set this yourself. Recording payments below keeps it up to date: it becomes Paid when the balance reaches zero. QuoteCraft does not check your bank: record each payment yourself. To send the invoice, use the share panel below.
        </p>
      </div>
      {einv && <EinvoicePanel state={einv.state} notApplicable={einv.notApplicable} />}
      {doc.status !== "void" && <SharePanel workspaceId={session.workspaceId} documentId={doc.id} status={doc.status} clientId={doc.clientId} />}
      {(doc.status === "draft" || doc.status === "sent") && doc.totalMinor !== null && <SendSchedulePanel workspaceId={session.workspaceId} documentId={doc.id} clientId={doc.clientId} isDraft={doc.status === "draft"} />}
      {doc.status !== "void" && <OnlinePaymentsPanel workspaceId={session.workspaceId} invoiceId={doc.id} />}
      {doc.status !== "void" && <PaymentClaimsPanel workspaceId={session.workspaceId} invoiceId={doc.id} />}
      {doc.status === "sent" && doc.totalMinor !== null && doc.currency && doc.totalMinor - sumPayments(payments) - credited > 0n && (
        <ReminderPanel
          workspaceId={session.workspaceId}
          documentId={doc.id}
          clientId={doc.clientId}
          currency={doc.currency}
          balanceMinor={(doc.totalMinor - sumPayments(payments) - credited).toString()}
          dueDate={content.data.dueDate ?? null}
          today={todayIst()}
        />
      )}
      {doc.totalMinor !== null && doc.currency && (
        <PaymentsPanel
          invoiceId={doc.id}
          currency={doc.currency}
          totalMinor={doc.totalMinor.toString()}
          cancelled={doc.status === "void"}
          draft={doc.status === "draft"}
          today={todayIst()}
          creditNotes={creditNotes.map((c) => ({ id: c.id, number: c.number, totalMinor: (c.totalMinor ?? 0n).toString(), status: c.status }))}
          receiptMail={{ configured: emailConfigured(), sandbox: isSandboxSender(process.env.EMAIL_FROM), defaultTo: receiptClient?.email ?? "", defaultReplyTo: receiptProfile.email ?? "", left: Math.max(0, DAILY_EMAIL_CAP - sentToday) }}
          payments={payments.map((p) => ({ id: p.id, receiptNumber: p.receiptNumber, amountMinor: p.amountMinor.toString(), paidOn: p.paidOn, method: p.method, note: p.note, emailed: receiptsSent.has(p.id) ? { to: receiptsSent.get(p.id)!.toEmail, at: receiptsSent.get(p.id)!.createdAt.toISOString() } : undefined }))}
        />
      )}
      <RecurringPanel
        invoiceId={doc.id}
        tomorrow={addDays(todayIst(), 1)}
        schedule={
          schedule && {
            id: schedule.id,
            frequency: schedule.frequency,
            nextRunDate: schedule.nextRunDate,
            endDate: schedule.endDate,
            dueDays: schedule.dueDays,
            active: schedule.active,
            createdCount: schedule.createdCount,
            lastRunDate: schedule.lastRunDate,
            lastError: schedule.lastError,
          }
        }
      />
      <QuotationBuilder
        kind="invoice"
        profileName={profile.businessName}
        sellerGstin={profile.gstin}
        documentId={doc.id}
        number={doc.number}
        currencyLocked={doc.status !== "draft"}
        viewOnly={locked}
        saved={{ ...content.data, clientId: doc.clientId }}
        clients={clients}
        defaultDates={defaultDates}
      />
    </>
  );
}
