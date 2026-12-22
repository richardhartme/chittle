import { z } from "zod";

const uuidSchema = z.uuid();

/** Shared state returned by simple save Server Actions consumed via `useActionState`. */
export type SaveActionState = { error?: string; saved?: boolean } | undefined;

/** Reads a text field from `FormData`, returning `""` when missing or a `File`. */
export function formString(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** True when `value` is a valid UUID string. Backed by a single module-level schema. */
export function isUuid(value: unknown): value is string {
  return uuidSchema.safeParse(value).success;
}
