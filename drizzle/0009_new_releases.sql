CREATE TABLE "new_release" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"article" text NOT NULL,
	"release_date" date NOT NULL,
	"release_country" text,
	"releases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"channels" text[] DEFAULT '{}'::text[] NOT NULL,
	"channel_evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"genre_buckets" text[] DEFAULT '{}'::text[] NOT NULL,
	"runtime_min" integer,
	"tmdb_id" integer,
	"views_7d" integer,
	"views_through" date,
	"first_listed_at" timestamp with time zone,
	"refreshed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "new_release_release_date_idx" ON "new_release" USING btree ("release_date");