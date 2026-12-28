import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/app/page-header";
import { StatementShare } from "@/components/share/statement-share";
import { StatementView } from "@/components/statements/statement-view";
import { ButtonLink } from "@/components/ui/button";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { getClient } from "@/lib/clients/repo";
import { todayIst } from "@/lib/dates";
import { parseRange } from "@/lib/reports/gst-register";
import { clientCurrencies, clientStatement } from "@/lib/statements/statement";

export const metadata = { title: "Client statement · QuoteCraft AI" };

export default async function Page({ params, searchParams }: PageProps<"/clients/[id]/statement">) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const q = await searchParams;
  const session = await requireSession();
  const db = getDb();
  const client = await getClient(db, session.workspaceId, id);
  if (!client) notFound();

  const today = todayIst();
  const { from, to } = parseRange(q.from, q.to, today);
  const currencies = await clientCurrencies(db, session.workspaceId, client.id);
  if (currencies.length === 0) {
    return (
      <>
        <PageHeader title={`Statement: ${client.name}`} description="A statement lists what a client has been billed, credited and has paid." actions={<ButtonLink href={`/clients/${client.id}`} variant="secondary">Back to client</ButtonLink>} />
        <p className="rounded-lg border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-2">
          There are no invoices for this client yet. Once you issue an invoice to them, it will appear here.
        </p>
      </>
    );
  }
  const asked = typeof q.currency === "string" ? q.currency : null;
  const currency = asked && currencies.includes(asked) ? asked : currencies.includes("INR") ? "INR" : currencies[0];
  const statement = await clientStatement(db, session.workspaceId, client.id, currency, from, to);
  return (
    <StatementView
      clientId={client.id}
      clientName={client.name}
      statement={statement}
      currencies={currencies}
      today={today}
      shareSlot={<StatementShare workspaceId={session.workspaceId} clientId={client.id} currency={currency} from={from} to={to} />}
    />
  );
}
