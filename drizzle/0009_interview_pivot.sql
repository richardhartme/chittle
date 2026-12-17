-- Clean-slate pivot to interview practice: wipe legacy general-speaking data while keeping user accounts and provider keys.
DELETE FROM "focus_votes";--> statement-breakpoint
DELETE FROM "assessments";--> statement-breakpoint
DELETE FROM "transcripts";--> statement-breakpoint
DELETE FROM "recordings";--> statement-breakpoint
DELETE FROM "progress_insights";--> statement-breakpoint
DELETE FROM "user_seen_topics";--> statement-breakpoint
DELETE FROM "topics";--> statement-breakpoint
DELETE FROM "categories";--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "framework" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."framework";--> statement-breakpoint
CREATE TYPE "public"."framework" AS ENUM('star', 'present_past_future', 'prep', 'context_tradeoffs_outcome');--> statement-breakpoint
ALTER TABLE "categories" ALTER COLUMN "framework" SET DATA TYPE "public"."framework" USING "framework"::"public"."framework";
