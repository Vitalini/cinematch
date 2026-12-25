ALTER TABLE "tmdb_display" ADD COLUMN "backdrop_path" text;--> statement-breakpoint
ALTER TABLE "tmdb_display" ADD COLUMN "backdrop_asked" boolean DEFAULT false NOT NULL;