ALTER TABLE "user_profiles"
  ADD COLUMN IF NOT EXISTS "last_combo_bonus_date" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "practice_sessions" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE cascade,
  "skill" text NOT NULL,
  "study_date" text NOT NULL,
  "week_key" text NOT NULL,
  "total_items" integer NOT NULL DEFAULT 0,
  "correct_items" integer NOT NULL DEFAULT 0,
  "accuracy_pct" integer NOT NULL DEFAULT 0,
  "duration_sec" integer NOT NULL DEFAULT 0,
  "qualified" boolean NOT NULL DEFAULT false,
  "base_points" double precision NOT NULL DEFAULT 0,
  "completed_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "practice_sessions_user_completed_idx"
  ON "practice_sessions" ("user_id", "completed_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "practice_sessions_user_week_idx"
  ON "practice_sessions" ("user_id", "week_key");
