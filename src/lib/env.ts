import path from "node:path";

/** Default cap for uploaded recordings (250 MiB), well below PostgreSQL's 32-bit integer limit. */
export const MAX_RECORDING_BYTES = 250 * 1024 * 1024;
const MAX_POSTGRES_INT32 = 2_147_483_647;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

export const env = {
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  get appUrl() {
    return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  get storageDir() {
    return path.resolve(/* turbopackIgnore: true */ process.env.STORAGE_DIR || "./storage");
  },
  get maxRecordingBytes() {
    const raw = process.env.MAX_RECORDING_BYTES;
    if (!raw || !/^\d+$/.test(raw)) return MAX_RECORDING_BYTES;
    const parsed = Number(raw);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) return MAX_RECORDING_BYTES;
    return Math.min(parsed, MAX_POSTGRES_INT32);
  },
  get resendApiKey() {
    return process.env.RESEND_API_KEY || undefined;
  },
  get emailFrom() {
    return process.env.EMAIL_FROM || "Chittle <login@example.com>";
  },
  get anthropicApiKey() {
    return process.env.ANTHROPIC_API_KEY || undefined;
  },
  get topicModel() {
    return process.env.TOPIC_MODEL || "claude-haiku-4-5-20251001";
  },
  /** Base64 of 32 random bytes, used to encrypt provider keys at rest. Only needed to save keys. */
  get encryptionKey() {
    return process.env.ENCRYPTION_KEY || undefined;
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};
