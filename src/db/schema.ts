import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  uniqueIndex,
  real,
  smallint,
  text,
  timestamp,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';
import { EMBEDDING_DIM } from '../data/embed/model.ts';
import type { WatchByRegion } from '../data/tmdb/watch.ts';
import type { FilmLane } from '../engine/types.ts';
import type { AboutYou } from '../server/about-answers.ts';

export type CriticScore = { source: 'rotten_tomatoes' | 'metacritic'; value: number };
export type TextQuality = 'full' | 'thin' | 'none';
export type MoodFit = { id: string; fit: number };
export type ReleaseChannel = 'cinema' | 'streaming' | 'tv' | 'video';
/** One release day as a source states it. Only a `country` or `none` place, or a lone `platform`, can count as the release day. */
export type ReleaseStatement = {
  day: string;
  country: string | null;
  placeKind: 'country' | 'event' | 'platform' | 'none';
  channel: ReleaseChannel | null;
  source: 'infobox' | 'wikidata';
  revision: number | null;
};
/** The source statements behind each channel mark. */
export type ChannelEvidence = Partial<Record<ReleaseChannel, Array<{ kind: 'p437' | 'gross' | 'platform' | 'category'; value: string }>>>;
export type TagMethod = 'zero_shot' | 'haiku' | 'tags';
export const REACTION_KINDS = ['love', 'dislike', 'not_seen', 'watchlist', 'watch_now', 'seen', 'watched', 'not_this', 'hide'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

const embedding = (name: string) => vector(name, { dimensions: EMBEDDING_DIM });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const film = pgTable(
  'film',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description'),
    enwikiTitle: text('enwiki_title'),
    year: smallint('year'),
    releaseDate: date('release_date'),
    runtimeMin: smallint('runtime_min'),
    genreQids: text('genre_qids').array().notNull().default(sql`'{}'::text[]`),
    genreBuckets: text('genre_buckets').array().notNull().default(sql`'{}'::text[]`),
    primaryGenre: text('primary_genre'),
    directorQids: text('director_qids').array().notNull().default(sql`'{}'::text[]`),
    castQids: text('cast_qids').array().notNull().default(sql`'{}'::text[]`),
    seriesQid: text('series_qid'),
    franchiseQid: text('franchise_qid'),
    mpaRating: text('mpa_rating'),
    minAge: smallint('min_age'),
    imdbId: text('imdb_id'),
    tmdbId: integer('tmdb_id'),
    sitelinks: integer('sitelinks').notNull().default(0),
    awardWins: integer('award_wins').notNull().default(0),
    awardNoms: integer('award_noms').notNull().default(0),
    criticScores: jsonb('critic_scores').$type<CriticScore[]>().notNull().default([]),
    quality: real('quality'),
    qualityPct: real('quality_pct'),
    popPct: real('pop_pct'),
    wdRevid: bigint('wd_revid', { mode: 'number' }),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }),
    catalogVersion: text('catalog_version'),
    /** Folded original titles and original-language labels that differ from the title's key; null until the `alt-titles` step ran. */
    altKeys: text('alt_keys').array(),
    /** Every country of origin as a code of `origin-table.ts`, or a Wikidata id without one. Null: not asked yet; empty: the source has none. */
    countryCodes: text('country_codes').array(),
    /** Every original language, by the same rule. */
    languageCodes: text('language_codes').array(),
    /** The kinds that the stored genre items and the item's class name (`src/data/kinds.ts`). Only a condition that leaves a genre out reads them. Null: not read yet. */
    kindBuckets: text('kind_buckets').array(),
    /** The kinds that the first sentence of the article names, by the same rule. */
    leadKinds: text('lead_kinds').array(),
    /** `fresh` when the refresh of new films added it; null for the main build. */
    lane: text('lane').$type<FilmLane>(),
    /** English Wikipedia views of the 30 full days up to `viewsDay`; null when never read. */
    views30d: integer('views_30d'),
    /** The last day the views cover: the day before they were read, or earlier when it was not counted yet. */
    viewsDay: date('views_day'),
    /** The refresh day that added the film (midnight UTC); null for the films of the main build. */
    addedAt: timestamp('added_at', { withTimezone: true }),
  },
  (t) => [
    index('film_runtime_idx').on(t.runtimeMin),
    index('film_min_age_idx').on(t.minAge),
    index('film_series_idx').on(t.seriesQid),
    index('film_franchise_idx').on(t.franchiseQid),
    index('film_genre_buckets_idx').using('gin', t.genreBuckets),
    index('film_title_trgm_idx').using('gin', t.title.op('gin_trgm_ops')),
    check('film_lane_valid', sql`${t.lane} is null or ${t.lane} = 'fresh'`),
  ],
);

