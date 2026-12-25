/** The genre buckets of a title, the primary genre first. */
export const mainGenreFirst = (primary: string | null, buckets: string[]): string[] => (primary ? [primary, ...buckets.filter((g) => g !== primary)] : buckets);
