CREATE TYPE "public"."llm_provider" AS ENUM('anthropic', 'openai');--> statement-breakpoint
ALTER TYPE "public"."provider" ADD VALUE 'openai';--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "llm_provider" "llm_provider";--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "llm_model" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "llm_provider" "llm_provider";--> statement-breakpoint
UPDATE "users"
SET "llm_provider" = 'anthropic'
WHERE "llm_provider" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "provider_keys"
    WHERE "provider_keys"."user_id" = "users"."id"
      AND "provider_keys"."provider" = 'anthropic'
  );