export const person = pgTable('person', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
});

export const genre = pgTable('genre', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  bucket: text('bucket').notNull(),
});

export const filmText = pgTable('film_text', {
  filmId: text('film_id').primaryKey().references(() => film.id, { onDelete: 'cascade' }),
  textEn: text('text_en').notNull(),
  leadExcerpt: text('lead_excerpt'),
  wordCount: integer('word_count').notNull().default(0),
  textQuality: text('text_quality').$type<TextQuality>().notNull(),
  wpRevid: bigint('wp_revid', { mode: 'number' }),
  textHash: text('text_hash').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }),
});

export const filmEmbedding = pgTable('film_embedding', {
  filmId: text('film_id').primaryKey().references(() => film.id, { onDelete: 'cascade' }),
  model: text('model').notNull(),
  embedding: embedding('embedding').notNull(),
  textHash: text('text_hash').notNull(),
});

export const filmMood = pgTable(
  'film_mood',
  {
    filmId: text('film_id').primaryKey().references(() => film.id, { onDelete: 'cascade' }),
    tone: smallint('tone').notNull(),
    pace: smallint('pace').notNull(),
    intensity: smallint('intensity').notNull(),
    complexity: smallint('complexity').notNull(),
    moods: jsonb('moods').$type<MoodFit[]>().notNull().default([]),
    /** Continuous fit to every mood, written by `derive` (null until it runs). */
    moodFits: jsonb('mood_fits').$type<Record<string, number>>(),
    familyOk: boolean('family_ok').notNull().default(false),
    /** From the committed tag file only (null on zero-shot rows): made for families, the estimated minimum age, judged from memory. */
    family: boolean('family'),
    tagMinAge: smallint('tag_min_age'),
    known: boolean('known'),
    method: text('method').$type<TagMethod>().notNull(),
    methodVersion: text('method_version').notNull(),
    textHash: text('text_hash'),
    taggedAt: timestamp('tagged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'film_mood_axes_range',
      sql`${t.tone} between 1 and 5 and ${t.pace} between 1 and 5 and ${t.intensity} between 1 and 5 and ${t.complexity} between 1 and 5`,
    ),
  ],
);

export const moodCentroid = pgTable('mood_centroid', {
  moodId: text('mood_id').primaryKey(),
  embedding: embedding('embedding').notNull(),
  nFilms: integer('n_films').notNull(),
});

