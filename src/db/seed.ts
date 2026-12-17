import { config } from "dotenv";
import { sql } from "drizzle-orm";

import { seedCategories, seedCategoriesAndTopics } from "./seed-data";

config({ path: ".env" });

async function main() {
  // Imported after dotenv so DATABASE_URL is set when the client is created.
  const { db } = await import("./index");

  await seedCategoriesAndTopics(db);

  const [{ count }] = await db.execute<{ count: string }>(sql`select count(*) from topics`);
  console.log(`Seeded. ${seedCategories.length} categories, ${count} topics total.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
