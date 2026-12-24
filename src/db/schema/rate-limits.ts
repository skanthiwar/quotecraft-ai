import { bigint, index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Counters for Better Auth's own login/sign-up limits. The property name `rateLimit` and these three
 * fields are what Better Auth looks up: do not rename them.
 */
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/**
 * Counters for OUR API limits (PDF creation, saving, uploads), kept in the database so the limit holds
 * across every serverless instance. One row per (bucket, user); the row is reused as the window rolls.
 */
export const apiRateLimits = pgTable(
  "api_rate_limits",
  {
    key: text("key").primaryKey(), // e.g. "pdf:<user id>"
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (t) => [index("api_rate_limits_window_idx").on(t.windowStart)],
);
