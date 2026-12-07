ALTER TABLE "user" ADD COLUMN "last_login_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_activity_at" timestamp with time zone;
--> statement-breakpoint
-- Preserve recorded session history; unknown timestamps remain NULL. Retain these columns on application rollback.
UPDATE "user" u SET last_login_at = recorded.login_at, last_activity_at = recorded.activity_at
FROM (SELECT user_id, max(created_at) AS login_at, max(last_active_at) AS activity_at FROM session GROUP BY user_id) recorded
WHERE recorded.user_id = u.id;
