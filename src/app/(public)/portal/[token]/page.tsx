import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PublicPortalView } from "@/components/portal/public-portal-view";
import { getDb } from "@/db";
import { loadPublicPortal } from "@/lib/portal/portal-data";
import { findPortalByToken } from "@/lib/portal/repo";

export const metadata = { title: "Your documents" };

async function SharedPortal({ params }: { params: Promise<{ token: string }> }) {
  // Every visit must read the database (the link may have been turned off a second ago), so never prerender this.
  await connection();
  const { token } = await params;
  const shared = await findPortalByToken(getDb(), token);
  if (!shared) notFound();
  const portal = await loadPublicPortal(shared);
  if (!portal) notFound();
  return <PublicPortalView portal={portal} token={token} />;
}

export default function Page({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-ink-2">Opening your documents…</p>}>
      <SharedPortal params={params} />
    </Suspense>
  );
}
