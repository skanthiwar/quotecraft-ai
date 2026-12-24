import { PageHeader } from "@/components/app/page-header";
import { Group, type Card } from "@/components/templates/template-grid";
import { getDb } from "@/db";
import { requireSession } from "@/lib/auth/session";
import { BUILTIN_PROPOSALS, BUILTIN_QUOTATIONS } from "@/lib/templates/builtin";
import { listTemplates } from "@/lib/templates/repo";

export const metadata = { title: "Templates · QuoteCraft AI" };

const saved = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function Page() {
  const session = await requireSession();
  const own = await listTemplates(getDb(), session.workspaceId);
  const mine: Card[] = own.map((t) => ({
    ...t,
    description: t.description || `Saved on ${saved.format(t.createdAt)}`,
    own: true,
  }));
  const starters: Card[] = [...BUILTIN_QUOTATIONS, ...BUILTIN_PROPOSALS].map((t) => ({
    id: t.id, type: t.type, name: t.name, description: t.description, own: false,
  }));
  return (
    <>
      <PageHeader title="Templates" description="Start a quotation or proposal from a ready-made outline." />
      <Group
        title="Your templates"
        items={mine}
        empty="None yet. Open a saved quotation or proposal and choose “Save as template” to reuse it."
      />
      <Group title="Starter templates" items={starters} />
      <p className="mt-6 text-xs text-ink-3">
        Starter templates have no prices and no payment or legal terms: add your own before you send. Sections left empty do not appear on the PDF.
      </p>
    </>
  );
}
