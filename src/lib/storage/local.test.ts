import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LocalStorage } from "./local";
import { PayloadTooLargeError } from "./types";

let root: string;
let storage: LocalStorage;

const streamOf = (text: string) => new Response(text).body as ReadableStream<Uint8Array>;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "chittle-storage-"));
  storage = new LocalStorage(root);
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("LocalStorage", () => {
  it("round-trips an object and reports its size", async () => {
    expect(await storage.put("u1/a.webm", streamOf("hello world"))).toBe(11);
    const obj = await storage.get("u1/a.webm");
    expect(obj.size).toBe(11);
    expect(await new Response(obj.stream).text()).toBe("hello world");
  });

  it("serves byte ranges", async () => {
    await storage.put("u1/a.webm", streamOf("0123456789"));
    const obj = await storage.get("u1/a.webm", { start: 2, end: 5 });
    expect([obj.start, obj.end]).toEqual([2, 5]);
    expect(await new Response(obj.stream).text()).toBe("2345");
  });

  it("serves suffix byte ranges and clamps suffix lengths larger than the file", async () => {
    await storage.put("u1/a.webm", streamOf("0123456789"));

    const tail = await storage.get("u1/a.webm", { suffix: 4 });
    expect([tail.start, tail.end, tail.size]).toEqual([6, 9, 10]);
    expect(await new Response(tail.stream).text()).toBe("6789");

    const whole = await storage.get("u1/a.webm", { suffix: 999 });
    expect([whole.start, whole.end, whole.size]).toEqual([0, 9, 10]);
    expect(await new Response(whole.stream).text()).toBe("0123456789");
  });

  it("rejects negative, NaN, non-integer, reversed, and empty-file ranges with RangeError", async () => {
    await storage.put("u1/a.webm", streamOf("0123456789"));

    const invalidRanges = [
      { start: -1 },
      { start: -1, end: 3 },
      { start: Number.NaN },
      { start: 1.5 },
      { start: 0, end: -1 },
      { start: 0, end: Number.NaN },
      { start: 0, end: 2.5 },
      { start: 5, end: 2 },
      { start: 10 },
      { suffix: 0 },
      { suffix: -3 },
      { suffix: Number.NaN },
      { suffix: 1.5 },
    ];
    for (const range of invalidRanges) {
      await expect(storage.get("u1/a.webm", range)).rejects.toThrow(RangeError);
    }

    await storage.put("u1/empty.webm", streamOf(""));
    await expect(storage.get("u1/empty.webm")).rejects.toThrow(RangeError);
    await expect(storage.get("u1/empty.webm", { suffix: 5 })).rejects.toThrow(RangeError);
  });

  it("deletes objects and prefixes, ignoring missing ones", async () => {
    await storage.put("u1/a.webm", streamOf("a"));
    await storage.put("u1/b.webm", streamOf("b"));
    await storage.delete("u1/a.webm");
    await storage.delete("u1/missing.webm");
    await expect(stat(path.join(root, "u1/a.webm"))).rejects.toThrow();
    await storage.deletePrefix("u1");
    await expect(stat(path.join(root, "u1"))).rejects.toThrow();
  });

  it("refuses keys that escape or resolve to the storage root", async () => {
    await storage.put("u1/keep.webm", streamOf("keep"));

    for (const badKey of ["", ".", "./", "../evil", "../../etc/passwd", "u1/\0evil"]) {
      await expect(storage.put(badKey, streamOf("x"))).rejects.toThrow("Invalid storage key");
      await expect(storage.get(badKey)).rejects.toThrow("Invalid storage key");
      await expect(storage.delete(badKey)).rejects.toThrow("Invalid storage key");
      await expect(storage.deletePrefix(badKey)).rejects.toThrow("Invalid storage key");
    }

    const kept = await storage.get("u1/keep.webm");
    expect(await new Response(kept.stream).text()).toBe("keep");
  });

  it("normalises relative and trailing-slash root directories", async () => {
    const trailingStorage = new LocalStorage(`${root}${path.sep}`);
    await trailingStorage.put("u1/trailing.webm", streamOf("ok"));
    expect(await new Response((await trailingStorage.get("u1/trailing.webm")).stream).text()).toBe("ok");

    const relativeRoot = path.relative(process.cwd(), root);
    const relativeStorage = new LocalStorage(relativeRoot);
    await relativeStorage.put("u1/rel.webm", streamOf("rel"));
    expect(await new Response((await relativeStorage.get("u1/rel.webm")).stream).text()).toBe("rel");
    await expect(relativeStorage.deletePrefix(".")).rejects.toThrow("Invalid storage key");
  });

  it("preserves an existing file and leaves no temp files when an overwrite fails mid-stream", async () => {
    await storage.put("u1/a.webm", streamOf("original-content"));

    const failingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("partial"));
      },
      pull(controller) {
        controller.error(new Error("stream interrupted"));
      },
    });

    await expect(storage.put("u1/a.webm", failingStream)).rejects.toThrow("stream interrupted");

    const obj = await storage.get("u1/a.webm");
    expect(await new Response(obj.stream).text()).toBe("original-content");
    expect(await readdir(path.join(root, "u1"))).toEqual(["a.webm"]);
  });

  it("enforces maxBytes while streaming, cleans up temp files, and preserves existing files", async () => {
    expect(await storage.put("u1/exact.webm", streamOf("12345"), { maxBytes: 5 })).toBe(5);

    await expect(storage.put("u1/exact.webm", streamOf("123456"), { maxBytes: 5 })).rejects.toThrow(
      PayloadTooLargeError,
    );

    const existing = await storage.get("u1/exact.webm");
    expect(await new Response(existing.stream).text()).toBe("12345");
    expect(await readdir(path.join(root, "u1"))).toEqual(["exact.webm"]);

    await expect(storage.put("u1/too-big.webm", streamOf("abcdef"), { maxBytes: 3 })).rejects.toThrow(
      PayloadTooLargeError,
    );
    expect(await readdir(path.join(root, "u1"))).toEqual(["exact.webm"]);
  });
});
