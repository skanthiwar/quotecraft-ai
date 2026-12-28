import { eq } from "drizzle-orm";
import { schema, type AppDb } from "@/db";

/** Test only: switches a document's share link on or off directly. */
export async function setShareActive(db: AppDb, documentId: string, active: boolean) {
  await db.update(schema.shareLinks).set({ active }).where(eq(schema.shareLinks.documentId, documentId));
}
