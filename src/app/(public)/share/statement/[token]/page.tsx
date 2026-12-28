import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PublicStatementView } from "@/components/share/public-statement-view";
import { getDb } from "@/db";
import { loadPublicStatement } from "@/lib/statements/public-statement";
import { findStatementByToken } from "@/lib/statements/share";

export const metadata = { title: "Shared statement" };

async function SharedStatement({ params }: { params: Promise<{ token: string }> }) {
  // Every visit must read the database (the link may have been turned off a second ago), so never prerender this.
  await connection();
  const { token } = await params;
  const shared = await findStatementByToken(getDb(), token);
  if (!shared) notFound();
  const doc = await loadPublicStatement(shared);
  if (!doc) notFound();
  return <PublicStatementView doc={doc} token={token} />;
}

export default function Page({ params }: PageProps<"/share/statement/[token]">) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-ink-2">Opening the statement…</p>}>
      <SharedStatement params={params} />
    </Suspense>
  );
}
