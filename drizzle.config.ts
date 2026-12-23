import { defineConfig } from "drizzle-kit";

// drizzle-kit runs outside Next.js, so load .env.local ourselves (Node 20.12+).
try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: fine for `db:generate`, which needs no database.
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle", // committed migration files: the history of the database
  dbCredentials: {
    // Migrations need a DIRECT (non-pooled) connection. Fall back to DATABASE_URL.
    url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "",
  },
});
