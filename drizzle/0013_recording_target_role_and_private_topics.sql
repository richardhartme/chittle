ALTER TABLE "topics" DROP CONSTRAINT "topics_custom_has_owner";--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "target_role_id" uuid;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "target_role_id" uuid;--> statement-breakpoint
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_target_role_id_target_roles_id_fk" FOREIGN KEY ("target_role_id") REFERENCES "public"."target_roles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_target_role_id_target_roles_id_fk" FOREIGN KEY ("target_role_id") REFERENCES "public"."target_roles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recordings_user_target_role_idx" ON "recordings" USING btree ("user_id","target_role_id");--> statement-breakpoint
CREATE INDEX "topics_user_category_role_idx" ON "topics" USING btree ("user_id","category_id","target_role_id");--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_owner_matches_source" CHECK (("topics"."source"::text <> 'predefined' or "topics"."user_id" is null) and ("topics"."source"::text <> 'custom' or "topics"."user_id" is not null) and ("topics"."target_role_id" is null or "topics"."user_id" is not null));