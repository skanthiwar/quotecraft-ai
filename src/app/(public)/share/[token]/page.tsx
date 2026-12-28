import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PublicDocumentView } from "@/components/share/public-document-view";
import { PublicProposalView } from "@/components/share/public-proposal-view";
import { getDb } from "@/db";
import { loadPublicDocument } from "@/lib/share/public-document";
import { loadPublicProposal } from "@/lib/share/public-proposal";
import { findByToken } from "@/lib/share/repo";

export const metadata = { title: "Shared document" };

async function SharedDocument({ params }: { params: Promise<{ token: string }> }) {
  // Every visit must read the database (the link may have been turned off a second ago), so never prerender this.
  await connection();
  const { token } = await params;
  const shared = await findByToken(getDb(), token);
  if (!shared) notFound();
  if (shared.document.type === "proposal") {
    const proposal = await loadPublicProposal(shared);
    if (!proposal) notFound();
    return <PublicProposalView doc={proposal} token={token} />;
  }
  const doc = await loadPublicDocument(shared);
  if (!doc) notFound();
  return <PublicDocumentView doc={doc} token={token} />;
}

export default function Page({ params }: PageProps<"/share/[token]">) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-ink-2">Opening the document…</p>}>
      <SharedDocument params={params} />
    </Suspense>
  );
}
