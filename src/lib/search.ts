import { and, desc, eq, ilike, or } from "drizzle-orm";
import { schema, type AppDb } from "@/db";
import { summaryColumns, type DocumentSummary } from "@/lib/documents/repo";

const { documents: d, clients: c } = schema;

export const MAX_QUERY_LENGTH = 80;
const RESULT_LIMIT = 20;

/** Escapes % and _ so what the user types is matched literally, not as a pattern. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export function cleanQuery(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, MAX_QUERY_LENGTH) : "";
}

export interface SearchResults {
  documents: DocumentSummary[];
  clients: { id: string; name: string; email: string | null; city: string | null; state: string | null }[];
}

/** Searches ONE workspace: document title, client name and number; client name, email and city. */
export async function searchWorkspace(db: AppDb, workspaceId: string, query: string): Promise<SearchResults> {
  const q = cleanQuery(query);
  if (!q) return { documents: [], clients: [] };
  const like = likePattern(q);

  const documents = await db
    .select(summaryColumns)
    .from(d)
    .where(and(eq(d.workspaceId, workspaceId), or(ilike(d.title, like), ilike(d.clientName, like), ilike(d.number, like))))
    .orderBy(desc(d.updatedAt))
    .limit(RESULT_LIMIT);

  const clients = await db
    .select({ id: c.id, name: c.name, email: c.email, city: c.city, state: c.state })
    .from(c)
    .where(and(eq(c.workspaceId, workspaceId), or(ilike(c.name, like), ilike(c.email, like), ilike(c.city, like))))
    .orderBy(c.name)
    .limit(RESULT_LIMIT);

  return { documents, clients };
}
