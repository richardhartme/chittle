import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/db", async () => ({ db: (await import("@/test/db")).db }));

import { db } from "@/db";

import { GET } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GET /api/health", () => {
  it("reports ok with Cache-Control: no-store when the database is reachable", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("reports 503 with Cache-Control: no-store when the database query fails", async () => {
    vi.spyOn(db, "execute").mockRejectedValueOnce(new Error("connection refused"));

    const res = await GET();
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "error" });
  });

  it("times out with 503 and Cache-Control: no-store when the database hangs", async () => {
    vi.useFakeTimers();
    vi.spyOn(db, "execute").mockImplementationOnce(() => new Promise(() => {}) as ReturnType<typeof db.execute>);

    const pending = GET();
    await vi.advanceTimersByTimeAsync(5_000);
    const res = await pending;

    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "error" });
  });
});