/** Display-only poster data. The engine and candidate queries never read it. */
export const tmdbDisplay = pgTable('tmdb_display', {
  filmId: text('film_id').primaryKey().references(() => film.id, { onDelete: 'cascade' }),
  tmdbId: integer('tmdb_id').notNull(),
  posterPath: text('poster_path'),
  backdropPath: text('backdrop_path'),
  /** True once TMDB was asked for the backdrop: with a null path, the film has none. */
  backdropAsked: boolean('backdrop_asked').notNull().default(false),
  voteAverage: real('vote_average'),
  voteCount: integer('vote_count'),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Display-only: the services that show a film, by region code. The engine and candidate queries never read it. */
export const tmdbWatch = pgTable('tmdb_watch', {
  filmId: text('film_id').primaryKey().references(() => film.id, { onDelete: 'cascade' }),
  tmdbId: integer('tmdb_id').notNull(),
  /** `{}`: TMDB was asked, and no service has the film. */
  regions: jsonb('regions').$type<WatchByRegion>().notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
});

export const profile = pgTable(
  'profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: createdAt(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** A name given in the admin; shown as "Profile <first 8 of id>" when null. */
    label: text('label'),
    /** An optional year of birth (never a date): suitability rules for minors and an era prior. It never leaves this table. */
    birthYear: smallint('birth_year'),
    /** The optional "About you" answers, or null; checked by `aboutSchema`. Like the year, they never leave this table. */
    about: jsonb('about').$type<AboutYou>(),
  },
  (t) => [
    check('profile_label_length', sql`${t.label} is null or char_length(${t.label}) between 1 and 60`),
    check('profile_birth_year_range', sql`${t.birthYear} is null or ${t.birthYear} between 1900 and 2100`),
    check('profile_about_object', sql`${t.about} is null or jsonb_typeof(${t.about}) = 'object'`),
  ],
);

export const reaction = pgTable(
  'reaction',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    profileId: uuid('profile_id').notNull().references(() => profile.id, { onDelete: 'cascade' }),
    filmId: text('film_id').notNull().references(() => film.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ReactionKind>().notNull(),
    rating: smallint('rating'),
    requestId: uuid('request_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('reaction_profile_film_idx').on(t.profileId, t.filmId, t.createdAt.desc()),
    check('reaction_kind_valid', sql.raw(`kind in (${REACTION_KINDS.map((k) => `'${k}'`).join(', ')})`)),
    check('reaction_rating_range', sql`${t.rating} is null or ${t.rating} between 1 and 10`),
  ],
);

export const profileTaste = pgTable('profile_taste', {
  profileId: uuid('profile_id').primaryKey().references(() => profile.id, { onDelete: 'cascade' }),
  taste: embedding('taste'),
  nRated: integer('n_rated').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const recommendationLog = pgTable('recommendation_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileId: uuid('profile_id').references(() => profile.id, { onDelete: 'set null' }),
  request: jsonb('request').notNull(),
  engineVersion: text('engine_version').notNull(),
  weights: jsonb('weights').notNull(),
  filmIds: text('film_ids').array().notNull(),
  llmUsed: boolean('llm_used').notNull().default(false),
  createdAt: createdAt(),
});

/**
 * TV series: a second kind of title, kept apart from `film` so that no film step, the engine or
 * the derived signals ever read them. Values are the raw Wikidata facts; fallbacks are applied on read.
 */
export const tvSeries = pgTable('tv_series', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description'),
  enwikiTitle: text('enwiki_title'),
  startYear: smallint('start_year'),
  endYear: smallint('end_year'),
  genreQids: text('genre_qids').array().notNull().default(sql`'{}'::text[]`),
  genreBuckets: text('genre_buckets').array().notNull().default(sql`'{}'::text[]`),
  primaryGenre: text('primary_genre'),
  castQids: text('cast_qids').array().notNull().default(sql`'{}'::text[]`),
  seasons: smallint('seasons'),
  episodes: integer('episodes'),
  episodeRuntimeMin: smallint('episode_runtime_min'),
  classes: text('classes').array().notNull().default(sql`'{}'::text[]`),
  sitelinks: integer('sitelinks').notNull().default(0),
  imdbId: text('imdb_id'),
  wdRevid: bigint('wd_revid', { mode: 'number' }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }),
  catalogVersion: text('catalog_version'),
});

/** What a profile has watched of a series: `seasonsSeen` null means seen in full. */
export const tvSeriesWatch = pgTable(
  'tv_series_watch',
  {
    profileId: uuid('profile_id').notNull().references(() => profile.id, { onDelete: 'cascade' }),
    seriesId: text('series_id').notNull().references(() => tvSeries.id, { onDelete: 'cascade' }),
    seasonsSeen: smallint('seasons_seen'),
    rating: smallint('rating'),
    markedAt: timestamp('marked_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.profileId, t.seriesId] }),
    check('tv_series_watch_rating_range', sql`${t.rating} is null or ${t.rating} between 1 and 10`),
    check('tv_series_watch_seasons_positive', sql`${t.seasonsSeen} is null or ${t.seasonsSeen} >= 1`),
  ],
);

/**
 * Films of the lists "New releases" and "Coming soon", kept apart from `film` so that no film step
 * and no engine query ever reads them. No foreign key: a film deleted from the catalogue stays listed.
 */
export const newRelease = pgTable(
  'new_release',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    /** English Wikipedia article name, for the link. */
    article: text('article').notNull(),
    /** The first reported public release, not a festival day. */
    releaseDate: date('release_date').notNull(),
    releaseCountry: text('release_country'),
    releases: jsonb('releases').$type<ReleaseStatement[]>().notNull().default([]),
    /** Empty when no source states a channel. */
    channels: text('channels').array().$type<ReleaseChannel[]>().notNull().default(sql`'{}'::text[]`),
    channelEvidence: jsonb('channel_evidence').$type<ChannelEvidence>().notNull().default({}),
    genreBuckets: text('genre_buckets').array().notNull().default(sql`'{}'::text[]`),
    runtimeMin: integer('runtime_min'),
    tmdbId: integer('tmdb_id'),
    /** Article views of 7 complete days, the last of them `viewsThrough`. Null: no count. */
    views7d: integer('views_7d'),
    viewsThrough: date('views_through'),
    /** When a refresh first saw the film among the first 100 of "New releases". */
    firstListedAt: timestamp('first_listed_at', { withTimezone: true }),
    /** The last refresh that saw the film; an older one than the last good run hides it. */
    refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('new_release_release_date_idx').on(t.releaseDate)],
);

export const setupStep = pgTable('setup_step', {
  name: text('name').primaryKey(),
  status: text('status').$type<'pending' | 'running' | 'done' | 'failed'>().notNull().default('pending'),
  cursor: jsonb('cursor'),
  counts: jsonb('counts'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const TITLE_KINDS = ['film', 'series'] as const;
export type TitleKind = (typeof TITLE_KINDS)[number];

/**
 * Admin edits and hides, kept apart from the ingested rows so a catalog refresh never rewrites
 * them. A null column means "not overridden". No foreign key: an override outlives a prune and
 * applies again when the title comes back.
 */
export const titleOverride = pgTable(
  'title_override',
  {
    kind: text('kind').$type<TitleKind>().notNull(),
    titleId: text('title_id').notNull(),
    title: text('title'),
    year: smallint('year'),
    runtimeMin: smallint('runtime_min'),
    genreBuckets: text('genre_buckets').array(),
    tone: smallint('tone'),
    pace: smallint('pace'),
    intensity: smallint('intensity'),
    complexity: smallint('complexity'),
    hidden: boolean('hidden').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.titleId] }),
    check('title_override_kind_valid', sql`${t.kind} in ('film', 'series')`),
    check(
      'title_override_axes_range',
      sql`coalesce(${t.tone}, 1) between 1 and 5 and coalesce(${t.pace}, 1) between 1 and 5 and coalesce(${t.intensity}, 1) between 1 and 5 and coalesce(${t.complexity}, 1) between 1 and 5`,
    ),
    check('title_override_genres_nonempty', sql`${t.genreBuckets} is null or cardinality(${t.genreBuckets}) > 0`),
  ],
);

/** Titles added by hand in the admin: a filter there, and left out of the evaluation. */
export const adminTitle = pgTable(
  'admin_title',
  {
    kind: text('kind').$type<TitleKind>().notNull(),
    titleId: text('title_id').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
    input: text('input').$type<'search' | 'qid' | 'wikipedia_url'>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.titleId] })],
);

export const JOB_STATUSES = ['running', 'done', 'failed', 'cancelled', 'interrupted'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export type JobProgress = { phase: string; done: number; total: number | null };

/** Catalog jobs started from the admin. At most one row is `running` (a partial unique index). */
export const adminJob = pgTable(
  'admin_job',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    params: jsonb('params').notNull().default({}),
    status: text('status').$type<JobStatus>().notNull(),
    progress: jsonb('progress').$type<JobProgress>(),
    /** The last 200 log lines. */
    log: text('log').array().notNull().default(sql`'{}'::text[]`),
    result: jsonb('result'),
    error: text('error'),
    createdAt: createdAt(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
  },
  (t) => [
    check('admin_job_status_valid', sql.raw(`status in (${JOB_STATUSES.map((k) => `'${k}'`).join(', ')})`)),
    uniqueIndex('admin_job_one_running').using('btree', sql`(1)`).where(sql`${t.status} = 'running'`),
    index('admin_job_created_idx').on(t.createdAt.desc()),
  ],
);
