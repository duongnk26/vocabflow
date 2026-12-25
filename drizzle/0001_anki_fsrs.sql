ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "state" text DEFAULT 'review' NOT NULL;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "step_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "lapses" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "stability" double precision;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "difficulty" double precision;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "is_suspended" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "buried_until" text;--> statement-breakpoint
ALTER TABLE "card_progress" ADD COLUMN IF NOT EXISTS "reset_at" bigint;
