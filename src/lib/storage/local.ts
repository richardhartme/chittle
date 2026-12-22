import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

import { type ByteRange, PayloadTooLargeError, type PutOptions, type Storage, type StoredObject } from "./types";

export class LocalStorage implements Storage {
  private readonly root: string;
  private readonly rootWithSep: string;

  constructor(root: string) {
    this.root = path.resolve(root);
    this.rootWithSep = this.root.endsWith(path.sep) ? this.root : this.root + path.sep;
  }

  /** Resolves a key to a strict child path inside the storage root. */
  private resolve(key: string): string {
    if (!key || key.includes("\0")) {
      throw new Error("Invalid storage key");
    }
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.rootWithSep)) {
      throw new Error("Invalid storage key");
    }
    return full;
  }

  async put(key: string, data: ReadableStream<Uint8Array>, options?: PutOptions): Promise<number> {
    const file = this.resolve(key);
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    const maxBytes = options?.maxBytes;

    let bytes = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        bytes += chunk.length;
        if (maxBytes !== undefined && bytes > maxBytes) {
          cb(new PayloadTooLargeError(maxBytes));
          return;
        }
        cb(null, chunk);
      },
    });

    try {
      await pipeline(
        Readable.fromWeb(data as unknown as NodeReadableStream<Uint8Array>),
        counter,
        createWriteStream(tmp),
      );
      await rename(tmp, file);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    return bytes;
  }

  async get(key: string, range?: ByteRange): Promise<StoredObject> {
    const file = this.resolve(key);
    const { size } = await stat(file);
    if (size === 0) throw new RangeError("Unsatisfiable range");

    let start: number;
    let end: number;
    if (!range) {
      start = 0;
      end = size - 1;
    } else if ("suffix" in range) {
      if (!Number.isSafeInteger(range.suffix) || range.suffix <= 0) {
        throw new RangeError("Unsatisfiable range");
      }
      start = Math.max(0, size - range.suffix);
      end = size - 1;
    } else {
      if (!Number.isSafeInteger(range.start) || range.start < 0) {
        throw new RangeError("Unsatisfiable range");
      }
      if (range.end !== undefined && (!Number.isSafeInteger(range.end) || range.end < range.start)) {
        throw new RangeError("Unsatisfiable range");
      }
      start = range.start;
      end = Math.min(range.end ?? size - 1, size - 1);
      if (start > end) throw new RangeError("Unsatisfiable range");
    }

    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
    return { stream, size, start, end };
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(this.resolve(prefix), { recursive: true, force: true });
  }
}
