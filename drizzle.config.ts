import { defineConfig } from "drizzle-kit";

// `npm run db:generate` only reads the schema; `npm run db:push` also needs DATABASE_URL.
// The app applies ./migrations itself at startup, so neither is needed to run it.
export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
