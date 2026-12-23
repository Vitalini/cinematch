ALTER TABLE "film" ADD COLUMN "lane" text;--> statement-breakpoint
ALTER TABLE "film" ADD COLUMN "views_30d" integer;--> statement-breakpoint
ALTER TABLE "film" ADD COLUMN "views_day" date;--> statement-breakpoint
ALTER TABLE "film" ADD COLUMN "added_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "film" ADD CONSTRAINT "film_lane_valid" CHECK ("film"."lane" is null or "film"."lane" = 'fresh');