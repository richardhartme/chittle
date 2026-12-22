export type ByteRange = { start: number; end?: number } | { suffix: number };

export interface PutOptions {
  /** Maximum number of bytes accepted from the stream before aborting with `PayloadTooLargeError`. */
  maxBytes?: number;
}

export class PayloadTooLargeError extends Error {
  constructor(public readonly maxBytes: number) {
    super(`Payload exceeds maximum size of ${maxBytes} bytes`);
    this.name = "PayloadTooLargeError";
  }
}

export interface StoredObject {
  stream: ReadableStream<Uint8Array>;
  size: number;
  /** Byte range actually returned (inclusive), or the whole object. */
  start: number;
  end: number;
}

export interface Storage {
  /** Writes the stream to `key` and returns the number of bytes stored. */
  put(key: string, data: ReadableStream<Uint8Array>, options?: PutOptions): Promise<number>;
  /** Opens `key`, optionally restricted to an inclusive byte range or suffix length. */
  get(key: string, range?: ByteRange): Promise<StoredObject>;
  /** Deletes `key`. Missing objects are ignored. */
  delete(key: string): Promise<void>;
  /** Deletes everything under `prefix` (e.g. all of a user's recordings). */
  deletePrefix(prefix: string): Promise<void>;
}
