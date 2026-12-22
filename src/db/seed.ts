import { config } from "dotenv";
import { sql } from "drizzle-orm";

import { seedCategories, seedCategoriesAndTopics } from "./seed-data";

config({ path: ".env" });

async function main() {
  // Imported after dotenv so DATABASE_URL is set when the client is created.
  const { closeDb, db } = await import("./index");
  try {
    await seedCategoriesAndTopics(db);

    const [{ count }] = await db.execute<{ count: string }>(sql`select count(*) from topics`);
    console.log(`Seeded. ${seedCategories.length} categories, ${count} topics total.`);
  } finally {
    await closeDb();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
