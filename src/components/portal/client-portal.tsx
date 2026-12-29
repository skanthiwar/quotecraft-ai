import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getBusinessProfile } from "@/lib/business/profile";
import { getClient } from "@/lib/clients/repo";
import { getPortal } from "@/lib/portal/repo";
import { ClientPortalPanel } from "./client-portal-panel";

/** The "Client portal" panel for a client's page, with everything it needs loaded on the server. */
export async function ClientPortal({ workspaceId, clientId }: { workspaceId: string; clientId: string }) {
  const db = getDb();
  const d = schema.documents;
  const [client, profile, portal] = await Promise.all([getClient(db, workspaceId, clientId), getBusinessProfile(db, workspaceId), getPortal(db, workspaceId, clientId)]);
  if (!client) return null;
  // Issued documents typed with this client's name but never linked to a saved client cannot be tied to this portal safely.
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), isNull(d.clientId), sql`lower(${d.clientName}) = lower(${client.name})`, sql`${d.type} in ('quotation','invoice','credit_note')`, sql`${d.status} in ('sent','accepted','rejected','paid')`));
  return (
    <ClientPortalPanel
      clientId={clientId}
      clientName={client.name}
      business={profile.businessName || "us"}
      unlinkedCount={n}
      portal={portal && { active: portal.active, token: portal.token, viewCount: portal.viewCount, firstViewedAt: portal.firstViewedAt?.toISOString() ?? null, lastViewedAt: portal.lastViewedAt?.toISOString() ?? null }}
    />
  );
}
