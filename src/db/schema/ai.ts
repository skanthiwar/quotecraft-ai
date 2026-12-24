import { integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { workspaces } from "./workspace";

/**
 * How much AI drafting a workspace has used, per calendar month (India time, "YYYY-MM").
 * `requests` is what the monthly allowance is enforced on, by the server (see lib/ai/limits.ts).
 * Token counts are only for our own cost tracking.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    requests: integer("requests").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.month] })],
);
