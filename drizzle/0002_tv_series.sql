CREATE TABLE "tv_series" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"enwiki_title" text,
	"start_year" smallint,
	"end_year" smallint,
	"genre_qids" text[] DEFAULT '{}'::text[] NOT NULL,
	"genre_buckets" text[] DEFAULT '{}'::text[] NOT NULL,
	"primary_genre" text,
	"cast_qids" text[] DEFAULT '{}'::text[] NOT NULL,
	"seasons" smallint,
	"episodes" integer,
	"episode_runtime_min" smallint,
	"classes" text[] DEFAULT '{}'::text[] NOT NULL,
	"sitelinks" integer DEFAULT 0 NOT NULL,
	"imdb_id" text,
	"wd_revid" bigint,
	"fetched_at" timestamp with time zone,
	"catalog_version" text
);
--> statement-breakpoint
CREATE TABLE "tv_series_watch" (
	"profile_id" uuid NOT NULL,
	"series_id" text NOT NULL,
	"seasons_seen" smallint,
	"rating" smallint,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tv_series_watch_profile_id_series_id_pk" PRIMARY KEY("profile_id","series_id"),
	CONSTRAINT "tv_series_watch_rating_range" CHECK ("tv_series_watch"."rating" is null or "tv_series_watch"."rating" between 1 and 10),
	CONSTRAINT "tv_series_watch_seasons_positive" CHECK ("tv_series_watch"."seasons_seen" is null or "tv_series_watch"."seasons_seen" >= 1)
);
--> statement-breakpoint
ALTER TABLE "tv_series_watch" ADD CONSTRAINT "tv_series_watch_profile_id_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tv_series_watch" ADD CONSTRAINT "tv_series_watch_series_id_tv_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."tv_series"("id") ON DELETE cascade ON UPDATE no action;