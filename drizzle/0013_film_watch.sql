CREATE TABLE "tmdb_watch" (
	"film_id" text PRIMARY KEY NOT NULL,
	"tmdb_id" integer NOT NULL,
	"regions" jsonb NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tmdb_watch" ADD CONSTRAINT "tmdb_watch_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;