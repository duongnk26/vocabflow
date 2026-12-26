CREATE TABLE IF NOT EXISTS "user_decks" (
	"user_id" text NOT NULL,
	"id" text NOT NULL,
	"name" text NOT NULL,
	"icon" text DEFAULT '📚' NOT NULL,
	"color" text DEFAULT 'indigo' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"daily_new_limit" integer DEFAULT 15 NOT NULL,
	"daily_review_limit" integer DEFAULT 100 NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "user_decks_user_id_id_pk" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_decks" ADD CONSTRAINT "user_decks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_decks_user_updated_idx" ON "user_decks" USING btree ("user_id","updated_at");
