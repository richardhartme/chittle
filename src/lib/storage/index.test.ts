import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { streamOf } from "@/test/storage";

import { getStorage } from "./index";

const globalForStorage = globalThis as unknown as { storage?: unknown };
const createdDirs: string[] = [];

afterEach(async () => {
  delete globalForStorage.storage;
  for (const dir of createdDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("getStorage", () => {
  it("stores files under STORAGE_DIR", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "chittle-storage-root-"));
    createdDirs.push(dir);
    vi.stubEnv("STORAGE_DIR", dir);

    const bytes = await getStorage().put("user-1/sample.webm", streamOf("hello"));

    expect(bytes).toBe(5);
    const info = await stat(path.join(dir, "user-1/sample.webm"));
    expect(info.size).toBe(5);
  });

  it("reuses one instance", () => {
    expect(getStorage()).toBe(getStorage());
  });
});
