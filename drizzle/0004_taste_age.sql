ALTER TABLE "profile" ADD COLUMN "birth_year" smallint;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_birth_year_range" CHECK ("profile"."birth_year" is null or "profile"."birth_year" between 1900 and 2100);--> statement-breakpoint
DELETE FROM "reaction" r USING (
	SELECT DISTINCT ON ("profile_id", "film_id") "profile_id", "film_id", "kind" FROM "reaction"
	ORDER BY "profile_id", "film_id", "created_at" DESC, "id" DESC
) latest
WHERE latest."kind" = 'not_seen' AND r."profile_id" = latest."profile_id" AND r."film_id" = latest."film_id";
--> statement-breakpoint
DELETE FROM "reaction" WHERE "kind" = 'not_seen';
