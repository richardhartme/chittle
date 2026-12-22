import { sql } from "drizzle-orm";

import { db } from "@/db";

const HEALTH_TIMEOUT_MS = 3_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/** Health check for the hosting platform: 200 when the app can reach the database. */
export async function GET() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const query = db.execute(sql`select 1`);
    // Prevent an unhandled rejection if the query fails after the timeout has already fired.
    void query.catch(() => {});
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Health check timed out")), HEALTH_TIMEOUT_MS);
    });
    await Promise.race([query, timeout]);
  } catch {
    return Response.json({ status: "error" }, { status: 503, headers: NO_STORE_HEADERS });
  } finally {
    clearTimeout(timer);
  }
  return Response.json({ status: "ok" }, { headers: NO_STORE_HEADERS });
}
