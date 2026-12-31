import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema/index.ts",
  dialect: "sqlite",
  dbCredentials: {
    url: "file:./data/meowstik.db",
  },
});
