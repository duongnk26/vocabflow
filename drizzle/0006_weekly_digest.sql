ALTER TABLE "push_subscriptions"
  ADD COLUMN IF NOT EXISTS "last_weekly_notified_week" text;
