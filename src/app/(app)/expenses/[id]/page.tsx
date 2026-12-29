import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { getDb } from "@/db";
import { can } from "@/lib/auth/permissions";
import { requireSession } from "@/lib/auth/session";
import { listClientOptions } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { getBillInfo } from "@/lib/expenses/bills";
import { getExpense } from "@/lib/expenses/repo";
import { toPlainDecimal } from "@/lib/money";

export const metadata = { title: "Expense · QuoteCraft AI" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const q = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const session = await requireSession();
  const db = getDb();
  const [x, clients, bill] = await Promise.all([getExpense(db, session.workspaceId, id), listClientOptions(db, session.workspaceId), getBillInfo(db, session.workspaceId, id)]);
  if (!x) notFound();
  return (
    <>
      <PageHeader title="Expense" description="Edit or delete this expense." />
      <div className="max-w-3xl">
        {q.bill === "failed" && (
          <p role="alert" className="mb-4 rounded-md border border-warning-ink/20 bg-warning-bg p-3 text-sm text-warning-ink">
            The expense was saved, but the bill could not be attached. Try attaching it again below.
          </p>
        )}
        <ExpenseForm
          bill={bill ? { mime: bill.mime, fileName: bill.fileName, sizeBytes: bill.sizeBytes } : null}
          expenseId={x.id}
          viewOnly={!can(session.role, "write")}
          canDelete={can(session.role, "delete")}
          today={todayIst()}
          clients={clients.map((c) => ({ id: c.id, name: c.name }))}
          initial={{
            spentOn: x.spentOn,
            amount: toPlainDecimal(x.amountMinor, "INR"),
            gst: x.gstMinor > 0n ? toPlainDecimal(x.gstMinor, "INR") : "",
            category: x.category,
            vendor: x.vendor,
            vendorGstin: x.vendorGstin ?? "",
            billNumber: x.billNumber,
            method: x.method,
            note: x.note,
            clientId: x.clientId ?? "",
            originalCurrency: x.originalCurrency ?? "",
            originalAmount: x.originalCurrency && x.originalMinor !== null ? toPlainDecimal(x.originalMinor, x.originalCurrency) : "",
          }}
        />
      </div>
    </>
  );
}
