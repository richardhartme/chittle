import path from "node:path";

import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

config({ path: ".env", quiet: true });

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("DATABASE_URL must be set to run database migrations.");
  }

  const client = postgres(databaseUrl, { max: 1, connect_timeout: 10 });
  try {
    const db = drizzle(client);
    await migrate(db, { migrationsFolder: path.resolve("drizzle") });
    console.log("Migrations applied.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
