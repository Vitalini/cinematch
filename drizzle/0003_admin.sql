CREATE TABLE "admin_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text NOT NULL,
	"progress" jsonb,
	"log" text[] DEFAULT '{}'::text[] NOT NULL,
	"result" jsonb,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	CONSTRAINT "admin_job_status_valid" CHECK (status in ('running', 'done', 'failed', 'cancelled', 'interrupted'))
);
--> statement-breakpoint
CREATE TABLE "admin_title" (
	"kind" text NOT NULL,
	"title_id" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"input" text NOT NULL,
	CONSTRAINT "admin_title_kind_title_id_pk" PRIMARY KEY("kind","title_id")
);
--> statement-breakpoint
CREATE TABLE "title_override" (
	"kind" text NOT NULL,
	"title_id" text NOT NULL,
	"title" text,
	"year" smallint,
	"runtime_min" smallint,
	"genre_buckets" text[],
	"tone" smallint,
	"pace" smallint,
	"intensity" smallint,
	"complexity" smallint,
	"hidden" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_override_kind_title_id_pk" PRIMARY KEY("kind","title_id"),
	CONSTRAINT "title_override_kind_valid" CHECK ("title_override"."kind" in ('film', 'series')),
	CONSTRAINT "title_override_axes_range" CHECK (coalesce("title_override"."tone", 1) between 1 and 5 and coalesce("title_override"."pace", 1) between 1 and 5 and coalesce("title_override"."intensity", 1) between 1 and 5 and coalesce("title_override"."complexity", 1) between 1 and 5),
	CONSTRAINT "title_override_genres_nonempty" CHECK ("title_override"."genre_buckets" is null or cardinality("title_override"."genre_buckets") > 0)
);
--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "label" text;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_job_one_running" ON "admin_job" USING btree ((1)) WHERE "admin_job"."status" = 'running';--> statement-breakpoint
CREATE INDEX "admin_job_created_idx" ON "admin_job" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_label_length" CHECK ("profile"."label" is null or char_length("profile"."label") between 1 and 60);