CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "film" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"enwiki_title" text,
	"year" smallint,
	"release_date" date,
	"runtime_min" smallint,
	"genre_qids" text[] DEFAULT '{}'::text[] NOT NULL,
	"genre_buckets" text[] DEFAULT '{}'::text[] NOT NULL,
	"primary_genre" text,
	"director_qids" text[] DEFAULT '{}'::text[] NOT NULL,
	"cast_qids" text[] DEFAULT '{}'::text[] NOT NULL,
	"series_qid" text,
	"franchise_qid" text,
	"mpa_rating" text,
	"min_age" smallint,
	"imdb_id" text,
	"tmdb_id" integer,
	"sitelinks" integer DEFAULT 0 NOT NULL,
	"award_wins" integer DEFAULT 0 NOT NULL,
	"award_noms" integer DEFAULT 0 NOT NULL,
	"critic_scores" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quality" real,
	"quality_pct" real,
	"pop_pct" real,
	"wd_revid" bigint,
	"fetched_at" timestamp with time zone,
	"catalog_version" text
);
--> statement-breakpoint
CREATE TABLE "film_embedding" (
	"film_id" text PRIMARY KEY NOT NULL,
	"model" text NOT NULL,
	"embedding" vector(768) NOT NULL,
	"text_hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "film_mood" (
	"film_id" text PRIMARY KEY NOT NULL,
	"tone" smallint NOT NULL,
	"pace" smallint NOT NULL,
	"intensity" smallint NOT NULL,
	"complexity" smallint NOT NULL,
	"moods" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"family_ok" boolean DEFAULT false NOT NULL,
	"method" text NOT NULL,
	"method_version" text NOT NULL,
	"text_hash" text,
	"tagged_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "film_mood_axes_range" CHECK ("film_mood"."tone" between 1 and 5 and "film_mood"."pace" between 1 and 5 and "film_mood"."intensity" between 1 and 5 and "film_mood"."complexity" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "film_text" (
	"film_id" text PRIMARY KEY NOT NULL,
	"text_en" text NOT NULL,
	"lead_excerpt" text,
	"word_count" integer DEFAULT 0 NOT NULL,
	"text_quality" text NOT NULL,
	"wp_revid" bigint,
	"text_hash" text NOT NULL,
	"fetched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "genre" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"bucket" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mood_centroid" (
	"mood_id" text PRIMARY KEY NOT NULL,
	"embedding" vector(768) NOT NULL,
	"n_films" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "person" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_taste" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"taste" vector(768),
	"n_rated" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reaction" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"film_id" text NOT NULL,
	"kind" text NOT NULL,
	"rating" smallint,
	"request_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reaction_kind_valid" CHECK (kind in ('love', 'dislike', 'not_seen', 'watchlist', 'watch_now', 'seen', 'not_this', 'hide')),
	CONSTRAINT "reaction_rating_range" CHECK ("reaction"."rating" is null or "reaction"."rating" between 1 and 10)
);
--> statement-breakpoint
CREATE TABLE "recommendation_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid,
	"request" jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"weights" jsonb NOT NULL,
	"film_ids" text[] NOT NULL,
	"llm_used" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "setup_step" (
	"name" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"cursor" jsonb,
	"counts" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tmdb_display" (
	"film_id" text PRIMARY KEY NOT NULL,
	"tmdb_id" integer NOT NULL,
	"poster_path" text,
	"vote_average" real,
	"vote_count" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "film_embedding" ADD CONSTRAINT "film_embedding_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_mood" ADD CONSTRAINT "film_mood_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_text" ADD CONSTRAINT "film_text_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_taste" ADD CONSTRAINT "profile_taste_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reaction" ADD CONSTRAINT "reaction_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_log" ADD CONSTRAINT "recommendation_log_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tmdb_display" ADD CONSTRAINT "tmdb_display_film_id_film_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."film"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "film_runtime_idx" ON "film" USING btree ("runtime_min");--> statement-breakpoint
CREATE INDEX "film_min_age_idx" ON "film" USING btree ("min_age");--> statement-breakpoint
CREATE INDEX "film_series_idx" ON "film" USING btree ("series_qid");--> statement-breakpoint
CREATE INDEX "film_franchise_idx" ON "film" USING btree ("franchise_qid");--> statement-breakpoint
CREATE INDEX "film_genre_buckets_idx" ON "film" USING gin ("genre_buckets");--> statement-breakpoint
CREATE INDEX "film_title_trgm_idx" ON "film" USING gin ("title" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "reaction_profile_film_idx" ON "reaction" USING btree ("profile_id","film_id","created_at" DESC NULLS LAST);