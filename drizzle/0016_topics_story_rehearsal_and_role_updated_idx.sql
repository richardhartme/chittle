ALTER TABLE "topics" DROP CONSTRAINT "topics_owner_matches_source";--> statement-breakpoint
DROP INDEX "target_roles_user_created_idx";--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "story_id" uuid;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "topics" AS t
SET "story_id" = matched.story_id
FROM (
  SELECT DISTINCT ON (topic_id)
    topic_id,
    story_id
  FROM (
    SELECT DISTINCT ON (r.user_id, r.story_id)
      r.topic_id,
      r.story_id,
      r.created_at
    FROM "recordings" AS r
    INNER JOIN "topics" AS tp ON tp.id = r.topic_id
    WHERE r.story_id IS NOT NULL
      AND tp.user_id = r.user_id
      AND tp.source = 'custom'
      AND tp.target_role_id IS NULL
      AND tp.text LIKE 'Free rehearsal: %'
    ORDER BY r.user_id, r.story_id, tp.created_at DESC, tp.id DESC
  ) AS per_story
  ORDER BY topic_id, created_at DESC, story_id DESC
) AS matched
WHERE t.id = matched.topic_id;--> statement-breakpoint
CREATE INDEX "target_roles_user_updated_idx" ON "target_roles" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "topics_user_story_rehearsal_unique" ON "topics" USING btree ("user_id","story_id") WHERE "topics"."story_id" is not null;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_owner_matches_source" CHECK (("topics"."source"::text <> 'predefined' or "topics"."user_id" is null) and ("topics"."source"::text <> 'custom' or "topics"."user_id" is not null) and ("topics"."target_role_id" is null or "topics"."user_id" is not null) and ("topics"."story_id" is null or ("topics"."user_id" is not null and "topics"."target_role_id" is null)));